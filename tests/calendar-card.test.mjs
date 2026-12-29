import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const css = fs.readFileSync(path.join(root, 'src', 'web', 'mt.css'), 'utf8');

function calendarHtml() {
  const html = fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/\ndocument\.addEventListener[\s\S]*$/, '')
    .replace('let O = null, I = null', 'var O = null, I = null');
  const sandbox = {
    document: { addEventListener() {}, hidden: false, querySelector() { return null; } },
    addEventListener() {},
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    fmt: (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US')),
    pad: (n) => String(n).padStart(2, '0'),
    PN: { bilibili: 'B站', douyin: '抖音' },
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  const published = new Date(2026, 11, 18, 19, 0, 0);
  const planned = new Date(2026, 11, 20, 18, 0, 0);
  const scheduled = new Date(2026, 11, 22, 20, 30, 0);
  sandbox.O = {
    episodes: [
      {
        id: 'slot-2026-12-18', name: '已发布这一期', nick: '已发布这一期', views: 1260, covers: [],
        publishAt: published.toISOString(), schedule: null, createdAt: published.toISOString(),
        tasks: [{ state: 'published', platform: 'bilibili', name: 'B站', publishedAt: published.toISOString() }],
      },
      {
        id: 'slot-2026-12-20', name: '计划中这一期', nick: '计划中这一期', views: 0, covers: [],
        publishAt: null, schedule: planned.toISOString(), createdAt: planned.toISOString(),
        tasks: [],
      },
      {
        id: 'slot-2026-12-22', name: '已定时这一期', nick: '已定时这一期', views: 0, covers: [],
        publishAt: null, schedule: scheduled.toISOString(), createdAt: scheduled.toISOString(),
        tasks: [{ state: 'scheduled', platform: 'douyin', name: '抖音' }],
      },
    ],
  };
  return vm.runInContext('vCalendar()', sandbox);
}

function card(html, id) {
  const found = html.match(new RegExp(`<a class="cal-e[^"]*" href="#/ep/${id}"[\\s\\S]*?</a>`));
  assert.ok(found, `日历里没有 ${id}`);
  return found[0];
}

// 11px 字号的粗算：汉字按整字宽，数字按 0.62。用来确认窄格是整段丢掉，不是把数字切一半。
function textWidth(s) {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) < 128 ? 11 * 0.62 : 11;
  return w;
}
function metaPieces(cardHtml) {
  const span = cardHtml.match(/<span class="cal-meta">([\s\S]*?)<\/span>/);
  assert.ok(span, cardHtml);
  const pieces = [{ kind: 'dot', w: 12 }];
  const ems = [...span[1].matchAll(/<em class="(cal-[a-z]+)">([^<]*)<\/em>/g)];
  ems.forEach((m, i) => {
    const sep = i === 0 ? 0 : 8 + textWidth('·');
    pieces.push({ kind: m[1], text: m[2], w: sep + textWidth(m[2]) });
  });
  return pieces;
}
function textColumn(dayContentWidth) {
  const image = dayContentWidth > 120;
  return dayContentWidth - 10 - (image ? 37 : 0);
}
function keptPieces(pieces, budget) {
  const kept = [];
  let used = 0;
  for (const piece of pieces) {
    if (used + piece.w > budget + 0.01) break;
    used += piece.w;
    kept.push(piece);
  }
  return { kept, used };
}

test('calendar cards keep published views and scheduled or planned status as separate pieces', () => {
  const html = calendarHtml();
  const published = card(html, 'slot-2026-12-18');
  assert.match(published, /class="cal-e ok"/);
  assert.match(published, /<b>已发布这一期<\/b>/);
  assert.match(published, /<em class="cal-time">19:00<\/em>/);
  assert.match(published, /<em class="cal-st">已发布<\/em>/);
  assert.match(published, /<em class="cal-views">1,260<\/em>/);
  assert.equal(published.includes('<b>已发布这一期 · 1,260'), false);

  const planned = card(html, 'slot-2026-12-20');
  assert.match(planned, /class="cal-e plan"/);
  assert.match(planned, /<em class="cal-st">计划中<\/em>/);
  assert.equal(planned.includes('cal-views'), false);

  const scheduled = card(html, 'slot-2026-12-22');
  assert.match(scheduled, /class="cal-e sch"/);
  assert.match(scheduled, /<em class="cal-time">20:30<\/em>/);
  assert.match(scheduled, /<em class="cal-st">已定时<\/em>/);
  assert.equal(scheduled.includes('cal-views'), false);
});

test('narrow day cells drop whole secondary pieces and wide cells still show views', () => {
  const pieces = metaPieces(card(calendarHtml(), 'slot-2026-12-18'));
  assert.ok(pieces.some((p) => p.kind === 'cal-views'));
  for (const dayWidth of [64, 90, 120, 150, 220]) {
    const budget = textColumn(dayWidth);
    assert.ok(budget > 0, `格子内容宽 ${dayWidth} 时标题列没了`);
    const { kept, used } = keptPieces(pieces, budget);
    assert.ok(used <= budget + 0.01);
    assert.equal(kept.some((p) => p.kind === 'cal-views' && p.w > budget), false);
    if (dayWidth <= 120) assert.equal(kept.some((p) => p.kind === 'cal-views'), false, `窄格 ${dayWidth}px 仍留下播放量`);
  }
  const wide = keptPieces(pieces, textColumn(220));
  assert.ok(wide.kept.some((p) => p.kind === 'cal-views'), '宽格应保留播放量');
  const tight = keptPieces(pieces, textColumn(90));
  assert.deepEqual(tight.kept.map((p) => p.kind), ['dot', 'cal-time']);
});

test('calendar css contains the cell instead of scrolling or clipping a number in half', () => {
  const block = css.slice(css.indexOf('/* 日历'), css.indexOf('/* 小鹅通销售'));
  assert.match(block, /\.cal-d\{[^}]*min-width:0/);
  assert.match(block, /\.cal-e\{[^}]*min-width:0[^}]*overflow:hidden/);
  assert.match(block, /\.cal-e span\{[^}]*flex-wrap:wrap[^}]*height:15px[^}]*overflow:hidden/);
  assert.match(block, /\.cal-e b\{[^}]*text-overflow:ellipsis/);
  assert.match(block, /\.cal-n\{[^}]*overflow:hidden/);
  assert.match(block, /\.cal-h div\{[^}]*overflow:hidden[^}]*text-overflow:ellipsis/);
  assert.match(block, /grid-template-columns:repeat\(7,minmax\(0,1fr\)\)/);
  assert.match(block, /@container day \(max-width:120px\)\{\.cal-e img\{display:none\}/);
  assert.match(block, /@container day \(max-width:84px\)\{\.cal-n span\{display:none\}/);
  assert.doesNotMatch(block, /\.cal-e span\{[^}]*white-space:nowrap/);
  assert.doesNotMatch(block, /\.cal-views\{display:none\}/);
});
