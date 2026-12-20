(function (global) {
'use strict';
/**
 * 校园失物招领的轻量匹配逻辑。
 * 中文不引入分词库，用“整词 + 二字切片 + 校园别名”提取关键词。
 */

const ALIAS_GROUPS = [
  ['校园卡', ['校园卡', '学生卡', '饭卡', '一卡通', '校卡', '校园一卡通']],
  ['耳机', ['耳机', '蓝牙耳机', 'airpods', '耳麦', '有线耳机']],
  ['钥匙', ['钥匙', '锁匙', '宿舍钥匙', '车钥匙', '钥匙串', 'key']],
  ['水杯', ['水杯', '杯子', '保温杯', '水瓶', '水壶', 'tumbler']],
  ['雨伞', ['雨伞', '伞', '遮阳伞', '太阳伞', '折叠伞']],
  ['手机', ['手机', 'iphone', '苹果手机', '华为手机', '小米手机', 'smartphone']],
  ['电脑', ['电脑', '笔记本电脑', 'laptop', '平板电脑', 'ipad', 'macbook']],
  ['钱包', ['钱包', '卡包', '钱夹', 'wallet']],
  ['身份证', ['身份证', '证件', 'idcard']],
  ['学生证', ['学生证', '学生证件']],
  ['书包', ['书包', '背包', '双肩包', 'backpack']],
  ['眼镜', ['眼镜', '近视镜', '墨镜', 'glasses']],
  ['充电宝', ['充电宝', '移动电源', 'powerbank']],
  ['自行车', ['自行车', '单车', 'bike', 'bicycle']],
  ['手表', ['手表', '手环', 'watch', 'band']],
  ['U盘', ['u盘', '优盘', '闪存盘', 'usb']],
];

const STOPWORDS = [
  '丢失', '遗失', '捡到', '拾到', '捡拾', '一个', '一只', '一把', '我的',
  '这个', '那个', '物品', '东西', '今天', '昨天', '前天', '上午', '下午',
  '晚上', '中午', '同学', '有人', '好心人', '帮忙', '谢谢', '联系', '电话',
  '地点', '时间', '描述', '失物', '招领', '寻物', '启事',
];

const CN_DIGITS = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
  五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

const LOCATION_NUMBER_RE = /第?([零〇一二两三四五六七八九十]{1,3})(?=(?:号)?(?:楼|层|食堂|教学楼|馆|区|门|栋|舍|教))/g;
const PUNCTUATION_RE = /[\s\-_—–·,，。;；:：、/\\()（）\[\]【】]+/g;
const CJK_RUN_RE = /[\u4e00-\u9fff]+/g;
const ASCII_WORD_RE = /[a-z0-9]+/g;

function toHalfWidth(text) {
  return String(text || '').replace(/[\uFF01-\uFF5E]/g, (char) => {
    return String.fromCharCode(char.charCodeAt(0) - 0xfee0);
  }).replace(/\u3000/g, ' ');
}

function normalizeText(text) {
  let value = toHalfWidth(text).trim();
  if (value.normalize) {
    try {
      value = value.normalize('NFKC');
    } catch (error) {
      // 老基础库没有 normalize 时，前面的全角替换已经能覆盖大部分情况。
    }
  }
  return value.toLowerCase();
}

function cnNumber(text) {
  if (!text) return null;
  if (text.indexOf('十') === -1) {
    return text.length === 1 && CN_DIGITS[text] !== undefined ? CN_DIGITS[text] : null;
  }
  if (text.split('十').length > 2) return null;
  const parts = text.split('十');
  const left = parts[0];
  const right = parts[1];
  const tens = left === '' ? 1 : CN_DIGITS[left];
  const ones = right === '' ? 0 : CN_DIGITS[right];
  if (tens === undefined || ones === undefined) return null;
  return tens * 10 + ones;
}

function normalizeLocation(location) {
  return normalizeText(location)
    .replace(LOCATION_NUMBER_RE, (match, numberText) => {
      const number = cnNumber(numberText);
      return number === null ? match : String(number);
    })
    .replace(PUNCTUATION_RE, '');
}

function extractKeywords(itemName) {
  const normalized = normalizeText(itemName);
  if (!normalized) return [];
  const tokens = [];
  const seen = {};

  function add(token) {
    const value = String(token || '').trim();
    if (!value || STOPWORDS.indexOf(value) !== -1 || seen[value]) return;
    seen[value] = true;
    tokens.push(value);
  }

  let match = normalized.match(CJK_RUN_RE);
  if (match) {
    match.forEach((run) => {
      if (run.length <= 12) add(run);
      if (run.length === 1) {
        add(run);
      } else {
        for (let i = 0; i < run.length - 1; i += 1) add(run.slice(i, i + 2));
      }
    });
  }

  match = normalized.match(ASCII_WORD_RE);
  if (match) {
    match.forEach((word) => {
      if (word.length >= 2) add(word);
    });
  }

  ALIAS_GROUPS.forEach((group) => {
    const canonical = group[0];
    const aliases = group[1];
    const hit = aliases.some((alias) => normalized.indexOf(alias) !== -1);
    if (hit) add(canonical);
  });

  return tokens;
}

function intersectionSize(setA, setB) {
  let count = 0;
  Object.keys(setA).forEach((key) => {
    if (setB[key]) count += 1;
  });
  return count;
}

function toSet(list) {
  const result = {};
  list.forEach((item) => { result[item] = true; });
  return result;
}

function keywordSimilarity(keywordsA, keywordsB, nameA, nameB) {
  const normalizedA = normalizeText(nameA).replace(/\s+/g, '');
  const normalizedB = normalizeText(nameB).replace(/\s+/g, '');
  if (normalizedA && normalizedA === normalizedB) return 1;

  const setA = toSet(keywordsA || []);
  const setB = toSet(keywordsB || []);
  const overlap = intersectionSize(setA, setB);
  if (!overlap) return 0;

  const minSize = Math.min(Object.keys(setA).length, Object.keys(setB).length);
  const unionSize = Object.keys(setA).length + Object.keys(setB).length - overlap;
  let similarity = 0.65 * (overlap / Math.max(1, minSize)) + 0.35 * (overlap / Math.max(1, unionSize));

  if (normalizedA && normalizedB) {
    const shorter = normalizedA.length <= normalizedB.length ? normalizedA : normalizedB;
    const longer = normalizedA.length <= normalizedB.length ? normalizedB : normalizedA;
    if (shorter.length >= 2 && longer.indexOf(shorter) !== -1) {
      similarity = Math.max(similarity, 0.86);
    }
  }

  const hasLongToken = Object.keys(setA).some((token) => setB[token] && token.length >= 3);
  if (hasLongToken) similarity = Math.min(1, similarity + 0.08);
  return Math.min(1, similarity);
}

function locationSimilarity(locationA, locationB) {
  const a = normalizeLocation(locationA);
  const b = normalizeLocation(locationB);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 2 && longer.indexOf(shorter) !== -1) return 0.82;

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  const prefixScore = Math.min(0.55, (prefix / Math.max(1, shorter.length)) * 0.65);

  const gramsA = {};
  const gramsB = {};
  for (let i = 0; i < Math.max(1, a.length - 1); i += 1) gramsA[a.slice(i, i + 2)] = true;
  for (let i = 0; i < Math.max(1, b.length - 1); i += 1) gramsB[b.slice(i, i + 2)] = true;
  const overlap = intersectionSize(gramsA, gramsB);
  const union = Object.keys(gramsA).length + Object.keys(gramsB).length - overlap;
  const jaccard = overlap / Math.max(1, union);
  return Math.round(Math.max(prefixScore, jaccard * 0.6) * 10000) / 10000;
}

function timeSimilarity(timeA, timeB) {
  const deltaHours = Math.abs(new Date(timeA).getTime() - new Date(timeB).getTime()) / 3600000;
  if (deltaHours <= 1) return 1;
  if (deltaHours <= 3) return 0.92;
  if (deltaHours <= 8) return 0.8;
  if (deltaHours <= 24) return 0.65;
  if (deltaHours <= 72) return 0.4;
  if (deltaHours <= 168) return 0.2;
  return 0;
}

function formatDuration(hours) {
  if (hours < 1) return `约 ${Math.max(1, Math.round(hours * 60))} 分钟`;
  if (hours < 24) return `约 ${Math.round(hours)} 小时`;
  const days = hours / 24;
  if (days < 2) return '约 1 天';
  return `约 ${Math.round(days)} 天`;
}

function commonNameTerms(nameA, nameB, tagsA, tagsB, limit) {
  const max = limit || 3;
  const a = normalizeText(nameA).replace(/\s+/g, '');
  const b = normalizeText(nameB).replace(/\s+/g, '');
  if (a && b) {
    const shorter = a.length <= b.length ? a : b;
    const longer = a.length <= b.length ? b : a;
    const found = [];
    for (let length = Math.min(8, shorter.length); length > 1; length -= 1) {
      for (let start = 0; start <= shorter.length - length; start += 1) {
        const piece = shorter.slice(start, start + length);
        if (longer.indexOf(piece) !== -1 && !found.some((item) => item.indexOf(piece) !== -1)) {
          found.push(piece);
        }
      }
      if (found.length) return found.slice(0, max);
    }
  }
  const setA = toSet(tagsA || []);
  const setB = toSet(tagsB || []);
  const shared = Object.keys(setA).filter((token) => setB[token]);
  shared.sort((x, y) => (y.length - x.length) || x.localeCompare(y));
  const chosen = [];
  shared.forEach((token) => {
    if (chosen.some((longer) => longer.indexOf(token) !== -1)) return;
    chosen.push(token);
  });
  return chosen.slice(0, max);
}

function evaluateMatch(options) {
  const keywordScore = keywordSimilarity(
    options.keywordsA,
    options.keywordsB,
    options.nameA,
    options.nameB
  );
  if (keywordScore < 0.12) return null;

  const locationScore = locationSimilarity(options.locationA, options.locationB);
  const timeScore = timeSimilarity(options.timeA, options.timeB);
  const score = 60 * keywordScore + 25 * locationScore + 15 * timeScore;
  const threshold = options.threshold === undefined ? 55 : options.threshold;
  if (score < threshold) return null;

  const reasons = [];
  const shared = commonNameTerms(
    options.nameA,
    options.nameB,
    options.keywordsA,
    options.keywordsB,
    3
  );
  if (shared.length) reasons.push(`关键词重合：${shared.join('、')}`);

  const normalizedA = normalizeLocation(options.locationA);
  const normalizedB = normalizeLocation(options.locationB);
  if (normalizedA === normalizedB) {
    reasons.push(`地点一致：${options.locationA}`);
  } else if (locationScore >= 0.3) {
    reasons.push(`地点相近：${options.locationA} ≈ ${options.locationB}`);
  }

  const deltaHours = Math.abs(new Date(options.timeA).getTime() - new Date(options.timeB).getTime()) / 3600000;
  if (timeScore >= 0.4) {
    reasons.push(`时间接近：${formatDuration(deltaHours)}`);
  } else if (timeScore > 0) {
    reasons.push(`时间相差 ${formatDuration(deltaHours)}`);
  }

  return {
    score: Math.round(score * 10) / 10,
    keywordSimilarity: Math.round(keywordScore * 1000) / 1000,
    locationSimilarity: Math.round(locationScore * 1000) / 1000,
    timeSimilarity: Math.round(timeScore * 1000) / 1000,
    reasons,
  };
}


global.LFMatching = {
  normalizeText,
  normalizeLocation,
  extractKeywords,
  keywordSimilarity,
  locationSimilarity,
  timeSimilarity,
  formatDuration,
  evaluateMatch,
};

})(typeof window !== 'undefined' ? window : globalThis);
