// 副账号用另一套 Chrome：另一个端口、另一个登录目录。主账号发布仍走 config 里原来的那套。
import os from 'node:os';
import path from 'node:path';

// 界面上显示的名字。默认「主账号 / 副账号」，可在 config.json 的 brands.<id>.label 里改。
export function brandLabel(cfg, brand) {
  const key = brand === 'sub' ? 'sub' : 'sin';
  const custom = cfg?.brands?.[key]?.label;
  if (typeof custom === 'string' && custom.trim()) return custom.trim().slice(0, 20);
  return key === 'sub' ? '副账号' : '主账号';
}

const absolute = (p) => path.resolve(String(p).replace(/^~(?=\/|$)/, os.homedir()));

export function brandBrowser(cfg, brand) {
  if (brand !== 'sub') {
    return {
      chromePort: cfg.chromePort || 9333,
      chromeProfile: absolute(cfg.chromeProfile || '~/publish-hub/chrome-profile'),
    };
  }
  const extra = cfg.brands?.sub;
  if (!extra?.chromePort || !extra?.chromeProfile) return null;
  const chromePort = extra.chromePort;
  const chromeProfile = absolute(extra.chromeProfile);
  const personalPort = cfg.chromePort || 9333;
  const personalProfile = absolute(cfg.chromeProfile || '~/publish-hub/chrome-profile');
  if (!Number.isInteger(chromePort) || chromePort < 1024 || chromePort > 65535) throw new Error('副账号浏览器端口无效');
  if (chromePort === personalPort || chromeProfile === personalProfile) throw new Error('副账号浏览器不能和主账号用同一个端口或登录目录');
  return { chromePort, chromeProfile };
}

// 没写品牌时，定时任务两套都采。页面上手动采集会带上具体品牌，只采那一套。
export function scheduledBrands(cfg, explicit) {
  if (explicit === 'sin' || explicit === 'sub') return [explicit];
  return brandBrowser(cfg, 'sub') ? ['sin', 'sub'] : ['sin'];
}

// 守护进程按网页当前选中的品牌跑定时采集/体检；网页没选过品牌（没有记录）才两套都跑。
export function daemonBrands(cfg, activeBrand) {
  return scheduledBrands(cfg, activeBrand === 'sin' || activeBrand === 'sub' ? activeBrand : undefined);
}

// 主账号沿用原来的 login:bilibili。副账号写成 login:sub:bilibili，避免两套互相覆盖。
export function loginMeta(brand, id, kind = '') {
  const scope = brand === 'sub' ? 'sub:' : '';
  return `login${kind}:${scope}${id}`;
}

// 副账号系统页只列这几家。没写就用 B站、抖音、小红书、视频号。
export function brandPlatformIds(cfg, brand) {
  if (brand !== 'sub') return null;
  const ids = cfg.brands?.sub?.platforms;
  const list = Array.isArray(ids) && ids.length ? ids : ['bilibili', 'douyin', 'xhs', 'channels'];
  return [...new Set(list.filter((id) => typeof id === 'string' && /^[a-z0-9_]+$/.test(id)))];
}

export function brandDisabled(cfg, brand) {
  if (brand === 'sub') return cfg.brands?.sub?.disabled || [];
  return cfg.disabled || [];
}

// 这次允许打开的平台。副账号先去掉停用的，再和「只开这几家」取交集。
export function selectablePlatforms(ids, cfg, brand) {
  const off = new Set(brandDisabled(cfg, brand));
  const allowed = brand === 'sub' ? new Set(brandPlatformIds(cfg, brand)) : null;
  return (ids || []).filter((id) => !off.has(id) && (!allowed || allowed.has(id)));
}

// 用域名认平台。认不出的地址（空白页、知识站）不算某个平台。
export const PLATFORM_HOSTS = {
  bilibili: ['bilibili.com'],
  douyin: ['douyin.com'],
  xhs: ['xiaohongshu.com'],
  channels: ['channels.weixin.qq.com'],
  youtube: ['youtube.com'],
  x: ['x.com'],
  instagram: ['instagram.com'],
  threads: ['threads.com', 'threads.net'],
  kuaishou: ['kuaishou.com'],
  zhihu: ['zhihu.com'],
  wechat: ['mp.weixin.qq.com'],
};
export function platformIdFromUrl(url) {
  let host = '';
  try { host = new URL(url).hostname; } catch { return ''; }
  for (const [id, roots] of Object.entries(PLATFORM_HOSTS)) {
    if (roots.some((root) => host === root || host.endsWith('.' + root))) return id;
  }
  return '';
}

// 这个端口和登录目录是不是副账号那一套。配错时不当成副账号，避免误关主账号页面。
export function matchesBrandBrowser(cfg, brand, port, profile) {
  let browser;
  try { browser = brandBrowser(cfg, brand); } catch { return false; }
  if (!browser) return false;
  return Number(port) === browser.chromePort && absolute(String(profile || '')) === browser.chromeProfile;
}

// 副账号 Chrome 里，停用的、或不在这一套里的平台页面不许打开。主账号 Chrome 不在这里拦。
// 返回空字符串表示可以开；否则是给日志的原因。
export function refuseDisabledCompanyPage(cfg, port, profile, url) {
  if (!matchesBrandBrowser(cfg, 'sub', port, profile)) return '';
  const id = platformIdFromUrl(url);
  if (!id) return '';
  if (!selectablePlatforms([id], cfg, 'sub').length) return `副账号已停用${id}，不打开`;
  return '';
}

// 停用只改当前这一套。副账号页上的停用不能把主账号一起停掉。
export function setBrandDisabled(cfg, brand, id, on) {
  if (brand === 'sub') {
    const extra = cfg.brands?.sub;
    if (!extra) throw new Error('副账号还没配置');
    if (!brandPlatformIds(cfg, brand).includes(id)) throw new Error('这个平台不在副账号这一套里');
    const cur = new Set(extra.disabled || []);
    on ? cur.delete(id) : cur.add(id);
    extra.disabled = [...cur].sort();
    return extra.disabled;
  }
  const cur = new Set(cfg.disabled || []);
  on ? cur.delete(id) : cur.add(id);
  cfg.disabled = [...cur].sort();
  return cfg.disabled;
}

// 副账号侧只保留默认的 B站 / 抖音 / 小红书，并改到副账号那个浏览器。主账号的 B站副号不带过去。
export function applyBrandBrowser(targets, cfg, brand) {
  if (brand !== 'sub') return targets;
  const browser = brandBrowser(cfg, 'sub');
  if (!browser) throw new Error('副账号还没配置专用 Chrome');
  const allowed = new Set(brandPlatformIds(cfg, brand));
  const off = new Set(brandDisabled(cfg, brand));
  return targets
    .filter((t) => (!t.accountId || t.accountId === 'default') && allowed.has(t.platform) && !off.has(t.platform))
    .map((t) => ({ ...t, chromePort: browser.chromePort, chromeProfile: browser.chromeProfile, uid: '' }));
}
