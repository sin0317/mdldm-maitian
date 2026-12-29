import { randomUUID } from 'node:crypto';
// 账号作品与发布工程分开保存，采集不会创建待发布任务。
// brand：sin 主账号，sub 副账号。不传就是 sin，旧调用不用改。
export function accountBrand(value) {
  return value === 'sub' ? 'sub' : 'sin';
}
function tableNames(db, table) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) return null;
  return db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
}
function migrateBrand(db, table, createSql, columns) {
  const names = tableNames(db, table);
  if (names?.includes('brand')) return;
  if (names) {
    db.exec(`ALTER TABLE ${table} RENAME TO ${table}__old`);
    db.exec(createSql);
    const have = columns.filter(c => names.includes(c));
    db.exec(`INSERT INTO ${table} (brand, ${have.join(',')}) SELECT 'sin', ${have.join(',')} FROM ${table}__old`);
    db.exec(`DROP TABLE ${table}__old`);
    return;
  }
  db.exec(createSql);
}
export function initAccountTraffic(db) {
  const videos = `CREATE TABLE account_videos (
    brand TEXT NOT NULL DEFAULT 'sin', platform TEXT, id TEXT, title TEXT, url TEXT, published_at TEXT,
    views INTEGER, likes INTEGER, comments INTEGER, favorites INTEGER, shares INTEGER, extra TEXT, collected_at TEXT, active INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(brand, platform, id))`;
  const daily = `CREATE TABLE account_traffic_daily (
    brand TEXT NOT NULL DEFAULT 'sin', day TEXT, platform TEXT, views INTEGER, videos INTEGER, collected_at TEXT, PRIMARY KEY(brand, day, platform))`;
  const state = `CREATE TABLE account_traffic_state (
    brand TEXT NOT NULL DEFAULT 'sin', platform TEXT, synced_at TEXT, count INTEGER, error TEXT, PRIMARY KEY(brand, platform))`;
  const identity = `CREATE TABLE account_traffic_identity (
    brand TEXT NOT NULL DEFAULT 'sin', platform TEXT, uid TEXT NOT NULL, PRIMARY KEY(brand, platform))`;
  migrateBrand(db, 'account_videos', videos, ['platform', 'id', 'title', 'url', 'published_at', 'views', 'likes', 'comments', 'favorites', 'shares', 'extra', 'collected_at', 'active']);
  migrateBrand(db, 'account_traffic_daily', daily, ['day', 'platform', 'views', 'videos', 'collected_at']);
  migrateBrand(db, 'account_traffic_state', state, ['platform', 'synced_at', 'count', 'error']);
  migrateBrand(db, 'account_traffic_identity', identity, ['platform', 'uid']);
  db.exec('CREATE TABLE IF NOT EXISTS account_traffic_lock (id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT,until INTEGER)');
}

export function saveAccountVideos(db, platform, rows, now = new Date().toISOString(), uid = null, brand = 'sin') {
  const b = accountBrand(brand);
  if (!Array.isArray(rows)) throw new Error('作品列表格式不对');
  const ids = new Set(), fields = ['views', 'likes', 'comments', 'favorites', 'shares'];
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id) || typeof row.title !== 'string' || !/^https:\/\//.test(row.url || '') || (row.publishedAt && !Number.isFinite(Date.parse(row.publishedAt)))) throw new Error('作品信息无效或重复');
    for (const key of fields) if (row[key] != null && (!Number.isSafeInteger(row[key]) || row[key] < 0)) throw new Error('作品流量数字无效');
    ids.add(row.id);
  }
  const day = new Date(Date.parse(now) + 8 * 3600e3).toISOString().slice(0, 10);
  const upsert = db.prepare(`INSERT INTO account_videos
    (brand, platform, id, title, url, published_at, views, likes, comments, favorites, shares, extra, collected_at, active)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1)
    ON CONFLICT(brand, platform, id) DO UPDATE SET title=excluded.title,url=excluded.url,published_at=excluded.published_at,
    views=excluded.views,likes=excluded.likes,comments=excluded.comments,favorites=excluded.favorites,shares=excluded.shares,extra=excluded.extra,collected_at=excluded.collected_at,active=1`);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (uid) {
      const binding = db.prepare('SELECT uid FROM account_traffic_identity WHERE brand=? AND platform=?').get(b, platform);
      if (binding?.uid && binding.uid !== uid) throw new Error('B站登录账号与历史数据不一致，请切回原账号或新增账号');
      if (db.prepare('SELECT 1 FROM account_traffic_identity WHERE brand=? AND uid=? AND platform<>?').get(b, uid, platform)) throw new Error('B站登录账号已被另一个流量账号使用');
      db.prepare('INSERT OR IGNORE INTO account_traffic_identity(brand, platform, uid) VALUES (?,?,?)').run(b, platform, uid);
    }
    db.prepare('UPDATE account_videos SET active=0 WHERE brand=? AND platform=?').run(b, platform);
    for (const row of rows) upsert.run(b, platform, row.id, row.title, row.url, row.publishedAt || null, ...fields.map(k => row[k] ?? null), JSON.stringify(row.extra || {}), now);
    const views = rows.every(r => r.views != null) ? rows.reduce((n, r) => n + r.views, 0) : null;
    db.prepare(`INSERT INTO account_traffic_daily (brand, day, platform, views, videos, collected_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(brand, day, platform) DO UPDATE SET views=excluded.views,videos=excluded.videos,collected_at=excluded.collected_at`).run(b, day, platform, views, rows.length, now);
    db.prepare(`INSERT INTO account_traffic_state (brand, platform, synced_at, count, error) VALUES (?,?,?,?, '')
      ON CONFLICT(brand, platform) DO UPDATE SET synced_at=excluded.synced_at,count=excluded.count,error=''`).run(b, platform, now, rows.length);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function accountTrafficView(db, ids, brand = 'sin') {
  if (!ids.length) return { videos: [], history: [], statuses: [] };
  const b = accountBrand(brand);
  const placeholders = ids.map(() => '?').join(',');
  const videos = db.prepare(`SELECT platform,id,title,url,published_at AS publishedAt,views,likes,comments,favorites,shares,collected_at AS collectedAt
    FROM account_videos WHERE brand=? AND active=1 AND platform IN (${placeholders}) ORDER BY published_at DESC,platform,id`).all(b, ...ids);
  const history = db.prepare(`SELECT day,platform,views,videos FROM account_traffic_daily WHERE brand=? AND platform IN (${placeholders}) AND day>=date('now','-30 day') ORDER BY day,platform`).all(b, ...ids);
  const saved = db.prepare(`SELECT platform AS id,synced_at AS syncedAt,count,error FROM account_traffic_state WHERE brand=? AND platform IN (${placeholders})`).all(b, ...ids);
  return { videos, history, statuses: ids.map(id => saved.find(s => s.id === id) || {id,syncedAt:null,count:0,error:''}) };
}

export async function syncAccountTraffic({ db, targets, read, currentTargets = () => targets, brand = 'sin' }) {
  const b = accountBrand(brand);
  const owner = randomUUID(), started = Date.now(), until = started + 15 * 60000;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('SELECT until FROM account_traffic_lock WHERE id=1').get()?.until > started) throw new Error('账号流量采集正在进行');
    db.prepare('INSERT INTO account_traffic_lock VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,until=excluded.until').run(owner, until);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  const result = [];
  try {
    for (const target of targets) {
      try {
        const checkTarget = async () => {
          const active = (await currentTargets()).find(t => t.id === target.id);
          if (!active || ['chromePort','chromeProfile'].some(k => active[k] !== target[k]) || target.uid !== active.uid) throw new Error('账号配置已变更，请重新采集');
        };
        await checkTarget();
        const fetched = await read(target);
        const { rows, uid = null } = Array.isArray(fetched) ? { rows: fetched } : fetched;
        await checkTarget();
        if (Date.now() >= until || db.prepare('SELECT owner FROM account_traffic_lock WHERE id=1').get()?.owner !== owner) throw new Error('采集已超时，请重试');
        saveAccountVideos(db, target.id, rows, new Date().toISOString(), uid, b);
        result.push({ id: target.id, count: rows.length });
      } catch (e) {
        const error = String(e?.message || e || '采集失败').slice(0, 220);
        if (Date.now() < until && db.prepare('SELECT owner FROM account_traffic_lock WHERE id=1').get()?.owner === owner) db.prepare('INSERT INTO account_traffic_state(brand, platform, error) VALUES (?,?,?) ON CONFLICT(brand, platform) DO UPDATE SET error=excluded.error').run(b, target.id, error);
        result.push({ id: target.id, error });
      }
    }
    return result;
  } finally { db.prepare('DELETE FROM account_traffic_lock WHERE id=1 AND owner=?').run(owner); }
}
