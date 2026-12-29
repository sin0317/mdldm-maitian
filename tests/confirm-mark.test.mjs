import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { manualConfirmState, resolveManualMark } from '../src/confirm-mark.mjs';

const now = Date.parse('2026-12-28T12:00:00+08:00');
const future = '2026-12-29T17:00:00+08:00';
const past = '2026-12-28T10:00:00+08:00';

test('未来的定时发表确认后是已定时，到点或立即发布才是已发布', () => {
  assert.equal(manualConfirmState({ schedule: future }, now), 'scheduled');
  assert.equal(manualConfirmState({ schedule: '2026-12-29T18:00:00+08:00', publishedAt: future }, now), 'scheduled');
  assert.equal(manualConfirmState({ schedule: future, publishedAt: past }, now), 'published');
  assert.equal(manualConfirmState({ schedule: past }, now), 'published');
  assert.equal(manualConfirmState({}, now), 'published');
  assert.equal(manualConfirmState({ schedule: future }, Date.parse(future)), 'published');
});

test('人工标记不能把还没到点的定时标成已发布', () => {
  const times = { schedule: '2026-12-29T18:00:00+08:00', publishedAt: future };
  assert.equal(resolveManualMark('published', times, now), 'scheduled');
  assert.equal(resolveManualMark('scheduled', times, now), 'scheduled');
  assert.equal(resolveManualMark('published', { schedule: past }, now), 'published');
  assert.equal(resolveManualMark('awaiting_user', times, now), 'awaiting_user');
});

test('期详情里，定时还在未来时按钮是「我已定时」', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/\ndocument\.addEventListener[\s\S]*$/, '')
    .replace('let O = null, I = null', 'var O = null, I = null');
  const sandbox = {
    document: { addEventListener() {}, hidden: false, querySelector() { return null; } },
    addEventListener() {},
    esc: (s) => String(s ?? ''),
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  sandbox.O = { actions: [] };
  const timed = sandbox.todoMarkButton(
    { id: 'slot-2026-12-29', schedule: '2026-12-29T18:00:00+08:00' },
    { platform: 'channels', name: '视频号', publishedAt: future, detail: '' },
    now,
  );
  assert.match(timed, /我已定时/);
  assert.match(timed, /"state":"scheduled"/);
  assert.doesNotMatch(timed, /我已发布/);
  const live = sandbox.todoMarkButton(
    { id: 'slot-live', schedule: null },
    { platform: 'channels', name: '视频号', publishedAt: '', detail: '' },
    now,
  );
  assert.match(live, /我已发布/);
  assert.match(live, /"state":"published"/);
});
