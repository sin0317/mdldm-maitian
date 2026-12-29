// 选题自动补充：按账号资料让豆包补几条待选，去重后写进 topics。定时由守护进程每天跑一次，页面上也有手动按钮。
import crypto from 'node:crypto';
import { db, getMeta, setMeta } from './db.mjs';
import { config } from './feishu.mjs';
import { topicView } from './topics.mjs';

const ARK = 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
const MODEL = 'doubao-seed-2-1-lite-260915';
// 常见违规词：命中了就不收。产品专属忌讳词请写在自己的 topicPrompt 里。
const BAD = /(疗效|药效|治愈|根治|降血压|降压|补肾|壮阳|抗衰老|抗癌|增强免疫|预防|功效|最好|第一品牌|百分百)/;

const clip = (value, max) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

function parseList(text) {
  const s = String(text || '').replace(/```json|```/gi, '').trim();
  const a = s.indexOf('['), b = s.lastIndexOf(']');
  if (a < 0 || b <= a) return [];
  try { const arr = JSON.parse(s.slice(a, b + 1)); return Array.isArray(arr) ? arr : []; } catch { return []; }
}

export async function refreshTopics(brand, { auto = false } = {}) {
  const who = brand === 'sub' ? 'sub' : 'sin';
  const view = topicView(who);
  if (auto && view.open.length >= 12) {
    setMeta(`topicsRefresh:${who}`, new Date().toISOString());
    return { added: 0, skipped: true, view: topicView(who) };
  }
  const key = (process.env.ARK_API_KEY || '').trim();
  if (!key) throw Object.assign(new Error('没有配置 ARK_API_KEY，刷新不了'), { status: 503 });

  const seen = new Set([...view.open, ...view.dated].map(x => x.title));
  for (const t of view.taken || []) seen.add(t.name);
  const existing = [...seen].join('、');

  const custom = config.brands?.[who]?.topicPrompt || config.topicPrompt || '';
  const prompt = typeof custom === 'string' && custom.trim()
    ? custom.replaceAll('{{existing}}', existing)
    : `你是这个账号的选题策划。这个号每天发一条竖屏口播短视频，一条只回答一个观众会搜的问题。

账号主题与事实（只能按这些说，不能编；可在 config.json 的 topicPrompt 或 brands.<品牌>.topicPrompt 里换成自己的资料，并用 {{existing}} 引用已有选题）：
- 这里写你的产品名、类型、主要卖点、适用人群、规格、产地等可核对的事实。
- 不确定的数字和说法不要编，不做功效承诺。

已经有或已排期的选题：${existing}

请再想 6 条全新的选题。上面已经有的标题一个都不要用，也不要换句话重复同一件事。每条输出一个 JSON 对象，放在一个 JSON 数组里返回，不要别的文字：
[{"title":"观众会搜的那句，不超过16个字","hook":"开口第一句，不超过25个字，像人说话","source":"从哪来的，比如包装上的哪一行或常见疑问","note":"拍的时候要注意什么，哪些话不能说"}]

要求：
- 只说资料里能核对的事实，不讲医疗功效。
- 不碰已经做过或排期的角度。
- 不念没看清的数字，不念经销商、电话、条码。
- 钩子可以用「千万别再……」这类说法，但下一句要转到这个产品是给谁用的。`;

  const res = await fetch(ARK, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.85, max_tokens: 1000, thinking: { type: 'disabled' } }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw Object.assign(new Error(`豆包没返回：${res.status} ${t.slice(0, 120)}`), { status: 502 });
  }
  const j = await res.json().catch(() => null);
  const text = j?.choices?.[0]?.message?.content || '';
  const list = parseList(text);
  let added = 0;
  const ins = db.prepare(`INSERT INTO topics (id, brand, title, hook, source, note, status, scheduled_on, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pool', NULL, ?)`);
  const base = Date.now();
  list.forEach((item, i) => {
    const title = clip(item?.title, 40), hook = clip(item?.hook, 80), source = clip(item?.source, 80), note = clip(item?.note, 400);
    if (title.length < 4 || seen.has(title)) return;
    if (BAD.test(title + hook + note)) return;
    seen.add(title);
    ins.run(`auto-${crypto.randomBytes(4).toString('hex')}`, who, title, hook, source ? `自动补充 · ${source}` : '自动补充', note, new Date(base + i).toISOString());
    added += 1;
  });
  setMeta(`topicsRefresh:${who}`, new Date().toISOString());
  return { added, skipped: false, view: topicView(who) };
}

export function lastTopicRefresh(brand) {
  return getMeta(`topicsRefresh:${brand === 'sub' ? 'sub' : 'sin'}`) || '';
}
