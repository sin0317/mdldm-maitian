import test from 'node:test';
import assert from 'node:assert/strict';
import { fillBlocks } from '../src/validate.mjs';

const channels = (extra) => ({ platforms: { channels: { shortTitle: '示例短标题', body: '这款产品怎么用，一条讲清楚。', ...extra } } });

test('干净的文案不挡', () => {
  assert.deepEqual(fillBlocks(channels()), []);
});

test('口播红线词在填写前停住', () => {
  const hits = fillBlocks(channels({ body: '快走、慢跑、瑜伽，也吃这个。' }));
  assert.equal(hits.length, 1);
  assert.match(hits[0], /视频号正文里有「瑜伽」/);
  assert.match(hits[0], /没有开始填写/);
});

test('茶要挡，检查这两个字不挡', () => {
  assert.equal(fillBlocks(channels({ body: '先检查叶子' })).length, 0);
  assert.match(fillBlocks(channels({ topics: ['茶叶礼盒'] }))[0], /话题里有「茶」/);
});

test('视频号短标题的中文逗号要挡，正文里的逗号不挡', () => {
  const comma = fillBlocks(channels({ shortTitle: '这个产品，适合谁' }));
  assert.equal(comma.length, 1);
  assert.match(comma[0], /短标题里有中文逗号/);
  assert.deepEqual(fillBlocks(channels()), []);
});

test('停用的平台不挡', () => {
  assert.deepEqual(fillBlocks({ platforms: { channels: { skip: true, shortTitle: '有，逗号', body: '功效' } } }), []);
});

test('默认红线词保持原来的五个词', () => {
  for (const word of ['瑜伽', '功效', '蓝帽子', '中老年', '茶']) {
    const hits = fillBlocks(channels({ body: `文案里出现${word}` }), {});
    assert.equal(hits.length, 1);
    assert.match(hits[0], new RegExp(`正文里有「${word}」`));
  }
});

test('红线词可以用数组覆盖，也可以写成正则', () => {
  const list = { validate: { redWords: ['禁用甲', '禁用乙'] } };
  assert.equal(fillBlocks(channels({ body: '这里写瑜伽' }), list).length, 0);
  assert.match(fillBlocks(channels({ body: '这里写禁用甲' }), list)[0], /禁用甲/);
  const pattern = { validate: { redWords: '甲词|乙词' } };
  assert.match(fillBlocks(channels({ body: '这里写乙词' }), pattern)[0], /乙词/);
  assert.equal(fillBlocks(channels({ body: '这里写瑜伽' }), pattern).length, 0);
});

test('红线词配成空数组或空字符串表示关闭', () => {
  assert.deepEqual(fillBlocks(channels({ body: '瑜伽 功效 蓝帽子 中老年 茶' }), { validate: { redWords: [] } }), []);
  assert.deepEqual(fillBlocks(channels({ body: '瑜伽 功效 蓝帽子 中老年 茶' }), { validate: { redWords: '' } }), []);
});
