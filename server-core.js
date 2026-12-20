/**
 * 在 Node 中加载浏览器版共享核心。
 * 这样服务端和页面使用同一套链表、哈希表和匹配逻辑。
 */
require('./js/structures.js');
require('./js/matching.js');
require('./js/store.js');
require('./js/demo-data.js');

const { LostFoundStore, STATUS, TYPE_LABEL } = globalThis.LFStore;
const { seedDemo } = globalThis.LFDemo;

module.exports = {
  LostFoundStore,
  STATUS,
  TYPE_LABEL,
  seedDemo,
};
