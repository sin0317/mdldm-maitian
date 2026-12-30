import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { applyBrandBrowser, brandBrowser, brandDisabled, brandPlatformIds, daemonBrands, loginMeta, matchesBrandBrowser, refuseDisabledCompanyPage, scheduledBrands, selectablePlatforms, setBrandDisabled } from '../src/brand-browser.mjs';
import { closePlatformTabs, pageHitsPlatform } from '../src/driver.mjs';

const personal = path.resolve('/tmp/maitian-personal');
const company = path.resolve('/tmp/maitian-company');
const cfg = {
  chromePort: 9333,
  chromeProfile: personal,
  brands: { sub: { chromePort: 9334, chromeProfile: company, platforms: ['bilibili', 'douyin', 'xhs'] } },
};

test('company chrome is a second port and profile, and the schedule collects both', () => {
  assert.equal(brandBrowser(cfg, 'sin').chromePort, 9333);
  assert.equal(brandBrowser(cfg, 'sin').chromeProfile, personal);
  assert.equal(brandBrowser(cfg, 'sub').chromePort, 9334);
  assert.equal(brandBrowser(cfg, 'sub').chromeProfile, company);
  assert.deepEqual(scheduledBrands(cfg), ['sin', 'sub']);
  assert.deepEqual(scheduledBrands(cfg, 'sin'), ['sin']);
  assert.deepEqual(scheduledBrands({ chromePort: 9333, chromeProfile: personal }), ['sin']);
  assert.equal(brandBrowser({ chromePort: 9333, chromeProfile: personal }, 'sub'), null);
});

test('company collection cannot reuse the personal browser or its extra Bilibili account', () => {
  assert.throws(() => brandBrowser({ ...cfg, brands: { sub: { chromePort: 9333, chromeProfile: company } } }, 'sub'), /同一个/);
  const targets = [
    { id: 'bilibili', platform: 'bilibili', accountId: 'default', chromePort: 9333, chromeProfile: personal, uid: '42' },
    { id: 'bilibili@second', platform: 'bilibili', accountId: 'second', chromePort: 22000, chromeProfile: personal + '-accounts/second', uid: '99' },
    { id: 'douyin', platform: 'douyin', chromePort: 9333, chromeProfile: personal },
  ];
  const moved = applyBrandBrowser(targets, cfg, 'sub');
  assert.deepEqual(moved.map((t) => t.id), ['bilibili', 'douyin']);
  assert.ok(moved.every((t) => t.chromePort === 9334 && t.chromeProfile === company && t.uid === ''));
  assert.equal(applyBrandBrowser(targets, cfg, 'sin'), targets);
  const companyOff = {
    ...cfg,
    brands: { sub: { ...cfg.brands.sub, platforms: ['bilibili', 'douyin', 'xhs', 'channels'], disabled: ['bilibili', 'douyin', 'xhs'] } },
  };
  const kept = applyBrandBrowser([...targets, { id: 'channels', platform: 'channels', chromePort: 9333, chromeProfile: personal }], companyOff, 'sub');
  assert.deepEqual(kept.map((t) => t.id), ['channels']);
});

test('company login status and disabled platforms stay off the personal set', () => {
  assert.equal(loginMeta('sin', 'bilibili'), 'login:bilibili');
  assert.equal(loginMeta('sin', 'bilibili', 'Reason'), 'loginReason:bilibili');
  assert.equal(loginMeta('sub', 'douyin', 'Day'), 'loginDay:sub:douyin');
  assert.deepEqual(brandPlatformIds(cfg, 'sub'), ['bilibili', 'douyin', 'xhs']);
  assert.deepEqual(brandPlatformIds({ brands: { sub: { chromePort: 9334, chromeProfile: company } } }, 'sub'), ['bilibili', 'douyin', 'xhs', 'channels']);
  assert.equal(brandPlatformIds(cfg, 'sin'), null);
  const copy = structuredClone(cfg);
  copy.disabled = ['x'];
  assert.deepEqual(setBrandDisabled(copy, 'sub', 'xhs', false), ['xhs']);
  assert.deepEqual(copy.disabled, ['x']);
  assert.deepEqual(brandDisabled(copy, 'sin'), ['x']);
  assert.throws(() => setBrandDisabled(copy, 'sub', 'youtube', false), /不在副账号/);
});

test('副账号登录和采集只留下没停用的平台', () => {
  const companyOff = {
    ...cfg,
    brands: { sub: { ...cfg.brands.sub, platforms: ['bilibili', 'douyin', 'xhs', 'channels'], disabled: ['bilibili', 'douyin', 'xhs'] } },
  };
  assert.deepEqual(selectablePlatforms(['bilibili', 'douyin', 'xhs', 'channels'], companyOff, 'sub'), ['channels']);
  assert.deepEqual(selectablePlatforms(['channels'], companyOff, 'sub'), ['channels']);
  assert.equal(pageHitsPlatform('https://creator.douyin.com/creator-micro/content/upload', ['douyin', 'xhs']), true);
  assert.equal(pageHitsPlatform('https://channels.weixin.qq.com/platform/post/create', ['bilibili', 'douyin', 'xhs']), false);
  assert.equal(pageHitsPlatform('https://channels.weixin.qq.com/platform/post/list', ['wechat']), false);
  assert.equal(matchesBrandBrowser(companyOff, 'sub', 9334, company), true);
  assert.equal(matchesBrandBrowser(companyOff, 'sub', 9333, personal), false);
  assert.match(refuseDisabledCompanyPage(companyOff, 9334, company, 'https://creator.xiaohongshu.com/new/note-manager'), /已停用xhs/);
  assert.match(refuseDisabledCompanyPage(companyOff, 9334, company, 'https://creator.douyin.com/creator-micro/content/upload'), /已停用douyin/);
  assert.equal(refuseDisabledCompanyPage(companyOff, 9334, company, 'https://channels.weixin.qq.com/platform/post/list'), '');
  assert.equal(refuseDisabledCompanyPage(companyOff, 9333, personal, 'https://creator.xiaohongshu.com/statistics/fans-data'), '');
});

test('公司模式只启用视频号时，守护进程按当前品牌只选视频号，不会带上主账号的停用平台', () => {
  const companyOff = {
    ...cfg,
    brands: { sub: { ...cfg.brands.sub, platforms: ['bilibili', 'douyin', 'xhs', 'channels'], disabled: ['bilibili', 'douyin', 'xhs'] } },
  };
  assert.deepEqual(daemonBrands(companyOff, 'sub'), ['sub']);
  assert.deepEqual(daemonBrands(companyOff, 'sin'), ['sin']);
  assert.deepEqual(daemonBrands(companyOff, ''), ['sin', 'sub']);
  assert.deepEqual(daemonBrands(companyOff, 'unknown'), ['sin', 'sub']);
  const targets = [
    { id: 'bilibili', platform: 'bilibili', accountId: 'default', chromePort: 9333, chromeProfile: personal },
    { id: 'douyin', platform: 'douyin', accountId: 'default', chromePort: 9333, chromeProfile: personal },
    { id: 'xhs', platform: 'xhs', chromePort: 9333, chromeProfile: personal },
    { id: 'channels', platform: 'channels', chromePort: 9333, chromeProfile: personal },
  ];
  const brand = daemonBrands(companyOff, 'sub')[0];
  assert.deepEqual(selectablePlatforms(brandPlatformIds(companyOff, brand), companyOff, brand), ['channels']);
  assert.deepEqual(applyBrandBrowser(targets, companyOff, brand).map((t) => t.id), ['channels']);
});

test('closePlatformTabs 能按平台域名关旧标签，不会因平台表缺失抛错', async () => {
  assert.equal(await closePlatformTabs([]), 0);
  assert.equal(await closePlatformTabs(['not-a-platform']), 0);
});
