const assert = require('assert');

require('../js/structures.js');
require('../js/matching.js');
require('../js/format.js');
require('../js/store.js');

const { LostFoundStore } = globalThis.LFStore;
const store = new LostFoundStore();

const result = store.addPost({
  type: 'LOST',
  itemName: '黑色蓝牙耳机',
  location: '图书馆三楼',
  eventTime: new Date(Date.now() - 3600 * 1000).toISOString(),
  contact: '13800000000',
  description: '带蓝色保护套',
  ownerId: 'client-owner-1111',
});

assert.ok(result.post.id);
assert.strictEqual(result.post.ownerId, 'client-owner-1111');
assert.strictEqual(store.listPosts({ sortBy: 'postedAt' }).length, 1);
assert.strictEqual(store.listPosts()[0].itemName, '黑色蓝牙耳机');

const found = store.addPost({
  type: 'FOUND',
  itemName: '蓝牙耳机',
  location: '图书馆3楼',
  eventTime: new Date().toISOString(),
  contact: 'QQ 123456',
});

assert.strictEqual(store.listPosts().length, 2);
assert.ok(found.matches.length >= 1, '发布招领后应能匹配到前面的失物');

let error = null;
try {
  store.addPost({
    type: 'LOST',
    itemName: '',
    location: '图书馆',
    eventTime: new Date().toISOString(),
    contact: '微信 test',
  });
} catch (caught) {
  error = caught;
}
assert.ok(error && error.message, '缺少物品名称时应报错');

const snapshot = store.serialize();
const restored = new LostFoundStore();
assert.strictEqual(restored.restore(snapshot), true);
assert.strictEqual(restored.listPosts().length, 2);
const restoredNames = restored.listPosts().map((post) => post.itemName);
assert.ok(restoredNames.includes('黑色蓝牙耳机'));
assert.ok(restoredNames.includes('蓝牙耳机'));
assert.strictEqual(restored.nextId, store.nextId);
assert.strictEqual(restored.getMyPosts().length, 2);

// 删除已配对帖子时，对方应恢复为待处理
const pairStore = new LostFoundStore();
const pairLost = pairStore.addPost({
  type: 'LOST', itemName: '水杯', location: '食堂',
  eventTime: new Date().toISOString(), contact: 'a',
});
const pairFound = pairStore.addPost({
  type: 'FOUND', itemName: '水杯', location: '食堂',
  eventTime: new Date().toISOString(), contact: 'b',
});
assert.ok(pairStore.confirmMatch(pairLost.post.id, pairFound.post.id));
assert.ok(pairStore.deletePost(pairLost.post.id));
assert.strictEqual(pairStore.getPost(pairFound.post.id).status, 'ACTIVE');
assert.strictEqual(pairStore.getPost(pairFound.post.id).matchedWith, null);
assert.strictEqual(pairStore.trash.length, 1);
assert.ok(pairStore.restoreTrash(pairLost.post.id));
assert.strictEqual(pairStore.getPost(pairLost.post.id).status, 'ACTIVE');

// 取消配对
const cancelStore = new LostFoundStore();
const cancelLost = cancelStore.addPost({
  type: 'LOST', itemName: '钥匙', location: '图书馆',
  eventTime: new Date().toISOString(), contact: 'a',
});
const cancelFound = cancelStore.addPost({
  type: 'FOUND', itemName: '钥匙', location: '图书馆',
  eventTime: new Date().toISOString(), contact: 'b',
});
assert.ok(cancelStore.confirmMatch(cancelLost.post.id, cancelFound.post.id));
assert.ok(cancelStore.cancelMatch(cancelLost.post.id));
assert.strictEqual(cancelStore.getPost(cancelLost.post.id).status, 'ACTIVE');
assert.strictEqual(cancelStore.getPost(cancelFound.post.id).status, 'ACTIVE');

// 匹配后的帖子也会过期归档，归档后可恢复
const future = new Date(Date.now() + 40 * 24 * 3600 * 1000);
assert.strictEqual(cancelStore.archiveExpired(30, future).length, 2);
assert.strictEqual(cancelStore.archived.size, 2);
assert.ok(cancelStore.restoreArchived(cancelLost.post.id));
assert.strictEqual(cancelStore.getPost(cancelLost.post.id).status, 'ACTIVE');

console.log('发布页逻辑测试通过：新增、列表、自动匹配、必填校验、本地快照恢复、配对删除、回收站、取消配对、自动归档');
