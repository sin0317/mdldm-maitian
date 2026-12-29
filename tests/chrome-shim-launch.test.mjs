import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const cfgDir = await mkdtemp(path.join(os.tmpdir(), 'maitian-launch-cfg-'));
process.env.MAITIAN_CONFIG = path.join(cfgDir, 'config.json');
await writeFile(process.env.MAITIAN_CONFIG, '{}');
const { createConnection } = await import('../src/chrome-shim.mjs');
test.after(() => rm(cfgDir, { recursive: true, force: true }));

// 专用 Chrome 启动：并发只拉一次，已有的直接复用，首次开真实页面时关掉自带空白页。
test('multiple launch calls share one Chrome start and reuse the running browser', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-launch-single-'));
  const profile = path.join(dir, 'profile');
  let up = false, spawns = 0;
  const realFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = realFetch; await rm(dir, { recursive: true, force: true }); });
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    assert.equal(u.pathname, '/json/version');
    if (!up) throw new Error('connect refused');
    return { ok: true, json: async () => ({ webSocketDebuggerUrl: `ws://127.0.0.1:${u.port}/devtools/browser/test` }) };
  });
  const api = createConnection(19333, profile, { spawnChrome: () => { spawns++; setTimeout(() => { up = true; }, 20); return { on() {}, unref() {} }; } });
  await Promise.all([api.launchChrome(), api.launchChrome(), api.launchChrome()]);
  assert.equal(spawns, 1);
  await api.launchChrome();
  assert.equal(spawns, 1, 'already running Chrome must be reused without spawning another window');
  api.closeConnection();
});

test('concurrent launches from different connections only spawn Chrome and wait for the port', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-launch-lock-'));
  const profile = path.join(dir, 'profile');
  let up = false, spawns = 0;
  t.after(async () => { await rm(dir, { recursive: true, force: true }); });
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (!up) throw new Error('connect refused');
    return { ok: true, json: async () => ({ webSocketDebuggerUrl: `ws://127.0.0.1:${u.port}/devtools/browser/test` }) };
  });
  const spawnChrome = () => { spawns++; setTimeout(() => { up = true; }, 20); return { on() {}, unref() {} }; };
  const a = createConnection(19334, profile, { spawnChrome });
  const b = createConnection(19334, profile, { spawnChrome });
  await Promise.all([a.launchChrome(), b.launchChrome()]);
  assert.equal(spawns, 1);
  a.closeConnection(); b.closeConnection();
});

test('first real page replaces the initial blank tab of a newly launched Chrome', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-launch-blank-'));
  const profile = path.join(dir, 'profile');
  let up = false, spawns = 0;
  const trace = [];
  let rooms = [{ targetId: 'blank-1', type: 'page', url: 'chrome://newtab/' }];
  let next = 0;
  t.after(async () => { await rm(dir, { recursive: true, force: true }); });
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!up) throw new Error('connect refused');
    return { ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://127.0.0.1:19335/devtools/browser/test' }) };
  });
  class Socket {
    readyState = 1;
    constructor() { queueMicrotask(() => this.onopen()); }
    send(raw) {
      const { id, method, params } = JSON.parse(raw);
      trace.push([method, params]);
      let result = {};
      if (method === 'Target.getTargets') result.targetInfos = rooms;
      if (method === 'Target.createTarget') {
        result.targetId = `page-${++next}`;
        rooms.push({ targetId: result.targetId, type: 'page', url: params.url });
      }
      if (method === 'Target.closeTarget') rooms = rooms.filter((r) => r.targetId !== params.targetId);
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ id, result }) }));
    }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const realWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  t.after(() => { globalThis.WebSocket = realWebSocket; });
  const api = createConnection(19335, profile, { spawnChrome: () => { spawns++; setTimeout(() => { up = true; }, 20); return { on() {}, unref() {} }; } });
  const tab = await api.chrome.tabs.create({ url: 'https://channels.weixin.qq.com/platform/post/list' });
  assert.equal(spawns, 1);
  assert.equal(tab.url, 'https://channels.weixin.qq.com/platform/post/list');
  assert.deepEqual(trace.filter(([method]) => method === 'Target.closeTarget').map(([, p]) => p.targetId), ['blank-1']);
  assert.equal(rooms.some((r) => r.targetId === 'blank-1'), false);
  assert.equal(rooms.some((r) => r.url === 'https://channels.weixin.qq.com/platform/post/list'), true);
  api.closeConnection();
});

test('an already open Chrome keeps its own tabs and is never closed or spawned twice', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-launch-open-'));
  const profile = path.join(dir, 'profile');
  const trace = [];
  let rooms = [{ targetId: 'user-newtab', type: 'page', url: 'chrome://newtab/' }];
  t.after(async () => { await rm(dir, { recursive: true, force: true }); });
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).pathname, '/json/version');
    return { ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://127.0.0.1:19336/devtools/browser/test' }) };
  });
  class Socket {
    readyState = 1;
    constructor() { queueMicrotask(() => this.onopen()); }
    send(raw) {
      const { id, method, params } = JSON.parse(raw);
      trace.push([method, params]);
      let result = {};
      if (method === 'Target.getTargets') result.targetInfos = rooms;
      if (method === 'Target.createTarget') { result.targetId = 'page-new'; rooms.push({ targetId: result.targetId, type: 'page', url: params.url }); }
      if (method === 'Target.closeTarget') rooms = rooms.filter((r) => r.targetId !== params.targetId);
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ id, result }) }));
    }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const realWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  t.after(() => { globalThis.WebSocket = realWebSocket; });
  const api = createConnection(19336, profile, { spawnChrome: () => { throw new Error('should not spawn'); } });
  await api.chrome.tabs.create({ url: 'https://channels.weixin.qq.com/platform/post/list' });
  assert.equal(trace.some(([method]) => method === 'Target.closeTarget'), false);
  assert.equal(rooms.some((r) => r.targetId === 'user-newtab'), true);
  api.closeConnection();
});
