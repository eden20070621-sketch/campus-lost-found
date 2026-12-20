(function (global) {
'use strict';
/** 日期、状态、匹配等级的展示格式。 */

function pad2(value) {
  return value < 10 ? `0${value}` : String(value);
}

function asDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = asDate(value);
  if (!date) return '';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function formatDateTime(value) {
  const date = asDate(value);
  if (!date) return '';
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatFullDate(value) {
  const date = asDate(value);
  if (!date) return '';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function relativeTime(value) {
  const date = asDate(value);
  if (!date) return '';
  const now = new Date();
  const diff = Math.max(0, now.getTime() - date.getTime());
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  if (hours < 48) return `昨天 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (date.getFullYear() === now.getFullYear()) return formatDate(date);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function typeLabel(type) {
  return type === 'FOUND' ? '招领' : '失物';
}

function typeClass(type) {
  return type === 'FOUND' ? 'found' : 'lost';
}

function statusLabel(status) {
  return {
    ACTIVE: '待处理',
    MATCHED: '已配对',
    RESOLVED: '已解决',
    ARCHIVED: '已归档',
  }[status] || '待处理';
}

function statusClass(status) {
  return {
    ACTIVE: 'active',
    MATCHED: 'matched',
    RESOLVED: 'resolved',
    ARCHIVED: 'archived',
  }[status] || 'active';
}

function matchLevel(score) {
  if (score >= 85) return '高度匹配';
  if (score >= 70) return '较可能';
  return '可以看看';
}

function levelClass(score) {
  if (score >= 85) return 'high';
  if (score >= 70) return 'medium';
  return 'low';
}


global.LFFormat = {
  pad2,
  formatDate,
  formatDateTime,
  formatFullDate,
  relativeTime,
  typeLabel,
  typeClass,
  statusLabel,
  statusClass,
  matchLevel,
  levelClass,
};

})(typeof window !== 'undefined' ? window : globalThis);
