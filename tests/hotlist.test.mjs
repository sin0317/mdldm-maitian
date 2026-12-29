import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hotNear, parseBilibiliHot, parseDouyinHot, parseXhsSearch } from '../src/hotlist.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('抖音热榜只收带外链的一条，不收只有热度的内层', () => {
  const rows = parseDouyinHot([
    { text: '羊年春晚主题主标识发布 1151.9万热度', href: 'https://www.douyin.com/hot/2812518/羊年春晚主题主标识发布' },
    { text: '1151.9万热度', href: '' },
    { text: '4 广东加入全国下雪群聊 1110.4万热度', href: 'https://www.douyin.com/hot/2811608/广东加入全国下雪群聊' },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].title, '广东加入全国下雪群聊');
  assert.equal(rows[0].title, '羊年春晚主题主标识发布');
  assert.equal(rows[0].heat, '1151.9万');
  assert.match(rows[0].href, /^https:\/\/www\.douyin\.com\/hot\/2812518\//);
});

test('B站排行榜收视频链接，并去掉字间距', () => {
  const rows = parseBilibiliHot([
    { text: '投稿', href: 'https://member.bilibili.com/platform/upload/video/frame' },
    { text: 'b 站 热 度 年 度 总 结 ★【年度套娃2026】', href: 'https://www.bilibili.com/video/BV1qPCFzQEBR' },
    { text: '《原神》角色预告-「安娜丝塔夏：破晓」', href: 'https://www.bilibili.com/video/BV1JGCQzMECs' },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'b 站热度年度总结 ★【年度套娃2026】');
  assert.equal(rows[0].heat, '第1');
  assert.equal(rows[1].href, 'https://www.bilibili.com/video/BV1JGCQzMECs');
});

test('小红书搜索拆出标题和赞数', () => {
  const rows = parseXhsSearch([
    { text: '教程｜如何做一份周报 示例账号 11-10 175', href: 'https://www.xiaohongshu.com/explore/abc123' },
    { text: '哪里能找到，太想玩了！ 新闻晨报 1小时前 33', href: '' },
  ]);
  assert.equal(rows[0].title, '教程｜如何做一份周报');
  assert.equal(rows[0].heat, '175');
  assert.equal(rows[1].heat, '33');
  assert.equal(rows[1].href, '');
});

test('沾边的是与配置关键词相关的条目', () => {
  assert.equal(hotNear('AI 工具实测'), true);
  assert.equal(hotNear('教程｜如何做一份周报'), true);
  assert.equal(hotNear('羊年春晚主题主标识发布'), false);
  assert.equal(hotNear('今天天气不错'), false);
  const pages = pagesSource();
  assert.match(pages, /O\.hotNear/);
  assert.match(pages, /沾边/);
  assert.match(pages, /其余 /);
});

function pagesSource() {
  return fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
}

test('抓热榜走主账号，不打开视频号', () => {
  const source = fs.readFileSync(path.join(root, 'src', 'hotlist.mjs'), 'utf8');
  const pages = fs.readFileSync(path.join(root, 'src', 'web', 'pages.html'), 'utf8');
  assert.match(source, /brandBrowser\(config, 'sin'\)/);
  assert.doesNotMatch(source, /channels\.weixin\.qq\.com/);
  assert.match(source, /www\.douyin\.com\/hot/);
  assert.match(pages, /抓热榜/);
  assert.match(pages, /视频号没有外链/);
  assert.match(pages, /不进待选/);
  assert.doesNotMatch(source, /INSERT INTO topics/);
  assert.doesNotMatch(source, /stashTopics/);
});
