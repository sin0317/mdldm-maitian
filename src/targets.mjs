import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

export const PLATFORM_NAMES = { bilibili: 'B站', douyin: '抖音', xhs: '小红书', channels: '视频号', youtube: 'YouTube', x: 'X', instagram: 'Instagram', threads: 'Threads', zsz: '知识站' };
export const basePlatform = id => String(id).split('@')[0];
const homePath = p => path.resolve(p.replace(/^~(?=\/|$)/, os.homedir()));
// Keep the existing platform switch authoritative. Targets are for account-level
// consumers, not a new source of truth for the publishing pipeline.
export function configuredPlatforms(cfg) {
  const disabled = cfg.disabled ?? [];
  if (!Array.isArray(disabled)) throw new Error('停用平台列表无效');
  return Object.keys(PLATFORM_NAMES).filter(id => !disabled.includes(id));
}
export function enabledPlatforms(cfg) {
  return configuredPlatforms(cfg).filter(id => id !== 'zsz' || (cfg.site?.base && cfg.site.enabled !== false));
}
// B 站和抖音都支持同一套个人账号列表（default 用主 Chrome，副号用独立 Chrome）。
const EXTRA = {
  bilibili: { label: 'B站', key: 'bilibiliAccounts', uid: /^[1-9]\d{0,19}$/, uidText: 'UID' },
  douyin: { label: '抖音', key: 'douyinAccounts', uid: /^[A-Za-z0-9_.-]{1,32}$/, uidText: '抖音号' },
};
export function platformAccounts(cfg, platform) {
  const spec = EXTRA[platform];
  if (!spec) return [];
  const list = cfg[spec.key] ?? [];
  if (!Array.isArray(list)) throw new Error(`${spec.label}账号列表无效`);
  const accounts = list.some(a => a?.id === 'default') ? list : [{ id: 'default', name: '默认账号' }, ...list];
  const ids = new Set(), uids = new Set(), ports = new Set(), profiles = new Set();
  const defaultProfile = homePath(cfg.chromeProfile || '~/publish-hub/chrome-profile');
  return accounts.toSorted((a, b) => a?.id === 'default' ? -1 : b?.id === 'default' ? 1 : 0).map(a => {
    if (!a || typeof a.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(a.id) || ids.has(a.id)) throw new Error(`${spec.label}账号标识无效或重复`);
    ids.add(a.id);
    if (typeof a.name !== 'string' || !a.name.trim() || a.name.trim().length > 40) throw new Error(`${spec.label}账号名称应为 1–40 个字符`);
    if ((a.enabled !== undefined && typeof a.enabled !== 'boolean') || (a.removed !== undefined && typeof a.removed !== 'boolean')) throw new Error(`${spec.label}账号启用状态无效`);
    const uid = a.uid ?? '';
    if (typeof uid !== 'string' || (uid && !spec.uid.test(uid)) || (uid && uids.has(uid))) throw new Error(`${spec.label}账号 ${spec.uidText} 无效或重复`);
    if (uid) uids.add(uid);
    const chromePort = a.id === 'default' ? (cfg.chromePort || 9333) : (a.chromePort ?? (20000 + createHash('sha256').update(`${platform}:${a.id}`).digest().readUInt16BE() % 30000));
    const chromeProfile = a.id === 'default' ? defaultProfile : homePath(a.chromeProfile || `${defaultProfile}-accounts/${a.id}`);
    if (!Number.isInteger(chromePort) || chromePort < 1024 || chromePort > 65535 || ports.has(chromePort)) throw new Error(`${spec.label}账号调试端口无效或重复`);
    if (profiles.has(chromeProfile)) throw new Error(`${spec.label}账号不能共用登录目录`);
    ports.add(chromePort); profiles.add(chromeProfile);
    return { ...a, name: a.name.trim(), uid, enabled: a.enabled !== false && !a.removed, chromePort, chromeProfile };
  });
}
export function accountsOf(cfg) {
  return platformAccounts(cfg, 'bilibili');
}
export function getTargets(cfg) {
  const ids = enabledPlatforms(cfg), defaultProfile = homePath(cfg.chromeProfile || '~/publish-hub/chrome-profile'), defaultPort = cfg.chromePort || 9333;
  const extraPorts = new Set(), extraProfiles = new Set(), targets = [];
  for (const platform of ids) {
    if (EXTRA[platform]) {
      for (const a of platformAccounts(cfg, platform).filter(x => x.enabled)) {
        if (a.id !== 'default') {
          if (a.chromePort === defaultPort || a.chromeProfile === defaultProfile) throw new Error(`${EXTRA[platform].label}账号调试端口或登录目录与主浏览器冲突`);
          if (extraPorts.has(a.chromePort) || extraProfiles.has(a.chromeProfile)) throw new Error(`${EXTRA[platform].label}账号调试端口或登录目录与别的账号冲突`);
          extraPorts.add(a.chromePort); extraProfiles.add(a.chromeProfile);
        }
        targets.push({
          id: a.id === 'default' ? platform : `${platform}@${a.id}`, platform, accountId: a.id,
          name: a.name === '默认账号' ? EXTRA[platform].label : `${EXTRA[platform].label} · ${a.name}`, uid: a.uid, chromePort: a.chromePort, chromeProfile: a.chromeProfile,
        });
      }
      continue;
    }
    targets.push({ id: platform, platform, name: platform === 'zsz' ? (cfg.site?.name || PLATFORM_NAMES[platform]) : PLATFORM_NAMES[platform], chromePort: defaultPort, chromeProfile: defaultProfile });
  }
  return targets;
}
export function getTarget(cfg, id) {
  const target = getTargets(cfg).find(t => t.id === id);
  if (!target) throw new Error(`平台或账号未启用：${id}`);
  return target;
}
export function matchesTarget(id, selection) { return selection.includes(id) || selection.includes(basePlatform(id)); }
export function settingsView(cfg) {
  const enabled = enabledPlatforms(cfg);
  return { platforms: Object.entries(PLATFORM_NAMES).map(([id, name]) => ({ id, name: id === 'zsz' ? (cfg.site?.name || name) : name, available: id !== 'zsz' || !!cfg.site?.base, enabled: enabled.includes(id) })), enabledPlatforms: enabled,
    bilibiliAccounts: platformAccounts(cfg, 'bilibili').filter(a => !a.removed).map(({ id, name, uid, enabled }) => ({ id, name, uid, enabled })),
    douyinAccounts: platformAccounts(cfg, 'douyin').filter(a => !a.removed).map(({ id, name, uid, enabled }) => ({ id, name, uid, enabled })),
    driver: process.env.HUB_DRIVER || cfg.driver || 'direct' };
}
