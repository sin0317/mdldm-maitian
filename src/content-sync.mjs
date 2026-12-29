// 内容运营同步：只读展示内容运营 Bot 用 DataTap 爬到的选题。
// 文件由内容运营整份覆盖写入 data/content-sync.json，这里每次请求都重新读，不缓存，也不写库。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PATH = path.join(ROOT, 'data', 'content-sync.json');

export function contentSyncPath() {
  return process.env.MAITIAN_CONTENT_SYNC || DEFAULT_PATH;
}

const text = (value, max) => String(value ?? '').trim().slice(0, max);
const validDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
};
const httpUrl = (s) => (/^https?:\/\//i.test(s) ? s : '');

export const EMPTY_SYNC = Object.freeze({ updatedAt: '', items: [] });

export function parseContentSync(raw, mtimeMs = Date.now()) {
  let data;
  try { data = JSON.parse(String(raw ?? '')); } catch { return { updatedAt: '', items: [] }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { updatedAt: '', items: [] };
  const parsedAt = typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
  const fallback = Number.isFinite(mtimeMs) ? mtimeMs : Date.now();
  const updatedAt = new Date(Number.isFinite(parsedAt) ? parsedAt : fallback).toISOString();
  const items = [];
  for (const entry of Array.isArray(data.items) ? data.items : []) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const date = text(entry.date, 10);
    const platform = text(entry.platform, 40);
    const keyword = text(entry.keyword, 100);
    const title = text(entry.title, 200);
    if (!validDate(date) || !platform || !keyword || !title) continue;
    const evidence = text(entry.evidence, 500);
    items.push({
      date,
      platform,
      keyword,
      title,
      note: text(entry.note, 400),
      evidence,
      evidenceUrl: httpUrl(evidence),
      status: entry.status === '已用' ? '已用' : '待用',
    });
  }
  return { updatedAt, items };
}

export function readContentSync(file = contentSyncPath()) {
  let stat;
  try { stat = fs.statSync(file); } catch { return { updatedAt: '', items: [] }; }
  if (!stat.isFile()) return { updatedAt: '', items: [] };
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return { updatedAt: '', items: [] }; }
  return parseContentSync(raw, stat.mtimeMs);
}
