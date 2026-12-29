// 驱动选择：direct = 中控直连专用 Chrome（默认）；plugin = 通过插件面板的开发桥
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from './feishu.mjs';
import * as bridge from './bridge.mjs';
import { PLATFORM_HOSTS, platformIdFromUrl } from './brand-browser.mjs';
import { pluginDir, pluginInfo } from './plugin.mjs';

export const mode = (process.env.HUB_DRIVER || config.driver || 'direct');
export const sleep = bridge.sleep;
let lib = null;   // 插件的 publish.js / cdp.js（direct 模式下在本进程里加载）
async function load() {
  if (lib) return lib;
  const shim = await import('./chrome-shim.mjs');
  globalThis.chrome = shim.chrome;
  const dir = pluginDir();
  const pub = await import(pathToFileURL(path.join(dir, 'lib/publish.js')).href);
  const cdp = await import(pathToFileURL(path.join(dir, 'lib/cdp.js')).href);
  return (lib = { shim, pub, cdp });
}

export async function ensure() { if (mode === 'plugin') return bridge.ensureBridge(); const l = await load(); await l.shim.launchChrome(); }
export async function evaluate(tabId, expr, timeout) { if (mode === 'plugin') return bridge.evaluate(tabId, expr, timeout); return (await load()).cdp.evaluate(tabId, expr); }
// 真实鼠标点击（直连模式用插件 cdp.js 的 click；开发桥模式退回元素 .click()）
export async function click(tabId, expr) {
  if (mode === 'plugin') return bridge.evaluate(tabId, `(()=>{const e=${expr};if(!e)return false;e.click();return true})()`);
  return (await load()).cdp.click(tabId, expr);
}
// 认领已开着的页面（hub submit 用）；插件方式不支持
export async function adoptTabs(re) { if (mode === 'plugin') throw new Error('插件方式不支持认领页面，请用专用 Chrome（driver: direct）'); return (await load()).shim.adoptTargets(re); }
const FORM_PATH = /\/(?:create|upload|publish|edit)(?:\/|$)/i;
const pathOf = (u) => u.pathname.replace(/\/+$/, '') || '/';

// 已经开着的同站页面直接用，不再另开一个标签。发表页、上传页不动，避免把没发出去的稿子冲掉。
export function pickOpenTab(pages, targetUrl) {
  let target;
  try { target = new URL(targetUrl); } catch { return null; }
  const rows = [];
  for (const page of pages || []) {
    if (!page || page.id == null || typeof page.url !== 'string') continue;
    let open;
    try { open = new URL(page.url); } catch { continue; }
    if (open.host !== target.host) continue;
    rows.push({ id: page.id, path: pathOf(open), form: FORM_PATH.test(open.pathname) });
  }
  const exact = rows.find((r) => r.path === pathOf(target));
  if (exact) return { id: exact.id, navigate: false };
  const safe = rows.find((r) => !r.form);
  if (safe) return { id: safe.id, navigate: true };
  return null;
}

export async function withTab(url, fn, { wait = 8000, active = false } = {}) {
  if (mode === 'plugin') return bridge.withTab(url, fn, { wait });
  const loaded = await load();
  let host = '';
  try { host = new URL(url).host; } catch { host = ''; }
  const ids = host ? await loaded.shim.adoptTargets(new RegExp('^https?://' + host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[:/]|$)')) : [];
  const pages = [];
  for (const id of ids) {
    try { pages.push({ id, url: (await chrome.tabs.get(id)).url }); } catch { /* 标签刚关了就跳过 */ }
  }
  const picked = pickOpenTab(pages, url);
  if (picked) {
    if (picked.navigate) await chrome.debugger.sendCommand({ tabId: picked.id }, 'Page.navigate', { url });
    if (active) await chrome.tabs.update(picked.id, { active: true });
    await sleep(picked.navigate ? wait : Math.min(wait, 1000));
    return await fn(picked.id);
  }
  const t = await chrome.tabs.create({ url, active });
  try { await sleep(wait); return await fn(t.id); } finally { await chrome.tabs.remove(t.id).catch(() => {}); }
}
export async function busy() { if (mode !== 'plugin') return false; const j = await bridge.panel('job', [], 30000); return !!(j && j.running); }

// 商店里的插件版本还没有某个平台的适配器（比如新平台刚加、商店还在审核）：这几个平台先跳过并说明
const split = (pub, ids) => [ids.filter(id => pub.ADAPTERS[id]), ids.filter(id => !pub.ADAPTERS[id])];
const tooOld = (id) => { const p = pluginInfo(); return `麦田发布助手 ${p.version || ''}（${p.source === 'store' ? '商店版' : '本地'}）还不支持 ${id}，等插件更新`; };

// 跑一批平台；onState(st) 在每次状态变化时调用，st = {id, status, logs, tabId}
export async function runBatch(project, batch, onState, onStall) {
  if (mode !== 'plugin') {
    const { pub } = await load();
    const [ok, missing] = split(pub, batch);
    const gone = missing.map(id => ({ id, status: '异常', logs: [{ kind: 'err', msg: tooOld(id) }] }));
    gone.forEach(onState);
    if (!ok.length) return gone;
    const states = await pub.run(project, { rootPath: config.rootPath, platforms: ok, onChange: (st) => onState(st), shouldStop: () => false });
    return [...Object.values(states), ...gone];
  }
  const r = await bridge.panel('startRaw', [project, batch, config.rootPath]);
  if (!r || !r.ok) throw new Error(`插件没能开始：${r ? r.error : '没有响应'}`);
  for (let miss = 0, warned = false; ;) {
    await sleep(20000);
    let j; try { j = await bridge.panel('job', [], 30000); miss = 0; } catch { miss++; }
    if (miss >= 6 && !warned) { warned = true; onStall && onStall(); }
    if (!j) continue;
    const st = Array.isArray(j.states) ? j.states : Object.values(j.states || {});
    for (const s of st) if (batch.includes(s.id)) onState(s);
    if (!j.running) return st;
  }
}
// X 和 Instagram 改版后，发布助手 0.7.1 里写死的就绪选择器（tweetTextarea_0、新帖子）认不出页面，
// 体检会一直等到 60 秒超时，显示成「未登录」。这里用各自主页上「已登录才有的东西」单独认一次。
const OWN_LOGIN = {
  x: { url: 'https://x.com/home', ready: `(() => { const box = document.querySelector('textarea[placeholder="What\\'s happening?"], textarea[aria-label="What\\'s happening?"], [data-testid=tweetTextarea_0]'); return !!box && !/Sign in to X|登录到 X/.test(document.body.innerText.slice(0, 300)); })()` },
  instagram: { url: 'https://www.instagram.com/', ready: `(() => { const labels = [...document.querySelectorAll('svg[aria-label]')].map(s => s.getAttribute('aria-label')); return ['首页', 'Home', 'Reels'].some(l => labels.includes(l)) && !document.querySelector('input[name=username]'); })()` },
};
async function ownLoginCheck(id) {
  const spec = OWN_LOGIN[id];
  const label = id === 'x' ? 'X' : 'Instagram';
  let tab;
  try {
    tab = await chrome.tabs.create({ url: spec.url, active: false });
    const end = Date.now() + 30000;
    while (Date.now() < end) {
      await sleep(1000);
      const t = await chrome.tabs.get(tab.id).catch(() => null);
      if (!t) return { ok: false, reason: '页面被关掉了' };
      if (/login|signin|passport|\/i\/flow\//i.test(t.url || '')) return { ok: false, reason: `${label} 没有登录（跳到了登录页）` };
      if (await evaluate(tab.id, spec.ready).catch(() => false)) return { ok: true };
    }
    return { ok: false, reason: `${label} 主页 30 秒没认出已登录状态` };
  } catch (e) { return { ok: false, reason: e.message }; }
  finally { if (tab) chrome.tabs.remove(tab.id).catch(() => {}); }
}
export async function checkLogin(ids) {
  if (mode === 'plugin') { const r = await bridge.panel('checkLogin', [ids], 120000); return r && r.ok ? r.result : {}; }
  const { pub } = await load(); const [ok, missing] = split(pub, ids);
  const own = ok.filter(id => OWN_LOGIN[id]), rest = ok.filter(id => !OWN_LOGIN[id]);
  const r = rest.length ? await pub.preflight(rest, { keepTabs: false }) : {};
  for (const id of own) r[id] = await ownLoginCheck(id);
  for (const id of missing) r[id] = { ok: false, reason: tooOld(id) };
  return r;
}
export async function links(project, ids) {
  if (mode === 'plugin') { const r = await bridge.panel('links', [project, ids], 600000); if (!r || !r.ok) throw new Error(r ? r.error : '没有响应'); return r.result; }
  return (await load()).pub.collectLinks(project, ids, {});
}
// 登录不需要插件代码：只开专用 Chrome 和页面（第一次还没装插件时也能用）
export async function openForLogin(urls) { const shim = await import('./chrome-shim.mjs'); await shim.launchChrome({ foreground: true }); for (const u of urls) await shim.chrome.tabs.create({ url: u, active: true }); }
export async function close() { if (lib) lib.shim.closeConnection(); }
// 页面截图（存档用），返回 JPEG Buffer
export async function screenshot(tabId) {
  const params = { format: 'jpeg', quality: 70 };
  const r = mode === 'plugin' ? await bridge.call({ op: 'cdp', tabId, method: 'Page.captureScreenshot', params }) : await (await load()).cdp.send(tabId, 'Page.captureScreenshot', params);
  return Buffer.from(r.data, 'base64');
}

// Scope only account traffic to a second Chrome; normal publishing keeps its
// existing driver and profile. Explicitly start Chrome even for a cold daemon.
export async function withTrafficBrowser(target, fn) {
  if (mode === 'plugin') {
    if (target.accountId && target.accountId !== 'default') throw new Error('B站多账号需要 direct 模式');
    await ensure();
    return fn();
  }
  const shim = await import('./chrome-shim.mjs');
  return shim.withBrowser(target, async () => { await ensure(); return fn(); });
}

export function pageHitsPlatform(url, ids) {
  const id = platformIdFromUrl(url);
  return !!id && (ids || []).includes(id);
}
// 停用的平台如果还开在这个 Chrome 里，先关掉。否则一点登录或采集，旧标签会跟着窗口一起冒出来。
export async function closePlatformTabs(ids, { onlyIfOpen = false } = {}) {
  const wanted = (ids || []).filter((id) => PLATFORM_HOSTS[id]);
  if (!wanted.length) return 0;
  const shim = await import('./chrome-shim.mjs');
  const pages = await shim.listPages({ launch: !onlyIfOpen });
  let closed = 0;
  for (const page of pages) {
    if (!pageHitsPlatform(page.url, wanted)) continue;
    await shim.closePage(page.targetId);
    closed += 1;
  }
  return closed;
}

export async function openTrafficLogin(target) {
  if (mode === 'plugin') throw new Error('账号流量登录请使用 direct 模式，或在现有发布助手浏览器中登录');
  const shim = await import('./chrome-shim.mjs');
  const page = target.platform === 'douyin' ? 'https://creator.douyin.com/' : 'https://member.bilibili.com/';
  return shim.withBrowser(target, () => openForLogin([page]));
}

// 副号在自己的 Chrome 里。打开后台首页看是不是登录页，不走发布助手那套上传页选择器。
const ACCOUNT_HOME = { douyin: 'https://creator.douyin.com/creator-micro/home', bilibili: 'https://member.bilibili.com/platform/home' };
const ACCOUNT_MARK = `(() => {
  const text = (document.body && document.body.innerText || '').slice(0, 1500);
  if (/扫码登录/.test(text) && /验证码登录|密码登录/.test(text)) return 'out';
  if (/作品管理|内容管理|数据中心|创作中心|投稿管理|首页/.test(text)) return 'ok';
  return '';
})()`;
export async function probeAccountLogin(target) {
  const url = ACCOUNT_HOME[target.platform];
  const label = target.name || target.platform;
  if (!url) return { ok: false, reason: `${label} 不能在这里检查` };
  if (mode === 'plugin') return { ok: false, reason: '副号检查需要 direct 模式' };
  const shim = await import('./chrome-shim.mjs');
  return shim.withBrowser(target, async () => {
    await shim.launchChrome();
    const tab = await shim.chrome.tabs.create({ url, active: false });
    try {
      const end = Date.now() + 20000;
      while (Date.now() < end) {
        await sleep(1000);
        const t = await shim.chrome.tabs.get(tab.id).catch(() => null);
        if (!t) return { ok: false, reason: `${label} 的页面被关掉了` };
        if (/login|passport|signin/i.test(t.url || '')) return { ok: false, reason: `${label} 没有登录（跳到了登录页）` };
        const mark = await evaluate(tab.id, ACCOUNT_MARK).catch(() => '');
        if (mark === 'out') return { ok: false, reason: `${label} 没有登录` };
        if (mark === 'ok') return { ok: true };
      }
      return { ok: false, reason: `${label} 20 秒没认出登录状态` };
    } catch (e) { return { ok: false, reason: e.message }; }
    finally { await shim.chrome.tabs.remove(tab.id).catch(() => {}); }
  });
}
