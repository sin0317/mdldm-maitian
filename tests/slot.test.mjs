import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(import.meta.dirname, '..');

test('a date-only slot is registered without a video or platform copy', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maitian-slot-'));
  const configFile = path.join(dir, 'config.json');
  const dbFile = path.join(dir, 'hub.db');
  fs.writeFileSync(configFile, JSON.stringify({ web: { port: 0, key: 'fixture' }, rootPath: dir, site: { enabled: false }, disabled: [] }));
  const run = (args) => spawnSync(process.execPath, [path.join(root, 'src', 'hub.mjs'), ...args], {
    cwd: root, env: { ...process.env, MAITIAN_CONFIG: configFile, MAITIAN_DB: dbFile }, encoding: 'utf8',
  });
  let err;
  try {
    const first = run(['slot', '2026-12-20', '2027-01-15@20:30', '每月两条，选题未定']);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /已占上 2026-12-20 18:00　每月两条，选题未定/);
    assert.match(first.stdout, /已占上 2027-01-15 20:30　每月两条，选题未定/);
    const pj = JSON.parse(fs.readFileSync(path.join(dir, '计划', '2026-12-20', 'publish.json'), 'utf8'));
    assert.equal(pj.video, null);
    assert.deepEqual(pj.platforms, {});
    assert.equal(pj.slot, true);
    const db = new DatabaseSync(dbFile, { readOnly: true });
    const ep = db.prepare('SELECT name, episode, schedule FROM episodes WHERE id=?').get('slot-2026-12-20');
    assert.equal(ep.name, '每月两条，选题未定');
    assert.equal(ep.episode, null);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks WHERE episode_id=?').get('slot-2026-12-20').c, 0);
    db.close();
    const again = run(['slot', '2026-12-20', '改成双抗']);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /已更新 2026-12-20 18:00　改成双抗/);
    const company = run(['slot', '2026-12-20', '--brand', 'sub', '副账号选题']);
    assert.equal(company.status, 0, company.stderr);
    assert.match(company.stdout, /已更新 2026-12-20 18:00　副账号选题/);
    const db2 = new DatabaseSync(dbFile, { readOnly: true });
    const row = db2.prepare('SELECT brand, name FROM episodes WHERE id=?').get('slot-2026-12-20');
    assert.equal(row.brand, 'sub');
    assert.equal(row.name, '副账号选题');
    assert.equal(db2.prepare('SELECT COUNT(*) c FROM episodes').get().c, 2);
    db2.close();
    const bad = run(['slot', '2026-02-31']);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /日期或时间无效/);
  } catch (e) { err = e; }
  finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 上 sqlite 句柄会晚一点放开，不让清目录失败盖住断言 */ }
  }
  if (err) throw err;
});

test('calendar shows this month and next month, and a taskless episode stays planned', () => {
  const html = fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
  assert.match(html, /本月和下个月/);
  assert.match(html, /if \(!live\.length\) return todoN \? \['todo', '等你点发布'\] : \['plan', '计划中'\]/);
  assert.match(html, /整期都还在等点的，卡片已经在自己的日期上/);
  assert.doesNotMatch(html, /length: 28/);
});
