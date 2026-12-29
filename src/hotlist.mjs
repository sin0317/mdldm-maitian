// 选题页的热榜。视频号没有可打开的外链，所以不抓视频号。
// 抖音抓热榜，B 站抓排行榜。小红书网页没有热榜，改用主账号搜一个关键词。
// 三家都走主账号 Chrome，不碰副账号。榜只展示，不写进待选。
import { setMeta } from './db.mjs';
import { config } from './feishu.mjs';
import { brandBrowser } from './brand-browser.mjs';

const WAIT_MS = 8000;
const LIMIT = 10;

export const DEFAULT_HOT_KEYWORD = 'AI 工具';
export const DEFAULT_HOT_NEAR = 'AI|人工智能|工具|效率|教程|科技';

// 热榜配置：config.hotlist = { xhsKeyword: '搜索词', near: ['关键词1', '关键词2'] } 或 nearPattern: '正则'
export function hotRule(cfg = config) {
  const raw = cfg?.hotlist && typeof cfg.hotlist === 'object' ? cfg.hotlist : {};
  const words = Array.isArray(raw.near) ? raw.near.map(w => String(w).trim()).filter(Boolean) : [];
  const escaped = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pattern = typeof raw.nearPattern === 'string' && raw.nearPattern.trim() ? raw.nearPattern.trim() : escaped;
  let near = new RegExp(DEFAULT_HOT_NEAR);
  if (pattern) {
    try { near = new RegExp(pattern); } catch { near = new RegExp(DEFAULT_HOT_NEAR); }
  }
  const xhsKeyword = String(raw.xhsKeyword || DEFAULT_HOT_KEYWORD).trim() || DEFAULT_HOT_KEYWORD;
  return { near, nearPattern: near.source, xhsKeyword };
}

// 和选题页用的是同一条规则：服务端算好 nearPattern，随 overview 发给页面。
export function hotNear(title) {
  return hotRule().near.test(String(title || ''));
}

export const DOUYIN_HOT_URL = 'https://www.douyin.com/hot';
export const BILIBILI_HOT_URL = 'https://www.bilibili.com/v/popular/rank/all';
export function xhsSearchUrl(cfg = config) {
  return 'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(hotRule(cfg).xhsKeyword) + '&source=web_explore_feed';
}

export const DOUYIN_HOT_EXPR = `(() => {
  const items = [];
  const seen = new Set();
  for (const node of document.querySelectorAll('li, a')) {
    const text = String(node.innerText || '').replace(/\\s+/g, ' ').trim();
    if (!/万热度/.test(text) || text.length > 80) continue;
    const link = node.matches('a[href*="/hot/"]') ? node : node.querySelector('a[href*="/hot/"]');
    const href = link ? String(link.href || '').split('?')[0] : '';
    if (!/\\/hot\\/\\d+\\//.test(href) || seen.has(href)) continue;
    seen.add(href);
    items.push({ text, href });
    if (items.length >= 20) break;
  }
  const body = document.body ? String(document.body.innerText || '') : '';
  return { items, login: /扫码登录|请先登录/.test(body) && !items.length };
})()`;

export const BILIBILI_HOT_EXPR = `(() => {
  const items = [];
  const seen = new Set();
  for (const link of document.querySelectorAll('a[href*="/video/BV"]')) {
    const href = String(link.href || '').split('?')[0];
    const text = String(link.innerText || '').replace(/\\s+/g, ' ').trim();
    if (!/^https:\\/\\/www\\.bilibili\\.com\\/video\\/BV[\\w]+$/.test(href) || seen.has(href)) continue;
    if (text.length < 4 || text.length > 80) continue;
    seen.add(href);
    items.push({ text, href });
    if (items.length >= 15) break;
  }
  const body = document.body ? String(document.body.innerText || '') : '';
  return { items, login: /请先登录/.test(body) && !items.length };
})()`;

export const XHS_SEARCH_EXPR = `(() => {
  const items = [];
  const seen = new Set();
  for (const section of document.querySelectorAll('section')) {
    const text = String(section.innerText || '').replace(/\\s+/g, ' ').trim();
    if (text.length < 8 || text.length > 140 || !/\\d+$/.test(text) || seen.has(text)) continue;
    const link = section.querySelector('a[href*="/explore/"], a[href*="/discovery/item/"]');
    const href = link ? String(link.href || '').split('?')[0] : '';
    seen.add(text);
    items.push({ text, href: /^https:\\/\\/www\\.xiaohongshu\\.com\\/(?:explore|discovery\\/item)\\//.test(href) ? href : '' });
    if (items.length >= 12) break;
  }
  const body = document.body ? String(document.body.innerText || '') : '';
  return { items, login: /扫码登录|请先登录/.test(body.slice(0, 400)) && !items.length };
})()`;

export function tightenTitle(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1');
}

function keep(title, href, heat) {
  const name = tightenTitle(title).slice(0, 40);
  if (name.length < 4) return null;
  return { title: name, heat: String(heat || '').slice(0, 20), href: String(href || '').slice(0, 240) };
}

export function parseDouyinHot(items) {
  const out = [];
  for (const item of items || []) {
    const href = String(item.href || '').split('?')[0];
    if (!/^https:\/\/www\.douyin\.com\/hot\/\d+\//.test(href)) continue;
    const matched = String(item.text || '').replace(/\s+/g, ' ').trim().match(/^(?:\d{1,2}\s+)?(.+?)\s+(\d+(?:\.\d+)?)万热度$/);
    if (!matched) continue;
    const row = keep(matched[1], href, `${matched[2]}万`);
    if (!row || out.some(x => x.href === row.href)) continue;
    out.push({ ...row, platform: 'douyin' });
    if (out.length >= LIMIT) break;
  }
  return out;
}

export function parseBilibiliHot(items) {
  const out = [];
  for (const item of items || []) {
    const href = String(item.href || '').split('?')[0];
    if (!/^https:\/\/www\.bilibili\.com\/video\/BV[\w]+$/.test(href)) continue;
    const row = keep(item.text || item.t, href, `第${out.length + 1}`);
    if (!row || out.some(x => x.href === row.href)) continue;
    out.push({ ...row, platform: 'bilibili' });
    if (out.length >= LIMIT) break;
  }
  return out;
}

export function parseXhsSearch(items) {
  const out = [];
  for (const item of items || []) {
    const text = String(item.text || '').replace(/\s+/g, ' ').trim();
    const matched = text.match(/^(.+?)\s+\S+\s+(?:\d{1,2}-\d{1,2}|\d+小时前|\d+天前|昨天|今天|刚刚|\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?万?)$/);
    if (!matched) continue;
    const href = String(item.href || '').split('?')[0];
    const safeHref = /^https:\/\/www\.xiaohongshu\.com\/(?:explore|discovery\/item)\//.test(href) ? href : '';
    const row = keep(matched[1], safeHref, matched[2]);
    if (!row || out.some(x => x.title === row.title)) continue;
    out.push({ ...row, platform: 'xhs' });
    if (out.length >= LIMIT) break;
  }
  return out;
}

async function readBoard(chromeApi, evaluate, sleep, url, expr, parse, label, errors) {
  const tab = await chromeApi.tabs.create({ url, active: false });
  try {
    await sleep(WAIT_MS);
    const raw = await evaluate(tab.id, expr);
    if (raw?.login) {
      errors.push(`${label}：主账号没登录`);
      return [];
    }
    const items = parse(raw?.items || []);
    if (!items.length) errors.push(`${label}：页面上没读到`);
    return items;
  } catch (error) {
    errors.push(`${label}：${error.message}`);
    return [];
  } finally {
    await chromeApi.tabs.remove(tab.id).catch(() => {});
  }
}

export async function grabHotlist() {
  const browser = brandBrowser(config, 'sin');
  const shim = await import('./chrome-shim.mjs');
  const { evaluate, sleep } = await import('./driver.mjs');
  const errors = [];
  const lists = await shim.withBrowser(browser, async () => {
    await shim.launchChrome();
    const douyin = await readBoard(shim.chrome, evaluate, sleep, DOUYIN_HOT_URL, DOUYIN_HOT_EXPR, parseDouyinHot, '抖音', errors);
    const bilibili = await readBoard(shim.chrome, evaluate, sleep, BILIBILI_HOT_URL, BILIBILI_HOT_EXPR, parseBilibiliHot, 'B站', errors);
    const xhs = await readBoard(shim.chrome, evaluate, sleep, xhsSearchUrl(), XHS_SEARCH_EXPR, parseXhsSearch, '小红书', errors);
    return { douyin, bilibili, xhs };
  });
  if (!lists.douyin.length && !lists.bilibili.length && !lists.xhs.length) {
    throw Object.assign(new Error(errors[0] || '三个平台都没读到'), { status: 502 });
  }
  const grabbedAt = new Date().toISOString();
  setMeta('hotlist', JSON.stringify({ grabbedAt, ...lists, errors }));
  return { ok: true, added: 0, douyin: lists.douyin.length, bilibili: lists.bilibili.length, xhs: lists.xhs.length, errors };
}
