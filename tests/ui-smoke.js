const assert = require('assert');
const fs = require('fs');
const path = require('path');

class ClassList {
  constructor() { this.values = new Set(); }
  add(value) { this.values.add(value); }
  remove(value) { this.values.delete(value); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    if (force) this.add(value); else this.remove(value);
  }
}

class FakeElement {
  constructor(id) {
    this.id = id;
    this.value = '';
    this.textContent = '';
    this.innerHTML = '';
    this.className = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.dataset = {};
    this.style = {};
    this.classList = new ClassList();
    this.listeners = {};
    this.children = {};
    this.activeElement = null;
  }
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }
  focus() {}
  scrollIntoView() {}
  removeAttribute() {}
  querySelector(selector) {
    if (selector === '.submit-button') return this.children.submitButton;
    if (selector === 'span') return this.children.label;
    if (selector === 'input[name="type"]:checked') return this.children.checkedType;
    return null;
  }
}

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const elements = {};
ids.forEach((id) => { elements[id] = new FakeElement(id); });

const form = elements['post-form'];
const submitButton = new FakeElement('submit-button');
const submitLabel = new FakeElement('submit-label');
const lostRadio = new FakeElement('type-lost');
const foundRadio = new FakeElement('type-found');
lostRadio.value = 'LOST';
foundRadio.value = 'FOUND';
lostRadio.checked = true;
form.children.submitButton = submitButton;
submitButton.children.label = submitLabel;
form.children.checkedType = lostRadio;

const navItems = ['home', 'publish', 'matches', 'browse', 'archive', 'mine'].map((view) => {
  const element = new FakeElement(`nav-${view}`);
  element.dataset.view = view;
  return element;
});
const panels = ['home', 'publish', 'matches', 'browse', 'archive', 'mine'].map((view) => {
  const element = new FakeElement(`panel-${view}`);
  element.dataset.panel = view;
  return element;
});
const filterButtons = ['ALL', 'LOST', 'FOUND'].map((type) => {
  const element = new FakeElement(`filter-${type}`);
  element.dataset.filterType = type;
  return element;
});
const sortButtons = ['postedAt', 'eventTime'].map((sort) => {
  const element = new FakeElement(`sort-${sort}`);
  element.dataset.sort = sort;
  return element;
});
const placeButtons = ['图书馆', '食堂', '教学楼', '体育馆'].map((place) => {
  const element = new FakeElement(`place-${place}`);
  element.dataset.place = place;
  return element;
});

const document = {
  body: { style: {} },
  activeElement: null,
  getElementById(id) { return elements[id] || null; },
  querySelectorAll(selector) {
    if (selector === '.nav-item') return navItems;
    if (selector === '[data-panel]') return panels;
    if (selector === '[data-filter-type]') return filterButtons;
    if (selector === '[data-sort]') return sortButtons;
    if (selector === 'input[name="type"]') return [lostRadio, foundRadio];
    if (selector === '[data-place]') return placeButtons;
    return [];
  },
  addEventListener() {},
  createElement() { return new FakeElement('created'); },
  execCommand() { return true; },
};

let serverPosts = [];
let nextId = 1;
const requests = [];
const localStorageData = {};
const windowListeners = {};
const window = {
  addEventListener(type, handler) {
    if (!windowListeners[type]) windowListeners[type] = [];
    windowListeners[type].push(handler);
  },
  localStorage: {
    getItem(key) { return localStorageData[key] || null; },
    setItem(key, value) { localStorageData[key] = String(value); },
    removeItem(key) { delete localStorageData[key]; },
  },
  setTimeout() { return 0; },
  clearTimeout() {},
  scrollTo() {},
  confirm() { return true; },
  document,
  fetch: async (url, options) => {
    const config = options || {};
    requests.push({ url, config });
    if (url === '/api/state') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          posts: serverPosts.map((post) => ({ ...post, isMine: true })),
          archived: [],
          matches: [],
          stats: {},
        }),
      };
    }
    if (url === '/api/posts' && config.method === 'POST') {
      const body = JSON.parse(config.body);
      const post = {
        id: nextId,
        ...body,
        postedAt: new Date().toISOString(),
        status: 'ACTIVE',
        matchedWith: null,
        isMine: true,
      };
      nextId += 1;
      serverPosts.unshift(post);
      return {
        ok: true,
        status: 201,
        json: async () => ({ post, matches: [] }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'not found' }) };
  },
};
global.window = window;
global.document = document;

require('../js/format.js');
require('../js/app.js');

async function tick() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function main() {
  assert.ok(windowListeners.DOMContentLoaded === undefined, '新页面不需要等待 DOMContentLoaded');
  await tick();

  elements['item-name'].value = '测试耳机';
  elements['location'].value = '图书馆三楼';
  elements['event-time'].value = '2026-12-09T10:00';
  elements['contact'].value = '13800000000';
  elements['description'].value = '浏览器冒烟测试';

  assert.ok(form.listeners.submit && form.listeners.submit.length, '表单提交事件未绑定');
  await form.listeners.submit[0]({ preventDefault() {} });
  await tick();

  assert.strictEqual(serverPosts.length, 1);
  assert.ok(elements['home-posts'].innerHTML.includes('测试耳机'), '首页没有渲染新帖子');
  assert.strictEqual(elements['stat-total'].textContent, '1');
  assert.ok(requests.some((item) => item.url === '/api/posts' && item.config.method === 'POST'));
  assert.ok(localStorageData['lf_client_id'], '应生成匿名 clientId');

  console.log('浏览器界面测试通过：API 发布、状态刷新、首页渲染');
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
