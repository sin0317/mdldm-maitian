import test from 'node:test';
import assert from 'node:assert/strict';
import { channelsRows, channelsScheduleButtonExpr, channelsScheduleDecision, channelsScheduleExpected, parseChannelsTime, readChannelsList, taskDueForMetrics } from '../src/account-channels.mjs';
import { channelsNeedles } from '../src/metrics.mjs';

const item = (text, metrics, extra = {}) => ({
  getAttribute: (key) => extra[key] || '',
  innerHTML: extra.html || '',
  innerText: text,
  parentElement: null,
  querySelector: () => extra.img || null,
  querySelectorAll: (sel) => sel === '.data-item' ? metrics : [],
});

test('channel cards keep published videos and skip ones still waiting', () => {
  const published = item('开封夜市\n2026年12月1日 18:00', [
    { innerHTML: 'eyes', innerText: '1.2万' },
    { innerHTML: 'outlined-like', innerText: '3' },
    { innerHTML: 'comment', innerText: '4' },
    { innerHTML: 'icon-share', innerText: '5' },
    { innerHTML: 'thumb', innerText: '6' },
  ], { html: 'objectId":"142857001"' });
  const waiting = item('还没发\n定时发布', [], { 'data-id': '142857002' });
  const root = {
    innerText: '没有更多',
    querySelectorAll: (sel) => sel === '.post-feed-item' ? [published, waiting] : [],
  };
  const document = {
    location: { href: 'https://channels.weixin.qq.com/platform/post/list' },
    body: { innerText: '内容管理' },
    querySelector: (sel) => sel === 'wujie-app' ? { shadowRoot: root } : null,
  };
  const read = readChannelsList(document);
  assert.equal(read.ended, true);
  assert.equal(read.cards[0].id, '142857001');
  const rows = channelsRows(read.cards);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].views, 12000);
  assert.equal(rows[0].likes, 3);
  assert.equal(rows[0].shares, 5);
  assert.equal(rows[0].extra.推荐, 6);
  assert.equal(rows[0].publishedAt, parseChannelsTime('2026年12月1日 18:00'));
  assert.match(rows[0].url, /^https:\/\/channels\.weixin\.qq\.com\/platform\/post\/list#142857001$/);
});

test('channel login page is reported instead of an empty list', () => {
  const read = readChannelsList({
    location: { href: 'https://channels.weixin.qq.com/login.html' },
    body: { innerText: '微信扫码' },
    querySelector: () => null,
  });
  assert.equal(read.error, '视频号没有登录');
});

test('a card without an object id keeps the same fallback id', () => {
  const card = { title: '同一条', time: '', cover: 'https://example.test/a.jpg', views: '8' };
  const [a] = channelsRows([card]);
  const [b] = channelsRows([card]);
  assert.equal(a.id, b.id);
  assert.match(a.id, /^h[0-9a-f]{16}$/);
});

test('channels schedule click only happens when the page time matches and the button is 定时发表', () => {
  assert.equal(channelsScheduleExpected('2026-12-17T18:00:00+08:00'), '2026-12-17 18:00');
  assert.equal(channelsScheduleDecision({ time: '2026-12-17 18:00', hasSchedule: true }, '2026-12-17 18:00').click, true);
  assert.equal(channelsScheduleDecision({ time: '2026-12-17 19:00', hasSchedule: true }, '2026-12-17 18:00').click, false);
  assert.equal(channelsScheduleDecision({ time: '2026-12-17 18:00', hasSchedule: false }, '2026-12-17 18:00').click, false);
  assert.equal(channelsScheduleDecision({ error: '发表页没打开' }, '2026-12-17 18:00').click, false);
  const expr = channelsScheduleButtonExpr();
  assert.match(expr, /定时发表/);
  assert.doesNotMatch(expr, /=== '发表'/);
});

test('traffic collection includes a scheduled video only after its time', () => {
  const now = Date.parse('2026-12-16T18:31:00+08:00');
  const today = { state: 'scheduled', published_at: '', detail: '用户已点击定时发表；视频号显示 2026-12-16 17:00' };
  assert.equal(taskDueForMetrics(today, { schedule: '2026-12-16T18:00:00+08:00' }, now), true);
  const tomorrow = { state: 'scheduled', published_at: '2026-12-17T19:00:00+08:00', detail: '视频号定时 2026-12-17 19:00，计划是 18:00' };
  assert.equal(taskDueForMetrics(tomorrow, { schedule: '2026-12-17T18:00:00+08:00' }, now), false);
  assert.equal(taskDueForMetrics({ state: 'published', published_at: '' }, { schedule: '' }, now), true);
  assert.equal(taskDueForMetrics({ state: 'awaiting_user' }, { schedule: '2026-12-16T17:00:00+08:00' }, now), false);
});

test('channels metrics match the short title when the description starts with another sentence', () => {
  const needles = channelsNeedles({
    shortTitle: '示例短标题',
    body: '这是示例正文。\n第二行。',
  });
  assert.ok(needles.includes('示例短标题'));
  assert.ok(needles.includes('这是示例正文。'));
  const card = '示例短标题\n2026年12月16日 17:00\n播放 12';
  const waiting = '示例短标题\n将于2026年12月17日 19:00发布';
  const hit = (text) => !/定时发布|将于|审核中|审核未通过|未发布/.test(text) && needles.some((n) => text.includes(n));
  assert.equal(hit(card), true);
  assert.equal(hit(waiting), false);
});
