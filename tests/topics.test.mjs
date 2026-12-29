import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(import.meta.dirname, '..');

test('选题页挂在导航上，占日期时不盖掉已有标题', async () => {
  const pages = fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
  const nav = fs.readFileSync(path.join(root, 'src', 'web', 'mt.js'), 'utf8');
  assert.match(pages, /function vTopics/);
  assert.match(pages, /最近发出去的/);
  assert.match(pages, /O\.episodes/);
  assert.match(nav, /\/p#\/topics', '选题'/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maitian-topics-'));
  process.env.MAITIAN_DB = path.join(dir, 'hub.db');
  process.env.MAITIAN_CONFIG = path.join(dir, 'config.json');
  fs.writeFileSync(process.env.MAITIAN_CONFIG, JSON.stringify({ web: { port: 0, key: 'fixture' }, rootPath: dir, site: { enabled: false }, disabled: [] }));
  const { topicView, scheduleTopic } = await import('../src/topics.mjs');
  const { db } = await import('../src/db.mjs');
  let err;
  try {
    db.prepare(`INSERT INTO episodes (id, episode, name, dir, schedule, created_at, brand) VALUES (?,?,?,?,?,?,?)`)
      .run('slot-2027-06-16', null, '这个产品适合哪类人', dir, '2027-06-16T18:00:00+08:00', new Date().toISOString(), 'sub');
    const view = topicView('sub');
    assert.ok(view.open.some(item => item.title === '怎么用才不容易踩坑'));
    assert.equal(topicView('sin').open.length, 0);
    const blue = view.open.find(item => item.id === 'seed-demo-how');
    assert.throws(() => scheduleTopic('sub', { id: blue.id, day: '2027-06-16' }), /已经是/);
    assert.equal(db.prepare('SELECT status FROM topics WHERE id=?').get('seed-demo-how').status, 'pool');
    assert.equal(db.prepare('SELECT name FROM episodes WHERE id=?').get('slot-2027-06-16').name, '这个产品适合哪类人');
  } catch (error) { err = error; }
  finally { try { db.close(); } catch { /* 测试库关掉即可 */ } }
  if (err) throw err;
});
