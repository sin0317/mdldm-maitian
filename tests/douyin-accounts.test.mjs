import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { platformAccounts, getTargets, settingsView } from '../src/targets.mjs';
import { accountTargets } from '../src/account-targets.mjs';

const base = { chromePort: 9333, chromeProfile: '/tmp/mt-profile' };
const withDy = { ...base, douyinAccounts: [{ id: 'default', name: '大号' }, { id: 'small', name: '小号', uid: 'dy_small' }] };

test('抖音两个个人号同时存在，副号有自己的端口和登录目录', () => {
  const accounts = platformAccounts(withDy, 'douyin');
  assert.deepEqual(accounts.map(a => a.id), ['default', 'small']);
  const targets = getTargets(withDy).filter(t => t.platform === 'douyin');
  assert.deepEqual(targets.map(t => t.id), ['douyin', 'douyin@small']);
  assert.equal(targets[0].chromePort, 9333);
  assert.equal(targets[1].chromePort !== targets[0].chromePort, true);
  assert.equal(targets[1].chromeProfile.endsWith(path.join('mt-profile-accounts', 'small')), true);
  assert.equal(targets[1].name, '抖音 · 小号');
  assert.equal(accountTargets(withDy).filter(t => t.platform === 'douyin').length, 2);
});

test('没有配置抖音副号时还是原来一个默认号', () => {
  assert.deepEqual(getTargets(base).filter(t => t.platform === 'douyin').map(t => t.id), ['douyin']);
  assert.deepEqual(platformAccounts(base, 'douyin').map(a => a.id), ['default']);
  assert.equal(settingsView(base).douyinAccounts.length, 1);
});

test('抖音副号不能和主号共用端口、目录或抖音号', () => {
  assert.throws(() => getTargets({ ...base, douyinAccounts: [{ id: 'small', name: '小号', chromePort: 9333 }] }), /冲突|重复/);
  assert.throws(() => getTargets({ ...base, douyinAccounts: [{ id: 'small', name: '小号', chromeProfile: '/tmp/mt-profile' }] }), /共用|冲突|重复/);
  const dup = { ...base, douyinAccounts: [{ id: 'default', name: '大号', uid: 'dy1' }, { id: 'small', name: '小号', uid: 'dy1' }] };
  assert.throws(() => platformAccounts(dup, 'douyin'), /抖音号 无效或重复/);
});

test('系统页副号跟在抖音下面，登录状态不另标流量账号', async () => {
  const fs = await import('node:fs');
  const pages = fs.readFileSync(new URL('../src/web/pages.html', import.meta.url), 'utf8');
  const web = fs.readFileSync(new URL('../src/web.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(pages, /流量账号/);
  assert.match(pages, /account-doctor/);
  assert.match(web, /副号紧跟在这个平台后面/);
});

test('停用的抖音副号不采集', () => {
  const off = { ...base, douyinAccounts: [{ id: 'small', name: '小号', enabled: false }] };
  assert.deepEqual(getTargets(off).filter(t => t.platform === 'douyin').map(t => t.id), ['douyin']);
});

test('保存抖音账号：新增给 id、移除留标记、主号不能删', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-dy-accounts-'));
  process.env.MAITIAN_CONFIG = path.join(dir, 'config.json');
  fs.writeFileSync(process.env.MAITIAN_CONFIG, JSON.stringify({ web: { port: 0, key: 'k' }, rootPath: dir }));
  const mod = await import('../src/config-admin.mjs');
  const { saveDouyinAccounts } = mod;
  const added = saveDouyinAccounts({ action: 'replace', douyinAccounts: [
    { id: 'default', name: '大号', uid: '', enabled: true },
    { id: '', name: '小号', uid: 'dy_small', enabled: true },
  ] });
  assert.equal(added.douyinAccounts.length, 2);
  assert.equal(added.douyinAccounts[1].name, '小号');
  assert.match(added.douyinAccounts[1].id, /^a[0-9a-f]{6}$/);
  const smallId = added.douyinAccounts[1].id;
  const disk = JSON.parse(fs.readFileSync(process.env.MAITIAN_CONFIG, 'utf8'));
  const resolved = platformAccounts(disk, 'douyin').find(a => a.id === smallId);
  assert.notEqual(resolved.chromePort, disk.chromePort || 9333);
  assert.equal(resolved.chromeProfile.endsWith(path.join('chrome-profile-accounts', smallId)), true);
  const removed = saveDouyinAccounts({ action: 'replace', douyinAccounts: [{ id: 'default', name: '大号', uid: '', enabled: true }] });
  assert.equal(removed.douyinAccounts.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(process.env.MAITIAN_CONFIG, 'utf8')).douyinAccounts.find(a => a.id === smallId).removed, true);
  assert.throws(() => saveDouyinAccounts({ action: 'replace', douyinAccounts: [{ id: 'default', name: '大号', uid: '', enabled: true }, { id: 'x', name: 'x', uid: 'bad uid!', enabled: true }] }), /抖音号/);
  fs.rmSync(dir, { recursive: true, force: true });
});
