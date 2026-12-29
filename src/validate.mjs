// 校验一期的 publish.json：文件齐全、各平台字段和字数、成片是 faststart。
// 字段规则来自麦田发布助手的 lib/bundle.js，跟着插件一起更新。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { pluginDir } from './plugin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COPY_KEYS = ['title', 'shortTitle', 'body', 'desc', 'text', 'description', 'caption', 'topics', 'tags'];
const FIELD = { title: '标题', shortTitle: '短标题', body: '正文', desc: '简介', text: '正文', description: '描述', caption: '文案', topics: '话题', tags: '标签' };
const PLAT = { channels: '视频号', douyin: '抖音', xhs: '小红书', bilibili: 'B站', kuaishou: '快手', zhihu: '知乎', youtube: 'YouTube', x: 'X', instagram: 'Instagram', threads: 'Threads', wechat: '公众号' };
const DEFAULT_RED_WORDS = ['瑜伽', '功效', '蓝帽子', '中老年', '茶'];
const DEFAULT_RED_LINE = new RegExp(DEFAULT_RED_WORDS.join('|'));

function readConfig() {
  const file = process.env.MAITIAN_CONFIG || path.join(ROOT, 'config.json');
  try {
    if (!fs.existsSync(file)) return {};
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch { return {}; }
}

// config.validate.redWords 可以写数组（按词匹配，自动转义）或正则字符串；不配置时保留原来的五个词。
// 配成空数组或空字符串表示停用红线词检查。
export function redLineRule(config = readConfig()) {
  const raw = config?.validate?.redWords;
  if (raw === undefined || raw === null) return DEFAULT_RED_LINE;
  if (Array.isArray(raw)) {
    const words = raw.map(w => String(w).trim()).filter(Boolean);
    if (!words.length) return null;
    const escaped = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return new RegExp(escaped);
  }
  if (typeof raw === 'string') {
    const pattern = raw.trim();
    if (!pattern) return null;
    try { return new RegExp(pattern); } catch { return DEFAULT_RED_LINE; }
  }
  return DEFAULT_RED_LINE;
}

function copyText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string').join('\n');
  return '';
}

// 填写前停住。红线词不进任何要填的文案；视频号短标题不能有中文逗号。
export function fillBlocks(project, config = readConfig()) {
  const hits = [];
  const redLine = redLineRule(config);
  for (const [id, item] of Object.entries(project?.platforms || {})) {
    if (!item || item.skip) continue;
    const name = PLAT[id] || id;
    for (const key of COPY_KEYS) {
      const text = copyText(item[key]);
      const word = redLine ? text.match(redLine) : null;
      if (word) hits.push(`${name}${FIELD[key]}里有「${word[0]}」，没有开始填写`);
    }
    const shortTitle = copyText(item.shortTitle);
    if (id === 'channels' && shortTitle.includes('，')) hits.push('视频号短标题里有中文逗号，没有开始填写');
  }
  return hits;
}

export async function validateProject(dir, config = readConfig()) {
  const b = JSON.parse(fs.readFileSync(path.join(dir, 'publish.json'), 'utf8'));
  const blocks = fillBlocks(b, config);
  const { validate, PLATFORMS, len } = await import(pathToFileURL(path.join(pluginDir(), 'lib', 'bundle.js')).href);
  const files = new Set();
  const walk = (d) => fs.readdirSync(d).forEach(n => { const p = path.join(d, n); fs.statSync(p).isDirectory() ? walk(p) : files.add(path.relative(dir, p).split(path.sep).join('/')); });
  walk(dir);
  const { errors, warnings } = validate(b, files);
  errors.push(...blocks);
  // moov 必须在文件头，否则小红书报「无视频流信息」、抖音不出表单
  if (b.video && files.has(b.video)) {
    try {
      const fd = fs.openSync(path.join(dir, b.video), 'r'); const buf = Buffer.alloc(1 << 16); fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
      let off = 0, first = null;
      while (off + 8 <= buf.length) { const size = buf.readUInt32BE(off), type = buf.toString('latin1', off + 4, off + 8);
        if (type === 'moov' || type === 'mdat') { first = type; break; } if (size < 8) break; off += size; }
      if (first === 'mdat') errors.push(`成片 ${b.video} 不是 faststart（moov 在文件尾），用 ffmpeg -c copy -movflags +faststart 重新封装`);
    } catch (e) { warnings.push(`成片头部读取失败：${e.message}`); }
  }
  const lines = [`工程：${b.name}（${b.id}）`];
  for (const [id, p] of Object.entries(b.platforms || {})) {
    const spec = PLATFORMS[id]; if (!spec || p.skip) continue;
    lines.push(`  ${spec.name}：${Object.keys(spec.fields).map(k => `${k} ${len(p[k])}/${spec.fields[k][1]}`).join('，')}；封面 ${(p.covers || []).join('+') || '无'}`);
  }
  warnings.forEach(w => lines.push(`⚠️  ${w}`));
  errors.forEach(e => lines.push(`❌ ${e}`));
  lines.push(errors.length ? `校验未通过：${errors.length} 个问题` : '✅ 校验通过');
  return { ok: !errors.length, errors, warnings, text: lines.join('\n') };
}

// node src/validate.mjs <工程目录>
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const dir = process.argv[2];
  if (!dir) { console.error('用法：node src/validate.mjs <工程目录>'); process.exit(2); }
  const r = await validateProject(path.resolve(dir)); console.log(r.text); process.exit(r.ok ? 0 : 1);
}
