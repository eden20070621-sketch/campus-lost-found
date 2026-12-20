const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createServer } = require('../server');

const CLIENT_A = 'feature-client-aaaa';
const CLIENT_B = 'feature-client-bbbb';
const ADMIN = { 'X-Admin-Token': 'admin123' };

async function main() {
  const tempDir = path.join(__dirname, `_tmp_${crypto.randomUUID()}`);
  fs.mkdirSync(tempDir, { recursive: true });
  const server = createServer({ dataFile: path.join(tempDir, 'store.json') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const post = async (type, itemName, location, contact, client) => {
    const response = await fetch(`${base}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': client || CLIENT_A },
      body: JSON.stringify({
        type,
        itemName,
        location,
        contact,
        description: '测试描述',
        eventTime: new Date(Date.now() - 3600 * 1000).toISOString(),
      }),
    });
    return { response, data: await response.json() };
  };

  const first = await post('LOST', '校园卡', '第二食堂', '13800000000', CLIENT_A);
  assert.strictEqual(first.response.status, 201);
  const firstId = first.data.post.id;

  const second = await post('FOUND', '学生卡', '二食堂', 'QQ 123456', CLIENT_B);
  assert.strictEqual(second.response.status, 201);
  assert.ok(second.data.matches.length >= 1, '别名应该能匹配');

  // 重复发布检测
  const duplicate = await post('LOST', '校园卡', '第二食堂', '13800000000', CLIENT_A);
  assert.strictEqual(duplicate.response.status, 409);

  // 联系方式脱敏：列表接口不直接返回非发布者的完整联系方式
  let stateResponse = await fetch(`${base}/api/state`, { headers: { 'X-Client-Id': CLIENT_B } });
  let state = await stateResponse.json();
  const seenByB = state.posts.find((item) => item.id === firstId);
  assert.strictEqual(seenByB.contact, undefined);
  assert.ok(seenByB.contactMasked);

  const contactResponse = await fetch(`${base}/api/posts/${firstId}/contact`, {
    headers: { 'X-Client-Id': CLIENT_B },
  });
  assert.strictEqual(contactResponse.status, 403);
  const ownerContact = await fetch(`${base}/api/posts/${firstId}/contact`, {
    headers: { 'X-Client-Id': CLIENT_A },
  });
  assert.strictEqual((await ownerContact.json()).contact, '13800000000');

  // 别名搜索走服务端匹配
  const searchResponse = await fetch(`${base}/api/search?q=${encodeURIComponent('校园卡')}`);
  const search = await searchResponse.json();
  assert.strictEqual(searchResponse.status, 200);
  assert.ok(search.posts.some((item) => item.itemName === '校园卡'));
  assert.ok(search.posts.some((item) => item.itemName === '学生卡'));

  // 发布者编辑
  const editResponse = await fetch(`${base}/api/posts/${firstId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A },
    body: JSON.stringify({
      type: 'LOST',
      itemName: '校园卡套',
      location: '第二食堂',
      contact: '13800000000',
      description: '改过的描述',
      eventTime: new Date(Date.now() - 1800 * 1000).toISOString(),
    }),
  });
  assert.strictEqual(editResponse.status, 200);
  state = (await editResponse.json()).state;
  assert.ok(state.posts.some((item) => item.itemName === '校园卡套'));

  // 认领申请与审核
  let claimResponse = await fetch(`${base}/api/posts/${firstId}/claims`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_B },
    body: JSON.stringify({ message: '校园卡套是蓝色，里面有一张饭卡。' }),
  });
  const claim = await claimResponse.json();
  assert.strictEqual(claimResponse.status, 201);
  claimResponse = await fetch(`${base}/api/claims/${claim.claim.id}/approve`, {
    method: 'POST',
    headers: { 'X-Client-Id': CLIENT_A },
  });
  assert.strictEqual(claimResponse.status, 200);
  const approvedContact = await fetch(`${base}/api/posts/${firstId}/contact`, {
    headers: { 'X-Client-Id': CLIENT_B },
  });
  assert.strictEqual((await approvedContact.json()).contact, '13800000000');

  // 认领通过后的私信
  let messageResponse = await fetch(`${base}/api/claims/${claim.claim.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_B },
    body: JSON.stringify({ message: '你好，我什么时候方便来拿？' }),
  });
  assert.strictEqual(messageResponse.status, 201);
  messageResponse = await fetch(`${base}/api/claims/${claim.claim.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A },
    body: JSON.stringify({ message: '今晚七点图书馆门口可以吗？' }),
  });
  assert.strictEqual(messageResponse.status, 201);
  const chatState = (await messageResponse.json()).state;
  assert.strictEqual(chatState.messages.filter((item) => item.claimId === claim.claim.id).length, 2);

  // 评论/线索
  let commentResponse = await fetch(`${base}/api/posts/${second.data.post.id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A },
    body: JSON.stringify({ message: '我在第二食堂看到过一张学生卡。' }),
  });
  assert.strictEqual(commentResponse.status, 201);
  const commentState = (await commentResponse.json()).state;
  assert.ok(commentState.comments.some((item) => item.postId === second.data.post.id));

  // 管理员限制
  let response = await fetch(`${base}/api/archive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A },
    body: JSON.stringify({ days: 30 }),
  });
  assert.strictEqual(response.status, 403);

  response = await fetch(`${base}/api/archive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A, ...ADMIN },
    body: JSON.stringify({ days: 30 }),
  });
  assert.strictEqual(response.status, 200);

  response = await fetch(`${base}/api/export`, { headers: ADMIN });
  assert.strictEqual(response.status, 200);
  const snapshot = await response.json();
  assert.ok(Array.isArray(snapshot.posts));

  // 管理员导入
  response = await fetch(`${base}/api/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...ADMIN },
    body: JSON.stringify(snapshot),
  });
  assert.strictEqual(response.status, 200);

  // 图片上传与删除清理
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  response = await fetch(`${base}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Client-Id': CLIENT_A },
    body: png,
  });
  assert.strictEqual(response.status, 201);
  const upload = await response.json();
  assert.ok(/^\/uploads\/.+\.png$/.test(upload.url));
  assert.strictEqual((await fetch(`${base}${upload.url}`)).status, 200);

  const imagePost = await post('LOST', '图片测试', '图书馆', '13800000000', CLIENT_A);
  assert.strictEqual(imagePost.response.status, 201);
  const imagePostId = imagePost.data.post.id;
  let secondUpload = await fetch(`${base}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Client-Id': CLIENT_A },
    body: png,
  });
  const secondImage = await secondUpload.json();
  response = await fetch(`${base}/api/posts/${imagePostId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_A },
    body: JSON.stringify({
      type: 'LOST', itemName: '图片测试', location: '图书馆', contact: '13800000000',
      description: '带图', eventTime: new Date().toISOString(), images: [upload.url, secondImage.url],
    }),
  });
  assert.strictEqual(response.status, 200);
  const multiState = (await response.json()).state;
  assert.strictEqual(multiState.posts.find((item) => item.id === imagePostId).images.length, 2);
  response = await fetch(`${base}/api/posts/${imagePostId}`, {
    method: 'DELETE',
    headers: { 'X-Client-Id': CLIENT_A },
  });
  assert.strictEqual(response.status, 200);
  // 删除后进入回收站，图片要保留给恢复使用
  assert.strictEqual((await fetch(`${base}${upload.url}`)).status, 200);
  const trashState = await (await fetch(`${base}/api/state`, {
    headers: { 'X-Client-Id': CLIENT_A },
  })).json();
  assert.ok(trashState.trash.some((item) => item.id === imagePostId));

  // 从回收站恢复
  response = await fetch(`${base}/api/trash/${imagePostId}/restore`, {
    method: 'POST',
    headers: { 'X-Client-Id': CLIENT_A },
  });
  assert.strictEqual(response.status, 200);
  const restoredState = (await response.json()).state;
  assert.ok(restoredState.posts.some((item) => item.id === imagePostId));
  assert.strictEqual((await fetch(`${base}${upload.url}`)).status, 200);

  response = await fetch(`${base}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-Client-Id': CLIENT_A },
    body: 'not an image',
  });
  assert.strictEqual(response.status, 400);

  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
  console.log('扩展功能测试通过：别名搜索、脱敏、重复检测、编辑、认领、私信、评论、多图、回收站、管理员、导入导出');
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
