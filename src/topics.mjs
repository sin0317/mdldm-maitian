// 选题板。对标视频不在这里抓。点某一天只改日历，不写脚本。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, getMeta } from './db.mjs';

const HUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'hub.mjs');

db.exec(`CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  title TEXT NOT NULL,
  hook TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pool',
  scheduled_on TEXT,
  created_at TEXT NOT NULL
)`);

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

const clip = (value, max) => String(value ?? '').trim().slice(0, max);

const SEEDS = [
  {
    id: 'seed-demo-who',
    title: '这个产品适合哪类人',
    hook: '先说结论，适合这样的人。',
    source: '产品说明',
    note: '示例选题：换成自己的产品资料后再排期；只讲看得见的事实，不编功效。',
  },
  {
    id: 'seed-demo-how',
    title: '怎么用才不容易踩坑',
    hook: '用之前，先看这三点。',
    source: '使用说明',
    note: '示例选题：把用法讲清楚；没核实的数字不要念。',
  },
  {
    id: 'seed-demo-diff',
    title: '和同类产品有什么不一样',
    hook: '差别主要在这一处。',
    source: '包装或详情页',
    note: '示例选题：只做客观对比，不贬低其他品牌。',
  },
  {
    id: 'seed-demo-faq',
    title: '大家最常问的一个问题',
    hook: '这个问题被问得最多。',
    source: '评论区高频问题',
    note: '示例选题：回答要能被资料核对，不确定就说不确定。',
  },
];

function ensureSeeds(brand) {
  if (brand !== 'sub') return;
  const insert = db.prepare(`INSERT INTO topics (id, brand, title, hook, source, note, status, scheduled_on, created_at)
    VALUES (?, 'sub', ?, ?, ?, ?, ?, ?, ?)`);
  const has = db.prepare('SELECT 1 FROM topics WHERE id=?');
  const base = Date.now();
  SEEDS.forEach((item, index) => {
    if (has.get(item.id)) return;
    let status = 'pool', scheduled = null;
    if (item.matchDay) {
      const episode = dayEpisode('sub', item.matchDay);
      if (episode && episode.name === item.title) {
        status = 'dated';
        scheduled = item.matchDay;
      }
    }
    insert.run(item.id, item.title, item.hook, item.source, item.note, status, scheduled, new Date(base + index).toISOString());
  });
}

function dayEpisode(brand, day) {
  return db.prepare(`SELECT id, name, schedule FROM episodes
    WHERE COALESCE(brand, 'sin')=? AND schedule LIKE ? ORDER BY schedule LIMIT 1`).get(brand, `${day}%`);
}

function readHot() {
  const raw = getMeta('hotlist');
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    const list = (rows) => (Array.isArray(rows) ? rows : []).slice(0, 10).map(item => ({
      title: String(item?.title || '').slice(0, 40),
      heat: String(item?.heat || '').slice(0, 20),
      href: String(item?.href || '').slice(0, 240),
    })).filter(item => item.title);
    return {
      grabbedAt: String(data.grabbedAt || ''),
      douyin: list(data.douyin),
      bilibili: list(data.bilibili),
      xhs: list(data.xhs),
      errors: (Array.isArray(data.errors) ? data.errors : []).map(item => String(item).slice(0, 80)).slice(0, 3),
    };
  } catch { return null; }
}

function rowOut(row) {
  return {
    id: row.id, title: row.title, hook: row.hook, source: row.source, note: row.note,
    status: row.status, scheduledOn: row.scheduled_on || '',
  };
}

export function topicView(brand) {
  const who = brand === 'sub' ? 'sub' : 'sin';
  ensureSeeds(who);
  const rows = db.prepare(`SELECT * FROM topics WHERE brand=? ORDER BY created_at`).all(who);
  const today = new Date().toLocaleDateString('sv-SE');
  const taken = db.prepare(`SELECT substr(schedule, 1, 10) AS day, name FROM episodes
    WHERE COALESCE(brand, 'sin')=? AND schedule >= ? ORDER BY schedule`).all(who, today);
  return {
    ok: true,
    open: rows.filter(row => row.status !== 'dated').map(rowOut),
    dated: rows.filter(row => row.status === 'dated').map(rowOut),
    taken,
    lastRefresh: getMeta(`topicsRefresh:${who}`) || '',
    hot: readHot(),
  };
}

export function addTopic(brand, body) {
  const who = brand === 'sub' ? 'sub' : 'sin';
  const title = clip(body.title, 40);
  if (title.length < 4) fail(400, '那一句太短了');
  const same = db.prepare('SELECT 1 FROM topics WHERE brand=? AND title=?').get(who, title);
  if (same) fail(409, '这句已经在里面了');
  const id = `topic-${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`INSERT INTO topics (id, brand, title, hook, source, note, status, scheduled_on, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pool', NULL, ?)`).run(
    id, who, title, clip(body.hook, 80), clip(body.source, 80), clip(body.note, 400), new Date().toISOString(),
  );
  return topicView(who);
}

export function scheduleTopic(brand, body) {
  const who = brand === 'sub' ? 'sub' : 'sin';
  const day = String(body.day || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail(400, '日期不对');
  const [year, month, date] = day.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, date));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== date) fail(400, '日期不对');
  const today = new Date().toLocaleDateString('sv-SE');
  if (day < today) fail(400, '过去的日期不占');
  const topic = db.prepare('SELECT * FROM topics WHERE id=? AND brand=?').get(body.id, who);
  if (!topic) fail(404, '没有这条选题');
  if (topic.status === 'dated' && topic.scheduled_on !== day) fail(409, `这句已经占在 ${topic.scheduled_on}`);
  const taken = dayEpisode(who, day);
  if (taken && taken.name !== topic.title) fail(409, `${day.slice(5)} 已经是「${taken.name}」，不盖掉`);
  if (!taken) {
    const run = spawnSync(process.execPath, [HUB, 'slot', `${day}@18:00`, topic.title, '--brand', who], {
      encoding: 'utf8', timeout: 20000,
    });
    if (run.status !== 0) {
      const line = String(run.stderr || run.stdout || '').split('\n').map(item => item.trim()).filter(Boolean).pop() || '日历没改上';
      fail(409, line.replace(/^出错：/, ''));
    }
  }
  db.prepare(`UPDATE topics SET status='dated', scheduled_on=? WHERE id=?`).run(day, topic.id);
  return topicView(who);
}
