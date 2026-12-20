const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.strictEqual(new Set(ids).size, ids.length, 'HTML id 有重复');

const refs = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map((match) => match[1]);
const dynamicIds = new Set(['admin-password', 'identity-code-input', 'claim-message', 'chat-message', 'comment-message']);
refs.forEach((id) => {
  if (dynamicIds.has(id)) return;
  assert.ok(ids.includes(id), `app.js 引用了不存在的 id：${id}`);
});

['js/structures.js', 'js/matching.js', 'js/format.js', 'js/store.js', 'js/app.js', 'css/style.css', 'css/fresh.css'].forEach((file) => {
  assert.ok(fs.existsSync(path.join(root, file)), `缺少文件：${file}`);
});

['item-name', 'location', 'contact', 'description', 'post-form'].forEach((id) => {
  assert.ok(ids.includes(id), `表单缺少 id：${id}`);
});

console.log(`页面结构检查通过：${ids.length} 个 id，${refs.length} 个脚本引用，文件齐全`);
