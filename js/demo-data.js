(function (global) {
'use strict';
/** 演示数据：让第一次打开页面就能看到匹配效果。 */

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
}

function seedDemo(store) {
  store.clearAll();

  store.addPost({
    type: 'LOST',
    itemName: '黑色蓝牙耳机',
    location: '图书馆三楼自习区',
    eventTime: hoursAgo(26),
    contact: '138****1024',
    description: '黑色，带蓝色保护套，耳机盒上有一道划痕。',
  }, { postedAt: hoursAgo(3), isMine: false });

  store.addPost({
    type: 'FOUND',
    itemName: '蓝牙耳机',
    location: '图书馆3楼',
    eventTime: hoursAgo(24),
    contact: 'QQ 123456',
    description: '在靠窗的座位捡到，已交给图书馆服务台。',
  }, { postedAt: hoursAgo(2), isMine: false });

  store.addPost({
    type: 'LOST',
    itemName: '校园卡',
    location: '第二食堂门口',
    eventTime: hoursAgo(5),
    contact: '微信 wx_stu01',
    description: '姓名王同学，卡面有一点磨损。',
  }, { postedAt: hoursAgo(4), isMine: false });

  store.addPost({
    type: 'FOUND',
    itemName: '学生卡',
    location: '二食堂门口',
    eventTime: hoursAgo(4),
    contact: '139****7788',
    description: '在食堂门口捡到，暂时放在二食堂服务台。',
  }, { postedAt: hoursAgo(3), isMine: false });

  store.addPost({
    type: 'LOST',
    itemName: '黑色折叠伞',
    location: '体育馆东门',
    eventTime: daysAgo(2),
    contact: '138****1024',
    description: '黑色长柄伞，伞柄上有一个白色挂绳。',
  }, { postedAt: daysAgo(1), isMine: false });

  store.addPost({
    type: 'FOUND',
    itemName: '雨伞',
    location: '体育馆 东门',
    eventTime: daysAgo(1),
    contact: '微信 umbrella_01',
    description: '黑色长柄伞，放在体育馆门卫处。',
  }, { postedAt: hoursAgo(6), isMine: false });

  store.addPost({
    type: 'FOUND',
    itemName: '保温杯',
    location: '第一教学楼A101',
    eventTime: hoursAgo(8),
    contact: 'QQ 654321',
    description: '银色，杯身贴了一张卡通贴纸。',
  }, { postedAt: hoursAgo(7), isMine: false });

  store.addPost({
    type: 'LOST',
    itemName: '钥匙串',
    location: '图书馆一楼',
    eventTime: daysAgo(46),
    contact: '138****1024',
    description: '两把钥匙和一个U盘，挂着一个灰色小挂件。',
  }, { postedAt: daysAgo(45), isMine: false });

  store.archiveExpired(30);
  store.demoMode = true;
  return store.stats();
}


global.LFDemo = { seedDemo };

})(typeof window !== 'undefined' ? window : globalThis);
