import test from 'node:test';
import assert from 'node:assert/strict';
import { pickOpenTab } from '../src/driver.mjs';

const list = 'https://channels.weixin.qq.com/platform/post/list';

test('an open backend page is reused instead of a second tab', () => {
  assert.deepEqual(pickOpenTab([{ id: 7, url: list }], list), { id: 7, navigate: false });
  assert.deepEqual(pickOpenTab([{ id: 7, url: list + '#top' }], list), { id: 7, navigate: false });
  assert.deepEqual(pickOpenTab([{ id: 3, url: 'https://channels.weixin.qq.com/platform/home' }], list), { id: 3, navigate: true });
});

test('a draft tab is not taken over when it is the only channels page', () => {
  const draft = 'https://channels.weixin.qq.com/platform/post/create';
  assert.equal(pickOpenTab([{ id: 9, url: draft }], list), null);
  assert.deepEqual(pickOpenTab([{ id: 9, url: draft }, { id: 4, url: 'https://channels.weixin.qq.com/platform' }], list), { id: 4, navigate: true });
});

test('another site does not count as the channels backend', () => {
  assert.equal(pickOpenTab([{ id: 1, url: 'https://creator.douyin.com/creator-micro/content/manage' }], list), null);
});
