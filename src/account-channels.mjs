import { createHash } from 'node:crypto';
import { evaluate, sleep, withTab } from './driver.mjs';
import { num } from './metrics.mjs';

// 作品列表在 wujie 的 shadow DOM 里。后台标签页经常停在第一屏，所以这次把标签拉到前台。
// 这个函数会被 toString 后丢进页面执行，不能引用外面的变量。
export function readChannelsList(document) {
  const href = (document.location && document.location.href) || '';
  const body = (document.body && document.body.innerText) || '';
  if (/\/login(?:\.html)?(?:[/?#]|$)/.test(href) || /扫码登录|微信扫码|请使用微信扫码/.test(body)) return { error: '视频号没有登录' };
  const app = document.querySelector('wujie-app');
  const root = app && app.shadowRoot;
  if (!root) return { waiting: true, cards: [] };
  const text = root.innerText || '';
  if (/扫码登录|微信扫码|请使用微信扫码/.test(text)) return { error: '视频号没有登录' };
  const nodes = [...root.querySelectorAll('.post-feed-item')];
  if (!nodes.length) {
    if (/暂无视频|暂无内容|还没有发表|还没有作品/.test(text)) return { cards: [], empty: true, ended: true };
    return { waiting: true, cards: [], loading: /加载中|正在加载/.test(text) };
  }
  const objectIdOf = (el) => {
    const direct = el.getAttribute('data-id') || el.getAttribute('data-object-id') || '';
    if (/^\d{8,20}$/.test(direct)) return direct;
    const html = el.innerHTML || '';
    const written = html.match(/objectId["'=:\s]+(\d{8,20})/);
    if (written) return written[1];
    try {
      let node = el;
      for (let depth = 0; depth < 4 && node; depth++, node = node.parentElement) {
        let vue = node.__vueParentComponent;
        for (let i = 0; i < 6 && vue; i++, vue = vue.parent) {
          const bags = [vue.props, vue.ctx, vue.setupState];
          for (const bag of bags) {
            if (!bag || typeof bag !== 'object') continue;
            const item = bag.item || bag.feed || bag.post || bag.info || bag.data;
            const id = item && (item.objectId || item.object_id);
            if (id && /^\d{8,20}$/.test(String(id))) return String(id);
          }
        }
      }
    } catch { /* 页面对象读不到就用封面做稳定编号 */ }
    return '';
  };
  const cards = nodes.map((el) => {
    const lines = String(el.innerText || '').split(/\n/).map((s) => s.trim()).filter(Boolean);
    const title = lines.find((s) => s.length > 1 && !/^\d/.test(s) && !/年|月|日/.test(s.slice(0, 1)) && !/^(播放|点赞|评论|转发|推荐)/.test(s)) || lines[0] || '';
    const time = (String(el.innerText || '').match(/\d{4}[年/-]\d{1,2}[月/-]\d{1,2}日?(?:\s+\d{1,2}:\d{2})?/) || [])[0] || '';
    const metric = {};
    for (const d of el.querySelectorAll('.data-item')) {
      const html = d.innerHTML || '';
      const key = /eyes/.test(html) ? 'views' : /outlined-like/.test(html) ? 'likes' : /comment/.test(html) ? 'comments' : /icon-share/.test(html) ? 'shares' : /thumb/.test(html) ? 'recommend' : '';
      if (key) metric[key] = (d.innerText || '').trim();
    }
    const img = el.querySelector('img');
    const cover = img && /^https:\/\//.test(img.getAttribute('src') || '') ? img.getAttribute('src') : '';
    return {
      id: objectIdOf(el), title, time, cover, ...metric,
      unpublished: /定时发布|审核中|审核未通过|未发布/.test(el.innerText || ''),
    };
  });
  const total = (text.match(/共\s*(\d+)\s*(?:条|个)/) || [])[1];
  return {
    cards,
    total: total ? Number(total) : null,
    ended: /没有更多|已经到底|已全部加载/.test(text),
    loading: /加载中|正在加载/.test(text),
  };
}

export function scrollChannelsList() {
  const root = document.querySelector('wujie-app') && document.querySelector('wujie-app').shadowRoot;
  if (!root) return false;
  let node = root.querySelector('.post-feed-item');
  while (node && node.getRootNode && node.getRootNode() === root) {
    const style = getComputedStyle(node);
    if ((/auto|scroll/.test(style.overflowY) || /auto|scroll/.test(style.overflow)) && node.scrollHeight > node.clientHeight + 20) {
      node.scrollTop = node.scrollHeight;
      return true;
    }
    node = node.parentElement;
  }
  const last = root.querySelector('.post-feed-item:last-of-type') || root.querySelector('.post-feed-item');
  if (last && last.scrollIntoView) { last.scrollIntoView(false); return true; }
  return false;
}

// 视频号填完后只点「定时发表」。时间对不上、或按钮不是这四个字，就不点，避免点成立刻发表。
export function channelsScheduleExpected(iso) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const d = new Date(at + 8 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function channelsScheduleReadExpr() {
  return `(() => {
    const app = document.querySelector('wujie-app');
    const root = app && app.shadowRoot;
    if (!root) return { error: '发表页没打开' };
    const time = ([...root.querySelectorAll('.post-time-wrap input')].map(i => (i.value || '').trim()).find(Boolean) || '');
    const buttons = [...root.querySelectorAll('button')].map(b => (b.innerText || '').replace(/\\s+/g, ''));
    return { time, hasSchedule: buttons.includes('定时发表') };
  })()`;
}

export function channelsScheduleButtonExpr() {
  return `(() => {
    const app = document.querySelector('wujie-app');
    const root = app && app.shadowRoot;
    if (!root) return null;
    return [...root.querySelectorAll('button')].find(b => (b.innerText || '').replace(/\\s+/g, '') === '定时发表' && b.getClientRects().length) || null;
  })()`;
}

export function channelsScheduleDecision(read, expected) {
  if (!read || read.error) return { click: false, reason: read && read.error || '发表页没读到' };
  if (!expected) return { click: false, reason: '这期没有定时，不代点发表' };
  if ((read.time || '').trim() !== expected) return { click: false, reason: `定时没对上：页面是「${read.time || '空'}」，计划是「${expected}」，没有代点` };
  if (!read.hasSchedule) return { click: false, reason: '页面上没有「定时发表」，没有代点' };
  return { click: true, reason: '' };
}

// 已发布直接采。已定时的，到了视频号上的时间再采，没到的（比如下一天）不动。
export function taskDueForMetrics(task, episode, now = Date.now()) {
  if (!task) return false;
  if (task.state === 'published') return true;
  if (task.state !== 'scheduled') return false;
  const stamped = Date.parse(task.published_at || task.publishedAt || '');
  const noted = Date.parse(parseChannelsTime(task.detail) || '');
  const planned = Date.parse(episode && episode.schedule || '');
  const at = Number.isFinite(stamped) ? stamped : Number.isFinite(noted) ? noted : planned;
  return Number.isFinite(at) && at <= now;
}

export function parseChannelsTime(value) {
  const m = String(value || '').match(/(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T${(m[4] || '12').padStart(2, '0')}:${m[5] || '00'}:00+08:00`;
  const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

export function channelsFallbackId(seed) {
  return `h${createHash('sha256').update(String(seed)).digest('hex').slice(0, 16)}`;
}

export function channelsRows(cards) {
  if (!Array.isArray(cards)) throw new Error('视频号作品列表格式不对');
  const rows = [];
  const seen = new Set();
  for (const card of cards) {
    if (!card || card.unpublished) continue;
    const title = String(card.title || '').trim();
    if (!title) throw new Error('视频号作品标题没读到');
    const id = /^[A-Za-z0-9_-]{6,64}$/.test(card.id || '') ? card.id : channelsFallbackId(card.cover || `${title}\n${card.time || ''}`);
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({
      id, title,
      url: `https://channels.weixin.qq.com/platform/post/list#${encodeURIComponent(id)}`,
      publishedAt: parseChannelsTime(card.time),
      views: num(card.views), likes: num(card.likes), comments: num(card.comments), favorites: null, shares: num(card.shares),
      extra: num(card.recommend) == null ? {} : { 推荐: num(card.recommend) },
    });
  }
  return rows;
}

export async function collectChannelsVideos() {
  return withTab('https://channels.weixin.qq.com/platform/post/list', async (tab) => {
    const read = `(${readChannelsList.toString()})(document)`;
    const scroll = `(${scrollChannelsList.toString()})()`;
    let state = await evaluate(tab, read);
    for (let i = 0; i < 12 && !state?.error && !state?.cards?.length && !state?.empty; i++) {
      await sleep(1000);
      state = await evaluate(tab, read);
    }
    if (state?.error) throw new Error(state.error);
    const seen = new Map();
    let stagnant = 0;
    let loadingWaits = 0;
    for (let step = 0; step < 80; step++) {
      if (state?.error) throw new Error(state.error);
      if (!Array.isArray(state?.cards)) throw new Error('视频号作品列表未就绪');
      const before = seen.size;
      for (const card of state.cards) seen.set(`${card.id}|${card.title}|${card.time}|${card.cover}`, card);
      const done = state.ended || state.empty || (state.total != null && seen.size >= state.total);
      if (done) return channelsRows([...seen.values()]);
      if (seen.size === before && state.loading) {
        if (++loadingWaits < 14) {
          await sleep(1000);
          state = await evaluate(tab, read);
          continue;
        }
      } else loadingWaits = 0;
      stagnant = seen.size === before ? stagnant + 1 : 0;
      if (stagnant >= 3) {
        if (state.total != null && seen.size < state.total) throw new Error(`视频号未确认已加载全部作品（已读 ${seen.size} 条）`);
        return channelsRows([...seen.values()]);
      }
      await evaluate(tab, scroll);
      await sleep(1200);
      state = await evaluate(tab, read);
    }
    throw new Error('视频号作品太多，本次未保存');
  }, { wait: 9000, active: true });
}
