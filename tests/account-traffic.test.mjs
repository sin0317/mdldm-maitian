import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initAccountTraffic, saveAccountVideos, accountTrafficView, syncAccountTraffic } from '../src/account-traffic.mjs';

// Keep the daily rows inside the 30-day history window regardless of CI date.
const daysAgo = n => new Date(Date.now() + 8 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
const day = daysAgo(2), nextDay = daysAgo(1);
const at = (d, hour = '08') => `${d}T${hour}:00:00.000Z`;
const video = (id, views = 0) => ({ id, title: `作品 ${id}`, url: `https://www.bilibili.com/video/${id}`, publishedAt: '2026-10-01T00:00:00.000Z', views, likes: 1, comments: null, favorites: 0, shares: null, extra: {} });
test('account collection keeps identical video IDs separate and includes zero views without registering projects', () => {
  const db = new DatabaseSync(':memory:'); initAccountTraffic(db);
  try {
    saveAccountVideos(db, 'bilibili', [video('BV1', 0)], at(day));
    saveAccountVideos(db, 'bilibili@second', [video('BV1', 12)], at(day));
    const v = accountTrafficView(db, ['bilibili', 'bilibili@second']);
    assert.equal(v.videos.length, 2);
    assert.equal(v.videos.find(x => x.platform === 'bilibili').views, 0);
    assert.equal(v.videos.find(x => x.platform === 'bilibili').comments, null);
    assert.equal(v.videos.find(x => x.platform === 'bilibili@second').views, 12);
    assert.equal(accountTrafficView(db, ['bilibili']).videos.length, 1);
    assert.equal(accountTrafficView(db, []).videos.length, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('episodes','tasks')").get().n, 0);
  } finally { db.close(); }
});
test('invalid later rows cannot overwrite earlier account data and repeat collection updates one daily sample', () => {
  const db = new DatabaseSync(':memory:'); initAccountTraffic(db);
  try {
    saveAccountVideos(db, 'bilibili', [video('BV1', 9)], at(day));
    assert.throws(() => saveAccountVideos(db, 'bilibili', [video('BV1', 99), video('BV2', -1)], at(day,'09')));
    assert.equal(accountTrafficView(db, ['bilibili']).videos[0].views, 9);
    saveAccountVideos(db, 'bilibili', [video('BV1', 10)], at(day,'09'));
    const view = accountTrafficView(db, ['bilibili']);
    assert.equal(view.videos[0].views, 10);
    assert.equal(view.history.length, 1);
    assert.equal(view.history[0].views, 10);
    assert.equal(view.history[0].day, day);
    assert.equal(view.videos[0].collectedAt, at(day,'09'));
    saveAccountVideos(db, 'bilibili', [], at(nextDay,'09'));
    assert.equal(accountTrafficView(db, ['bilibili']).videos.length, 0);
    assert.equal(db.prepare('SELECT views FROM account_videos').get().views, 10);
  } finally { db.close(); }
});
test('a thousand stored videos read quickly and disabled accounts stay excluded from history', () => {
  const db = new DatabaseSync(':memory:'); initAccountTraffic(db);
  try {
    saveAccountVideos(db, 'bilibili', Array.from({ length: 1000 }, (_, i) => video(`BV${i}`, i)), at(day,'09'));
    const started = performance.now(), view = accountTrafficView(db, ['bilibili']);
    assert.equal(view.videos.length, 1000);
    assert.equal(view.history[0].views, 499500);
    assert.equal(accountTrafficView(db, []).history.length, 0);
    assert.ok(performance.now() - started < 1000);
  } finally { db.close(); }
});
test('no enabled account returns immediately without reading stored traffic', () => {
  const db = { prepare() { throw new Error('unexpected database read'); } };
  assert.deepEqual(accountTrafficView(db, []), { videos: [], history: [], statuses: [] });
});
test('collection isolates an account failure and rejects concurrent or disabled-account writes', async () => {
  const db = new DatabaseSync(':memory:'); initAccountTraffic(db);
  const targets = [{ id: 'bilibili', uid: '100' }, { id: 'bilibili@second', uid: '200' }];
  try {
    let release; const wait = new Promise(resolve => { release = resolve; });
    const pending = syncAccountTraffic({ db, targets, read: async target => { await wait; if (target.id.endsWith('second')) throw new Error('登录过期'); return [video('BV1', 1)]; }, currentTargets: () => targets });
    await assert.rejects(syncAccountTraffic({ db, targets, read: async () => [] }), /正在进行/);
    release(); const result = await pending;
    assert.equal(result[0].count, 1); assert.match(result[1].error, /登录过期/);
    const v = accountTrafficView(db, targets.map(t => t.id));
    assert.equal(v.videos.length, 1); assert.equal(v.statuses.find(s => s.id.endsWith('second')).error, '登录过期');
    let reads = 0;
    const disabled = await syncAccountTraffic({ db, targets: [targets[0]], currentTargets: () => [], read: async () => { reads++; return [video('BV1', 100)]; } });
    assert.match(disabled[0].error, /配置已变更/);
    assert.equal(reads,0);
    assert.equal(accountTrafficView(db, ['bilibili']).videos[0].views, 1);
  } finally { db.close(); }
});
test('a replaced worker cannot overwrite a newer successful status', async () => {
  const db = new DatabaseSync(':memory:'); initAccountTraffic(db);
  try {
    let release, entered; const start = new Promise(resolve => {entered=resolve;});
    const wait = new Promise(resolve => {release=resolve;});
    const pending = syncAccountTraffic({db,targets:[{id:'bilibili'}],read:async()=>{entered();await wait;return [video('BV1',1)];}});
    await start;
    db.prepare('UPDATE account_traffic_lock SET owner=?').run('new-owner');
    saveAccountVideos(db,'bilibili',[video('BV1',12)]);
    release(); await pending;
    const v = accountTrafficView(db,['bilibili']);
    assert.equal(v.videos[0].views,12); assert.equal(v.statuses[0].error,'');
    assert.equal(db.prepare('SELECT owner FROM account_traffic_lock').get().owner,'new-owner');
  } finally { db.close(); }
});

test('state and snapshots are not overwritten when a configured account changes identity', async () => {
  const db = new DatabaseSync(':memory:'); initAccountTraffic(db);
  try {
    const targets = [{ id:'bilibili' }];
    const res = await syncAccountTraffic({ db,targets,read:async()=>({uid:'42',rows:[video('BV1',5)]}) });
    assert.equal(res[0].count,1);
    const dupe = await syncAccountTraffic({ db,targets:[{id:'bilibili@second'}],read:async()=>({uid:'42',rows:[video('BV1',5)]}) });
    assert.match(dupe[0].error,/另一个流量账号/);
    assert.equal(accountTrafficView(db,['bilibili@second']).videos.length,0);
    const swapped = await syncAccountTraffic({ db,targets,read:async()=>({uid:'43',rows:[video('BV2',50)]}) });
    assert.match(swapped[0].error,/历史数据不一致/);
    const v = accountTrafficView(db,['bilibili']);
    assert.equal(v.videos[0].views,5);
    assert.equal(v.videos.length,1);
    assert.match(v.statuses[0].error,/历史数据不一致/);
  } finally { db.close(); }
});

test('two brands keep the same platform without overwriting, and old tables migrate to sin', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE account_videos (
    platform TEXT, id TEXT, title TEXT, url TEXT, published_at TEXT,
    views INTEGER, likes INTEGER, comments INTEGER, favorites INTEGER, shares INTEGER, extra TEXT, collected_at TEXT, active INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(platform,id));
    CREATE TABLE account_traffic_daily (day TEXT, platform TEXT, views INTEGER, videos INTEGER, collected_at TEXT, PRIMARY KEY(day,platform));
    CREATE TABLE account_traffic_state (platform TEXT PRIMARY KEY, synced_at TEXT, count INTEGER, error TEXT);
    CREATE TABLE account_traffic_identity (platform TEXT PRIMARY KEY, uid TEXT NOT NULL);
    CREATE TABLE account_traffic_lock (id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT,until INTEGER);`);
  db.prepare('INSERT INTO account_videos VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)').run('bilibili', 'BV1', '旧作品', 'https://www.bilibili.com/video/BV1', '2026-10-01T00:00:00.000Z', 3, 0, 0, 0, 0, '{}', at(day));
  db.prepare('INSERT INTO account_traffic_daily VALUES (?,?,?,?,?)').run(day, 'bilibili', 3, 1, at(day));
  db.prepare('INSERT INTO account_traffic_state VALUES (?,?,?,?)').run('bilibili', at(day), 1, '');
  db.prepare('INSERT INTO account_traffic_identity VALUES (?,?)').run('bilibili', '42');
  initAccountTraffic(db);
  try {
    assert.equal(accountTrafficView(db, ['bilibili']).videos[0].views, 3);
    assert.equal(db.prepare("SELECT uid FROM account_traffic_identity WHERE brand='sin' AND platform='bilibili'").get().uid, '42');
    saveAccountVideos(db, 'bilibili', [video('BV9', 7)], at(day), null, 'sub');
    assert.equal(accountTrafficView(db, ['bilibili']).videos[0].id, 'BV1');
    assert.equal(accountTrafficView(db, ['bilibili'], 'sub').videos[0].id, 'BV9');
    assert.equal(accountTrafficView(db, ['bilibili'], 'sub').videos[0].views, 7);
    assert.equal(db.prepare('SELECT count(*) n FROM account_videos').get().n, 2);
  } finally { db.close(); }
});
