import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('company brand selection is remembered for the daemon and counts as recent UI activity', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maitian-company-brand-'));
  const configFile = path.join(dir, 'config.json'), dbFile = path.join(dir, 'test.db');
  process.env.MAITIAN_CONFIG = configFile;
  process.env.MAITIAN_DB = dbFile;
  const cfg = {
    rootPath: dir,
    web: { port: 0, key: 'test-company-key' },
    brands: { sub: { chromePort: 9334, chromeProfile: path.join(dir, 'sub'), platforms: ['bilibili', 'douyin', 'xhs', 'channels'], disabled: ['bilibili', 'douyin', 'xhs'] } },
  };
  await writeFile(configFile, JSON.stringify(cfg));
  const { db, getMeta, setMeta } = await import('../src/db.mjs');
  const { startWeb } = await import('../src/web.mjs');
  const srv = startWeb();
  t.after(async () => {
    srv.close();
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  const keyCookie = 'mt_key=test-company-key';

  const switched = await fetch(`${base}/api/brand`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: keyCookie },
    body: JSON.stringify({ brand: 'sub' }),
  });
  assert.equal(switched.status, 200);
  assert.match(switched.headers.get('set-cookie') || '', /mt_brand=sub/);
  assert.equal(getMeta('uiBrand'), 'sub');
  const activeAt = Number(getMeta('uiActiveAt'));
  assert.ok(Number.isFinite(activeAt) && Date.now() - activeAt < 5000);

  // 旧页面只带品牌 cookie 访问总览，也会把当前品牌记下来给守护进程用。
  setMeta('uiBrand', '');
  const overview = await fetch(`${base}/api/overview`, { headers: { cookie: `${keyCookie}; mt_brand=sub` } });
  assert.equal(overview.status, 200);
  assert.equal(getMeta('uiBrand'), 'sub');
});
