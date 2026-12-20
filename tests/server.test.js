const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createServer } = require('../server');

const CLIENT_A = 'client-aaaa-1111';
const CLIENT_B = 'client-bbbb-2222';

function request(base, pathname, options) {
  const config = Object.assign({ headers: {} }, options || {});
  config.headers = Object.assign({}, config.headers);
  return fetch(`${base}${pathname}`, config);
}

async function main() {
  const tempDir = path.join(__dirname, `_tmp_${crypto.randomUUID()}`);
  fs.mkdirSync(tempDir, { recursive: true });
  const dataFile = path.join(tempDir, 'store.json');

  const serverA = createServer({ dataFile });
  await new Promise((resolve) => serverA.listen(0, '127.0.0.1', resolve));
  const baseA = `http://127.0.0.1:${serverA.address().port}`;

  let response = await request(baseA, '/api/state', { headers: { 'X-Client-Id': CLIENT_A } });
  assert.strictEqual(response.status, 200);
  let state = await response.json();
  assert.deepStrictEqual(state.posts, []);

  response = await request(baseA, '/api/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A },
    body: JSON.stringify({
      type: 'LOST',
      itemName: '黑色蓝牙耳机',
      location: '图书馆三楼',
      eventTime: new Date(Date.now() - 3600 * 1000).toISOString(),
      contact: '13800000000',
      description: '带蓝色保护套',
    }),
  });
  assert.strictEqual(response.status, 201);
  const created = await response.json();
  assert.ok(created.post.id);
  assert.strictEqual(created.post.isMine, true);

  response = await request(baseA, '/api/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_B },
    body: JSON.stringify({
      type: 'FOUND',
      itemName: '蓝牙耳机',
      location: '图书馆3楼',
      eventTime: new Date().toISOString(),
      contact: 'QQ 123456',
    }),
  });
  assert.strictEqual(response.status, 201);
  const found = await response.json();
  assert.ok(found.matches.length >= 1);

  response = await request(baseA, '/api/state', { headers: { 'X-Client-Id': CLIENT_A } });
  state = await response.json();
  assert.strictEqual(state.posts.length, 2);
  assert.strictEqual(state.posts.find((post) => post.id === created.post.id).isMine, true);
  assert.strictEqual(state.posts.find((post) => post.id === found.post.id).isMine, false);
  assert.ok(state.matches.length >= 1);

  // 不是发布者，不能删除。
  response = await request(baseA, `/api/posts/${found.post.id}`, {
    method: 'DELETE',
    headers: { 'X-Client-Id': CLIENT_A },
  });
  assert.strictEqual(response.status, 403);

  const suggestion = state.matches[0];
  response = await request(baseA, `/api/matches/${suggestion.key}/confirm`, {
    method: 'POST',
    headers: { 'X-Client-Id': CLIENT_A },
  });
  assert.strictEqual(response.status, 200);
  state = (await response.json()).state;
  assert.strictEqual(state.matches.length, 0);
  assert.strictEqual(state.posts.find((post) => post.id === created.post.id).status, 'MATCHED');

  // 关闭后用同一个数据文件重启，状态应保留。
  await new Promise((resolve) => serverA.close(resolve));
  const serverB = createServer({ dataFile });
  await new Promise((resolve) => serverB.listen(0, '127.0.0.1', resolve));
  const baseB = `http://127.0.0.1:${serverB.address().port}`;
  response = await request(baseB, '/api/state', { headers: { 'X-Client-Id': CLIENT_A } });
  const reloaded = await response.json();
  assert.strictEqual(reloaded.posts.length, 2);
  assert.strictEqual(reloaded.posts.find((post) => post.id === created.post.id).status, 'MATCHED');
  assert.strictEqual(reloaded.posts.find((post) => post.id === found.post.id).matchedWith, created.post.id);

  await new Promise((resolve) => serverB.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });

  const demoDir = path.join(__dirname, `_tmp_${crypto.randomUUID()}`);
  fs.mkdirSync(demoDir, { recursive: true });
  const demoServer = createServer({ dataFile: path.join(demoDir, 'store.json') });
  await new Promise((resolve) => demoServer.listen(0, '127.0.0.1', resolve));
  const demoBase = `http://127.0.0.1:${demoServer.address().port}`;
  response = await request(demoBase, '/api/demo', {
    method: 'POST',
    headers: { 'X-Client-Id': CLIENT_A, 'X-Admin-Token': 'admin123' },
  });
  assert.strictEqual(response.status, 200);
  const demoState = (await response.json()).state;
  assert.ok(demoState.posts.length >= 7);
  assert.ok(demoState.matches.length >= 1);
  assert.strictEqual(demoState.posts[0].isMine, true);
  await new Promise((resolve) => demoServer.close(resolve));
  fs.rmSync(demoDir, { recursive: true, force: true });

  console.log('服务端测试通过：共享发布、匹配、权限、确认、重启持久化、演示数据');
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
