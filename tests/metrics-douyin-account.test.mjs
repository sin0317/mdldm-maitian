// 抖音发在小号的，每期采集要去小号自己的 Chrome 里找。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maitian-metrics-douyin-'));
process.env.MAITIAN_CONFIG = path.join(dir, 'config.json');
fs.writeFileSync(process.env.MAITIAN_CONFIG, '{}');
const { douyinMetricTarget } = await import('../src/metrics.mjs');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const cfg = {
  chromePort: 9333,
  chromeProfile: path.join(dir, 'chrome-profile'),
  douyinAccounts: [
    { id: 'default', name: '大号', enabled: true },
    { id: 'a1b3b5e', name: '邪恶治愈兔', enabled: true },
    { id: 'off1', name: '停用号', enabled: false },
  ],
};

test('任务里写了小号名字，就去小号自己的 Chrome 找', () => {
  const t = douyinMetricTarget({ platform: 'douyin', detail: '人已点发布。账号：邪恶治愈兔' }, cfg);
  assert.ok(t);
  assert.equal(t.id, 'douyin@a1b3b5e');
  assert.equal(t.accountId, 'a1b3b5e');
  assert.notEqual(t.chromePort, cfg.chromePort);
  assert.match(t.chromeProfile, /a1b3b5e/);
});

test('没写账号、别的平台、停用号、不存在的名字都回主号', () => {
  assert.equal(douyinMetricTarget({ platform: 'douyin', detail: '人已点发布' }, cfg), null);
  assert.equal(douyinMetricTarget({ platform: 'bilibili', detail: '账号：邪恶治愈兔' }, cfg), null);
  assert.equal(douyinMetricTarget({ platform: 'douyin', detail: '账号：停用号' }, cfg), null);
  assert.equal(douyinMetricTarget({ platform: 'douyin', detail: '账号：没有这个人' }, cfg), null);
});
