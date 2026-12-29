import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm, utimes } from 'node:fs/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { parseContentSync, readContentSync } = await import('../src/content-sync.mjs');

test('内容运营同步解析：字段归一、坏条忽略、缺省值补齐', () => {
  const raw = JSON.stringify({
    updatedAt: '2026-12-29T14:30:00+08:00',
    items: [
      { date: '2026-12-29', platform: '抖音', keyword: '示例关键词', title: '选题标题', note: '一句说明', evidence: 'https://example.test/a', status: '待用' },
      { date: '2026-12-29', platform: '视频号', keyword: '示例词', title: '没有状态和证据', note: '说明', status: '其他' },
      { date: '2026-12-29', platform: '小红书', keyword: '叶', title: '普通文字证据', evidence: '截图在群聊里', status: '已用' },
      { date: '2026-12-29', platform: '抖音', keyword: '', title: '缺关键词' },
      { date: '2026/12/29', platform: '抖音', keyword: '示例词', title: '日期格式不对' },
      null,
      '坏条目',
    ],
  });
  const out = parseContentSync(raw, Date.parse('2026-12-29T06:30:00Z'));
  assert.equal(out.updatedAt, '2026-12-29T06:30:00.000Z');
  assert.equal(out.items.length, 3);
  assert.deepEqual(out.items[0], {
    date: '2026-12-29', platform: '抖音', keyword: '示例关键词', title: '选题标题', note: '一句说明',
    evidence: 'https://example.test/a', evidenceUrl: 'https://example.test/a', status: '待用',
  });
  // 其他平台值原样显示，status 缺省或非法时回到待用
  assert.equal(out.items[1].platform, '视频号');
  assert.equal(out.items[1].status, '待用');
  assert.equal(out.items[1].evidenceUrl, '');
  // 非 http(s) 证据只保留文字，不生成可点击链接
  assert.equal(out.items[2].evidence, '截图在群聊里');
  assert.equal(out.items[2].evidenceUrl, '');
  assert.equal(out.items[2].status, '已用');
});

test('内容运营同步解析：缺 updatedAt 用文件时间，坏 JSON/非对象返回空', () => {
  const mtime = Date.parse('2026-12-29T05:00:00Z');
  const noTime = parseContentSync(JSON.stringify({ items: [{ date: '2026-12-29', platform: '抖音', keyword: '示例关键词', title: '标题' }] }), mtime);
  assert.equal(noTime.updatedAt, new Date(mtime).toISOString());
  assert.equal(noTime.items.length, 1);
  assert.equal(parseContentSync('{bad', mtime).items.length, 0);
  assert.equal(parseContentSync('{bad', mtime).updatedAt, '');
  assert.deepEqual(parseContentSync('{"items":"不是数组"}', mtime), { updatedAt: new Date(mtime).toISOString(), items: [] });
});

test('内容运营同步读文件：不存在、坏 JSON、条目按时间兜底', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-content-sync-'));
  t.after(async () => { await rm(dir, { recursive: true, force: true }); });
  const file = path.join(dir, 'content-sync.json');
  assert.deepEqual(readContentSync(file), { updatedAt: '', items: [] });
  await writeFile(file, '{broken');
  assert.deepEqual(readContentSync(file), { updatedAt: '', items: [] });
  await writeFile(file, JSON.stringify({ items: [{ date: '2026-12-29', platform: '抖音', keyword: '示例关键词', title: '标题' }] }));
  const stamp = new Date('2026-12-29T06:30:00Z');
  await utimes(file, stamp, stamp);
  const out = readContentSync(file);
  assert.equal(out.updatedAt, stamp.toISOString());
  assert.equal(out.items.length, 1);
});

test('内容运营同步接口只读、实时读文件、需要口令', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-content-sync-web-'));
  process.env.MAITIAN_CONFIG = path.join(dir, 'config.json');
  process.env.MAITIAN_DB = path.join(dir, 'test.db');
  const syncFile = path.join(dir, 'content-sync.json');
  process.env.MAITIAN_CONTENT_SYNC = syncFile;
  await writeFile(process.env.MAITIAN_CONFIG, JSON.stringify({ rootPath: dir, web: { port: 0, key: 'sync-test' } }));
  const { db } = await import('../src/db.mjs');
  const { startWeb } = await import('../src/web.mjs');
  const server = startWeb();
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    delete process.env.MAITIAN_CONTENT_SYNC;
    await rm(dir, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const host = `http://127.0.0.1:${server.address().port}`;
  const headers = { cookie: 'mt_key=sync-test' };
  assert.equal((await fetch(host + '/api/content-sync')).status, 401);
  // 文件还没写入：返回空态，不报错
  const emptyRes = await fetch(host + '/api/content-sync', { headers });
  assert.equal(emptyRes.status, 200);
  assert.equal(emptyRes.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await emptyRes.json(), { updatedAt: '', items: [] });
  // 写入后立刻读到；再次覆盖后立即变，证明没缓存
  const first = JSON.stringify({ updatedAt: '2026-12-29T14:30:00+08:00', items: [{ date: '2026-12-29', platform: '抖音', keyword: '示例关键词', title: '第一条', note: '说明', evidence: 'https://example.test/1', status: '待用' }] });
  await writeFile(syncFile, first, 'utf8');
  const one = await (await fetch(host + '/api/content-sync', { headers })).json();
  assert.equal(one.updatedAt, '2026-12-29T06:30:00.000Z');
  assert.equal(one.items[0].title, '第一条');
  const second = JSON.stringify({ updatedAt: '2026-12-29T15:00:00+08:00', items: [{ date: '2026-12-29', platform: '微信视频号', keyword: '示例关键词', title: '第二条', status: '已用' }] });
  await writeFile(syncFile, second, 'utf8');
  const two = await (await fetch(host + '/api/content-sync', { headers })).json();
  assert.equal(two.items[0].title, '第二条');
  assert.equal(two.items[0].platform, '微信视频号');
  // 坏 JSON 不崩，返回空
  await writeFile(syncFile, '{not json', 'utf8');
  const broken = await fetch(host + '/api/content-sync', { headers });
  assert.equal(broken.status, 200);
  assert.deepEqual(await broken.json(), { updatedAt: '', items: [] });
  // 只读：POST 不允许，文件没被接口改过
  assert.equal((await fetch(host + '/api/content-sync', { method: 'POST', headers })).status, 405);
  assert.equal(fs.readFileSync(syncFile, 'utf8'), '{not json');
});

test('选题页渲染内容运营同步区，证据新标签打开，空态有提示', () => {
  const pages = fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src', 'web', 'mt.css'), 'utf8');
  assert.match(pages, /内容运营同步/);
  assert.match(pages, /api\/content-sync/);
  assert.match(pages, /target="_blank" rel="noreferrer">\$\{esc\(item\.evidence\)\}/);
  assert.match(pages, /内容运营还没同步选题过来/);
  assert.match(pages, /上次同步 /);
  assert.match(pages, /syncRow/);
  assert.match(pages, /item\.status === '已用'/);
  assert.match(css, /\.sync-item/);
  assert.match(css, /\.sync-badge/);
});
