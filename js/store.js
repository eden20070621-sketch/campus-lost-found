(function (global) {
'use strict';
/**
 * 网页内存数据仓库。
 * 所有失物/招领信息都放在这里，页面只调用仓库，不直接操作索引。
 */

const { DoublyLinkedList, LinkedQueue, HashIndex } = global.LFStructures;
const matching = global.LFMatching;

const TYPE_LABEL = { LOST: '失物', FOUND: '招领' };
const STATUS = {
  ACTIVE: 'ACTIVE',
  MATCHED: 'MATCHED',
  RESOLVED: 'RESOLVED',
  ARCHIVED: 'ARCHIVED',
};

function isoNow() {
  return new Date().toISOString();
}

function parseTime(value) {
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? null : time;
}

function pairKey(lostId, foundId) {
  return `${lostId}-${foundId}`;
}

class LostFoundStore {
  constructor() {
    this.reset();
  }

  reset() {
    this.posts = new DoublyLinkedList();
    this.archived = new DoublyLinkedList();
    this.trash = [];
    this.claims = [];
    this.comments = [];
    this.messages = [];
    this.nextClaimId = 1;
    this.nextCommentId = 1;
    this.nextMessageId = 1;
    this.pendingQueue = new LinkedQueue();
    this.keywordIndex = new HashIndex();
    this.locationIndex = new HashIndex();
    this.keywords = {};
    this.suggestions = {};
    this.nextId = 1;
    this.myPostIds = new Set();
    this.demoMode = false;
  }

  isEmpty() {
    return this.posts.size === 0 && this.archived.size === 0 && this.pendingQueue.size === 0;
  }

  addPost(data, options) {
    const opts = options || {};
    const itemName = String(data.itemName || '').trim();
    const location = String(data.location || '').trim();
    const contact = String(data.contact || '').trim();
    const description = String(data.description || '').trim();
    const type = data.type === 'FOUND' ? 'FOUND' : 'LOST';
    const images = (Array.isArray(data.images) ? data.images : (data.image ? [data.image] : []))
      .map((image) => String(image || '').trim())
      .filter(Boolean)
      .slice(0, 3);

    if (!itemName) throw new Error('请填写物品名称');
    if (!location) throw new Error('请填写地点');
    if (!contact) throw new Error('请填写联系方式');
    if (itemName.length > 30) throw new Error('物品名称最多 30 个字');
    if (location.length > 40) throw new Error('地点最多 40 个字');
    if (contact.length > 40) throw new Error('联系方式最多 40 个字');
    if (description.length > 200) throw new Error('描述最多 200 个字');

    const eventDate = data.eventTime ? parseTime(data.eventTime) : new Date();
    if (!eventDate) throw new Error('时间格式不正确');
    const now = new Date();
    if (eventDate.getTime() > now.getTime() + 2 * 3600 * 1000) {
      throw new Error('事件时间不能晚于现在');
    }

    const postedDate = opts.postedAt ? parseTime(opts.postedAt) : now;
    if (!postedDate) throw new Error('发布时间格式不正确');

    const post = {
      id: this.nextId,
      type,
      itemName,
      location,
      eventTime: eventDate.toISOString(),
      contact,
      description,
      postedAt: postedDate.toISOString(),
      status: STATUS.ACTIVE,
      matchedWith: null,
      matchedAt: null,
      resolvedAt: null,
      archivedAt: null,
      ownerId: data.ownerId ? String(data.ownerId).slice(0, 64) : null,
      images,
      image: images[0] || null,
    };
    this.nextId += 1;

    this.pendingQueue.enqueue(post);
    const results = this.processQueue();
    if (opts.isMine !== false) {
      this.demoMode = false;
      this.myPostIds.add(post.id);
    }

    const result = results.find((item) => item.post.id === post.id);
    return {
      post,
      matches: result ? result.matches : [],
    };
  }

  processQueue() {
    const results = [];
    while (this.pendingQueue.size > 0) {
      const post = this.pendingQueue.dequeue();
      if (!post || this.posts.getById(post.id)) continue;
      post.status = STATUS.ACTIVE;
      this.posts.append(post);
      this._addToIndexes(post);
      const matches = this._findMatchesFor(post);
      results.push({ post, matches });
    }
    return results;
  }

  _addToIndexes(post) {
    const keywords = matching.extractKeywords(post.itemName);
    this.keywords[post.id] = keywords;
    keywords.forEach((keyword) => this.keywordIndex.add(keyword, post.id));
    this.locationIndex.add(matching.normalizeLocation(post.location), post.id);
  }

  _removeFromIndexes(post) {
    this.keywordIndex.removePost(post.id);
    this.locationIndex.remove(matching.normalizeLocation(post.location), post.id);
    delete this.keywords[post.id];
  }

  _candidateIds(post) {
    const result = [];
    const seen = {};
    const keywords = this.keywords[post.id] || [];
    keywords.forEach((keyword) => {
      this.keywordIndex.get(keyword).forEach((id) => {
        if (!seen[id]) {
          seen[id] = true;
          result.push(id);
        }
      });
    });
    this.locationIndex.get(matching.normalizeLocation(post.location)).forEach((id) => {
      if (!seen[id]) {
        seen[id] = true;
        result.push(id);
      }
    });
    return result;
  }

  _findMatchesFor(post) {
    if (post.status !== STATUS.ACTIVE) return [];
    const created = [];
    const candidates = this._candidateIds(post);
    candidates.forEach((candidateId) => {
      if (candidateId === post.id) return;
      const candidate = this.posts.getById(candidateId);
      if (!candidate || candidate.status !== STATUS.ACTIVE) return;
      if (candidate.type === post.type) return;

      const lost = post.type === 'LOST' ? post : candidate;
      const found = post.type === 'FOUND' ? post : candidate;
      const key = pairKey(lost.id, found.id);
      if (this.suggestions[key]) return;

      const evaluation = matching.evaluateMatch({
        nameA: lost.itemName,
        nameB: found.itemName,
        keywordsA: this.keywords[lost.id] || [],
        keywordsB: this.keywords[found.id] || [],
        locationA: lost.location,
        locationB: found.location,
        timeA: lost.eventTime,
        timeB: found.eventTime,
        threshold: 55,
      });
      if (!evaluation) return;

      const suggestion = {
        key,
        lostId: lost.id,
        foundId: found.id,
        score: evaluation.score,
        keywordSimilarity: evaluation.keywordSimilarity,
        locationSimilarity: evaluation.locationSimilarity,
        timeSimilarity: evaluation.timeSimilarity,
        reasons: evaluation.reasons,
        status: 'PENDING',
        createdAt: isoNow(),
      };
      this.suggestions[key] = suggestion;
      created.push(suggestion);
    });
    created.sort((a, b) => (b.score - a.score) || (a.lostId - b.lostId));
    return created;
  }

  pendingSuggestions() {
    return Object.keys(this.suggestions)
      .map((key) => this.suggestions[key])
      .filter((suggestion) => suggestion.status === 'PENDING')
      .sort((a, b) => (b.score - a.score) || (a.lostId - b.lostId));
  }

  suggestionsForPost(postId) {
    return this.pendingSuggestions().filter((suggestion) => {
      return suggestion.lostId === postId || suggestion.foundId === postId;
    });
  }

  getSuggestion(lostId, foundId) {
    return this.suggestions[pairKey(lostId, foundId)] || null;
  }

  confirmMatch(lostId, foundId) {
    const lost = this.posts.getById(lostId);
    const found = this.posts.getById(foundId);
    if (!lost || !found) return false;
    if (lost.type !== 'LOST' || found.type !== 'FOUND') return false;
    if (lost.status !== STATUS.ACTIVE || found.status !== STATUS.ACTIVE) return false;

    const key = pairKey(lostId, foundId);
    const suggestion = this.suggestions[key];
    if (!suggestion || suggestion.status !== 'PENDING') return false;

    const matchedAt = isoNow();
    lost.status = STATUS.MATCHED;
    found.status = STATUS.MATCHED;
    lost.matchedWith = foundId;
    found.matchedWith = lostId;
    lost.matchedAt = matchedAt;
    found.matchedAt = matchedAt;
    suggestion.status = 'CONFIRMED';

    Object.keys(this.suggestions).forEach((otherKey) => {
      if (otherKey === key) return;
      const other = this.suggestions[otherKey];
      if (other.lostId === lostId || other.foundId === lostId
        || other.lostId === foundId || other.foundId === foundId) {
        if (other.status === 'PENDING') delete this.suggestions[otherKey];
      }
    });
    return true;
  }

  dismissSuggestion(lostId, foundId) {
    const suggestion = this.suggestions[pairKey(lostId, foundId)];
    if (!suggestion || suggestion.status !== 'PENDING') return false;
    suggestion.status = 'DISMISSED';
    return true;
  }

  getPost(id) {
    const postId = Number(id);
    const active = this.posts.getById(postId);
    if (active) return active;
    const archived = this.archived.getById(postId);
    if (archived) return archived;
    const pending = this.pendingQueue.toArray().find((item) => item.id === postId);
    return pending || null;
  }

  listPosts(options) {
    const opts = options || {};
    const field = opts.sortBy === 'eventTime' ? 'eventTime' : 'postedAt';
    this.posts.sortBy((a, b) => new Date(b[field]).getTime() - new Date(a[field]).getTime());
    let result = this.posts.toArray();

    if (opts.type && opts.type !== 'ALL') {
      result = result.filter((post) => post.type === opts.type);
    }
    if (opts.status && opts.status !== 'ALL') {
      result = result.filter((post) => post.status === opts.status);
    }
    if (opts.location) {
      const location = matching.normalizeLocation(opts.location);
      result = result.filter((post) => matching.normalizeLocation(post.location) === location);
    }
    if (opts.mineOnly) {
      result = result.filter((post) => this.myPostIds.has(post.id));
    }
    const offset = opts.offset || 0;
    const limit = opts.limit || result.length;
    return result.slice(offset, offset + limit);
  }

  queryPosts(options) {
    const opts = options || {};
    let result;
    if (opts.keyword && String(opts.keyword).trim()) {
      result = this.search(opts.keyword);
      if (opts.type && opts.type !== 'ALL') {
        result = result.filter((post) => post.type === opts.type);
      }
      if (opts.status && opts.status !== 'ALL') {
        result = result.filter((post) => post.status === opts.status);
      }
      if (opts.location) {
        const location = matching.normalizeLocation(opts.location);
        result = result.filter((post) => matching.normalizeLocation(post.location) === location);
      }
      if (opts.mineOnly) {
        result = result.filter((post) => this.myPostIds.has(post.id));
      }
      return result;
    }
    return this.listPosts(opts);
  }

  search(query) {
    const keyword = String(query || '').trim();
    if (!keyword) return [];
    const normalizedQuery = matching.normalizeText(keyword);
    const queryKeywords = matching.extractKeywords(keyword);
    const candidateIds = [];
    const seen = {};
    queryKeywords.forEach((tag) => {
      this.keywordIndex.get(tag).forEach((id) => {
        if (!seen[id]) {
          seen[id] = true;
          candidateIds.push(id);
        }
      });
    });
    if (!candidateIds.length) {
      this.posts.toArray().forEach((post) => {
        if (matching.normalizeText(post.itemName).indexOf(normalizedQuery) !== -1
          || matching.normalizeText(post.location).indexOf(normalizedQuery) !== -1) {
          if (!seen[post.id]) {
            seen[post.id] = true;
            candidateIds.push(post.id);
          }
        }
      });
    }

    const ranked = [];
    candidateIds.forEach((id) => {
      const post = this.posts.getById(id);
      if (!post) return;
      const name = matching.normalizeText(post.itemName);
      let score;
      if (normalizedQuery && name.indexOf(normalizedQuery) !== -1) {
        score = 1;
      } else {
        score = matching.keywordSimilarity(
          queryKeywords,
          this.keywords[post.id] || [],
          keyword,
          post.itemName
        );
      }
      if (score >= 0.12) ranked.push({ score, post });
    });
    ranked.sort((a, b) => {
      return (b.score - a.score)
        || (new Date(b.post.postedAt).getTime() - new Date(a.post.postedAt).getTime());
    });
    return ranked.map((item) => item.post);
  }

  getMyPosts() {
    return this.posts.toArray()
      .filter((post) => this.myPostIds.has(post.id))
      .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime());
  }

  resolvePost(id) {
    const post = this.posts.getById(Number(id));
    if (!post || post.status !== STATUS.ACTIVE) return false;
    post.status = STATUS.RESOLVED;
    post.resolvedAt = isoNow();
    Object.keys(this.suggestions).forEach((key) => {
      const suggestion = this.suggestions[key];
      if (suggestion.lostId === post.id || suggestion.foundId === post.id) {
        if (suggestion.status === 'PENDING') delete this.suggestions[key];
      }
    });
    return true;
  }

  updatePost(id, data) {
    const post = this.posts.getById(Number(id));
    if (!post || post.status !== STATUS.ACTIVE) return null;
    this._removeFromIndexes(post);
    this._dropSuggestionsFor(post.id);
    post.type = data.type === 'FOUND' ? 'FOUND' : 'LOST';
    post.itemName = String(data.itemName || '').trim().slice(0, 30);
    post.location = String(data.location || '').trim().slice(0, 40);
    post.eventTime = data.eventTime;
    post.contact = String(data.contact || '').trim().slice(0, 40);
    post.description = String(data.description || '').trim().slice(0, 200);
    post.images = (Array.isArray(data.images) ? data.images : (data.image ? [data.image] : []))
      .map((image) => String(image || '').trim())
      .filter(Boolean)
      .slice(0, 3);
    post.image = post.images[0] || null;
    this._addToIndexes(post);
    return this._findMatchesFor(post);
  }

  deletePost(id) {
    const postId = Number(id);
    const post = this.posts.getById(postId);
    if (!post) return false;
    const matchedId = post.matchedWith;
    this.posts.removeById(postId);
    this._removeFromIndexes(post);
    this._dropSuggestionsFor(postId);

    if (matchedId) {
      const other = this.posts.getById(matchedId);
      if (other && other.status === STATUS.MATCHED) {
        other.status = STATUS.ACTIVE;
        other.matchedWith = null;
        other.matchedAt = null;
        this._findMatchesFor(other);
      }
    }

    post.deletedAt = isoNow();
    this.trash.push(post);
    return true;
  }

  restoreTrash(id) {
    const postId = Number(id);
    const index = this.trash.findIndex((post) => post.id === postId);
    if (index === -1) return null;
    const post = this.trash.splice(index, 1)[0];
    post.deletedAt = null;
    post.status = STATUS.ACTIVE;
    post.postedAt = isoNow();
    post.matchedWith = null;
    post.matchedAt = null;
    post.resolvedAt = null;
    post.archivedAt = null;
    this.posts.append(post);
    this._addToIndexes(post);
    this._findMatchesFor(post);
    return post;
  }

  purgeTrash(days, now) {
    const ttlDays = days || 7;
    const current = now ? new Date(now) : new Date();
    const cutoff = current.getTime() - ttlDays * 24 * 3600 * 1000;
    const removed = [];
    this.trash = this.trash.filter((post) => {
      const deletedAt = new Date(post.deletedAt).getTime();
      if (Number.isNaN(deletedAt) || deletedAt < cutoff) {
        removed.push(post);
        return false;
      }
      return true;
    });
    if (removed.length) {
      const removedIds = new Set(removed.map((post) => post.id));
      this.claims = this.claims.filter((claim) => !removedIds.has(claim.postId));
      this.comments = this.comments.filter((comment) => !removedIds.has(comment.postId));
      this.messages = this.messages.filter((message) => !removedIds.has(message.postId));
    }
    return removed;
  }

  cancelMatch(id) {
    const post = this.posts.getById(Number(id));
    if (!post || post.status !== STATUS.MATCHED || !post.matchedWith) return false;
    const other = this.posts.getById(post.matchedWith);
    post.status = STATUS.ACTIVE;
    post.matchedWith = null;
    post.matchedAt = null;
    if (other && other.status === STATUS.MATCHED) {
      other.status = STATUS.ACTIVE;
      other.matchedWith = null;
      other.matchedAt = null;
    }
    this._findMatchesFor(post);
    if (other) this._findMatchesFor(other);
    return true;
  }

  restoreArchived(id) {
    const postId = Number(id);
    const post = this.archived.getById(postId);
    if (!post) return null;
    this.archived.removeById(postId);
    post.status = STATUS.ACTIVE;
    post.postedAt = isoNow();
    post.archivedAt = null;
    post.matchedWith = null;
    post.matchedAt = null;
    post.resolvedAt = null;
    this.posts.append(post);
    this._addToIndexes(post);
    this._findMatchesFor(post);
    return post;
  }

  hasApprovedClaim(postId, clientId) {
    if (!clientId) return false;
    return this.claims.some((claim) => {
      return claim.postId === Number(postId)
        && claim.claimantId === clientId
        && claim.status === 'APPROVED';
    });
  }

  addClaim(postId, claimantId, message) {
    const post = this.posts.getById(Number(postId));
    if (!post || post.status !== STATUS.ACTIVE) throw new Error('这条信息当前不能申请认领');
    if (!claimantId) throw new Error('缺少身份信息');
    if (post.ownerId === claimantId) throw new Error('不能认领自己发布的信息');
    const text = String(message || '').trim().slice(0, 300);
    if (text.length < 4) throw new Error('请填写认领说明，至少 4 个字');
    const existing = this.claims.find((claim) => {
      return claim.postId === post.id
        && claim.claimantId === claimantId
        && (claim.status === 'PENDING' || claim.status === 'APPROVED');
    });
    if (existing) throw new Error('你已经提交过申请，请等待处理');
    const claim = {
      id: this.nextClaimId,
      postId: post.id,
      claimantId,
      message: text,
      status: 'PENDING',
      createdAt: isoNow(),
      decidedAt: null,
    };
    this.nextClaimId += 1;
    this.claims.push(claim);
    return claim;
  }

  approveClaim(id) {
    const claim = this.claims.find((item) => item.id === Number(id));
    if (!claim || claim.status !== 'PENDING') return null;
    const post = this.posts.getById(claim.postId);
    if (!post || post.status !== STATUS.ACTIVE) return null;
    claim.status = 'APPROVED';
    claim.decidedAt = isoNow();
    this.claims.forEach((other) => {
      if (other.id !== claim.id && other.postId === claim.postId && other.status === 'PENDING') {
        other.status = 'REJECTED';
        other.decidedAt = claim.decidedAt;
      }
    });
    post.status = STATUS.RESOLVED;
    post.resolvedAt = claim.decidedAt;
    this._dropSuggestionsFor(post.id);
    return claim;
  }

  rejectClaim(id) {
    const claim = this.claims.find((item) => item.id === Number(id));
    if (!claim || claim.status !== 'PENDING') return null;
    claim.status = 'REJECTED';
    claim.decidedAt = isoNow();
    return claim;
  }

  getClaim(id) {
    return this.claims.find((claim) => claim.id === Number(id)) || null;
  }

  getTrash() {
    return this.trash.slice().sort((a, b) => {
      return new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime();
    });
  }

  addComment(postId, authorId, message) {
    const post = this.getPost(Number(postId));
    if (!post) throw new Error('这条信息不存在');
    if (!authorId) throw new Error('缺少身份信息');
    const text = String(message || '').trim().slice(0, 300);
    if (text.length < 1) throw new Error('请填写评论内容');
    const comment = {
      id: this.nextCommentId,
      postId: post.id,
      authorId,
      message: text,
      createdAt: isoNow(),
    };
    this.nextCommentId += 1;
    this.comments.push(comment);
    return comment;
  }

  addMessage(claimId, senderId, message) {
    const claim = this.claims.find((item) => item.id === Number(claimId));
    if (!claim || claim.status !== 'APPROVED') throw new Error('认领通过后才能沟通');
    const post = this.getPost(claim.postId);
    if (!post) throw new Error('这条信息不存在');
    if (!senderId || (senderId !== claim.claimantId && senderId !== post.ownerId)) {
      throw new Error('只有发布者和认领人可以沟通');
    }
    const text = String(message || '').trim().slice(0, 500);
    if (!text) throw new Error('请填写消息内容');
    const chatMessage = {
      id: this.nextMessageId,
      claimId: claim.id,
      postId: claim.postId,
      senderId,
      message: text,
      createdAt: isoNow(),
    };
    this.nextMessageId += 1;
    this.messages.push(chatMessage);
    return chatMessage;
  }

  archiveExpired(days, now) {
    const ttlDays = days || 30;
    const current = now ? new Date(now) : new Date();
    const cutoff = current.getTime() - ttlDays * 24 * 3600 * 1000;
    const expired = [];
    let node = this.posts.head;
    while (node) {
      const next = node.next;
      const post = node.value;
      const timeValue = post.status === STATUS.MATCHED
        ? post.matchedAt
        : (post.status === STATUS.RESOLVED ? post.resolvedAt : post.postedAt);
      if ([STATUS.ACTIVE, STATUS.MATCHED, STATUS.RESOLVED].includes(post.status)
        && new Date(timeValue || post.postedAt).getTime() < cutoff) {
        this.posts.removeNode(node);
        post.status = STATUS.ARCHIVED;
        post.archivedAt = current.toISOString();
        this._removeFromIndexes(post);
        this._dropSuggestionsFor(post.id);
        this.archived.append(post);
        expired.push(post);
      }
      node = next;
    }
    this.archived.sortBy((a, b) => {
      return new Date(b.archivedAt).getTime() - new Date(a.archivedAt).getTime();
    });
    return expired;
  }

  expiredPosts(days, now) {
    const ttlDays = days || 30;
    const current = now ? new Date(now) : new Date();
    const cutoff = current.getTime() - ttlDays * 24 * 3600 * 1000;
    return this.posts.toArray().filter((post) => {
      if (![STATUS.ACTIVE, STATUS.MATCHED, STATUS.RESOLVED].includes(post.status)) return false;
      const timeValue = post.status === STATUS.MATCHED
        ? post.matchedAt
        : (post.status === STATUS.RESOLVED ? post.resolvedAt : post.postedAt);
      return new Date(timeValue || post.postedAt).getTime() < cutoff;
    });
  }

  _dropSuggestionsFor(postId) {
    Object.keys(this.suggestions).forEach((key) => {
      const suggestion = this.suggestions[key];
      if (suggestion.lostId === postId || suggestion.foundId === postId) {
        delete this.suggestions[key];
      }
    });
  }

  archivedPosts() {
    this.archived.sortBy((a, b) => {
      return new Date(b.archivedAt || b.postedAt).getTime()
        - new Date(a.archivedAt || a.postedAt).getTime();
    });
    return this.archived.toArray();
  }

  locations() {
    const map = {};
    this.posts.toArray().forEach((post) => {
      const key = matching.normalizeLocation(post.location);
      if (!map[key]) map[key] = { key, name: post.location, count: 0 };
      map[key].count += 1;
    });
    return Object.keys(map)
      .map((key) => map[key])
      .sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));
  }

  stats() {
    const counts = { ACTIVE: 0, MATCHED: 0, RESOLVED: 0, ARCHIVED: this.archived.size };
    this.posts.toArray().forEach((post) => {
      if (counts[post.status] !== undefined) counts[post.status] += 1;
    });
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
    let todayCount = 0;
    this.posts.toArray().forEach((post) => {
      const date = new Date(post.postedAt);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      if (key === todayKey) todayCount += 1;
    });
    const pending = this.pendingSuggestions();
    const locations = this.locations();
    const myCount = this.posts.toArray().filter((post) => this.myPostIds.has(post.id)).length;
    return {
      total: this.posts.size + this.archived.size,
      active: counts.ACTIVE,
      matched: counts.MATCHED,
      resolved: counts.RESOLVED,
      archived: counts.ARCHIVED,
      pendingMatches: pending.length,
      pendingClaims: this.claims.filter((claim) => claim.status === 'PENDING').length,
      trashCount: this.trash.length,
      myCount,
      todayCount,
      locations: locations.length,
      topLocations: locations.slice(0, 5),
      keywordIndex: this.keywordIndex.stats(),
      locationIndex: this.locationIndex.stats(),
    };
  }

  serialize() {
    return {
      version: 1,
      nextId: this.nextId,
      demoMode: this.demoMode,
      myPostIds: Array.from(this.myPostIds),
      posts: this.posts.toArray(),
      archived: this.archived.toArray(),
      trash: this.trash,
      claims: this.claims,
      comments: this.comments,
      messages: this.messages,
      nextClaimId: this.nextClaimId,
      nextCommentId: this.nextCommentId,
      nextMessageId: this.nextMessageId,
      suggestions: Object.keys(this.suggestions).map((key) => this.suggestions[key]),
    };
  }

  restore(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.posts)) return false;
    this.reset();

    const seen = {};
    let maxId = 0;

    const restorePost = (raw) => {
      if (!raw || raw.id == null || seen[raw.id]) return null;
      const id = Number(raw.id);
      if (!Number.isInteger(id) || id <= 0) return null;
      if (!raw.itemName || !raw.location || !raw.contact) return null;
      const eventTime = new Date(raw.eventTime);
      const postedAt = new Date(raw.postedAt);
      if (Number.isNaN(eventTime.getTime()) || Number.isNaN(postedAt.getTime())) return null;

      const post = {
        id,
        type: raw.type === 'FOUND' ? 'FOUND' : 'LOST',
        itemName: String(raw.itemName),
        location: String(raw.location),
        eventTime: eventTime.toISOString(),
        contact: String(raw.contact),
        description: String(raw.description || ''),
        postedAt: postedAt.toISOString(),
        status: raw.status || 'ACTIVE',
        matchedWith: raw.matchedWith == null ? null : Number(raw.matchedWith),
        matchedAt: raw.matchedAt || null,
        resolvedAt: raw.resolvedAt || null,
        archivedAt: raw.archivedAt || null,
        ownerId: raw.ownerId ? String(raw.ownerId).slice(0, 64) : null,
        images: (Array.isArray(raw.images) ? raw.images : (raw.image ? [raw.image] : []))
          .map((image) => String(image || '').trim())
          .filter(Boolean)
          .slice(0, 3),
      };
      post.image = post.images[0] || null;
      seen[id] = true;
      maxId = Math.max(maxId, id);
      return post;
    };

    snapshot.posts.forEach((raw) => {
      const post = restorePost(raw);
      if (!post) return;
      this.posts.append(post);
      this._addToIndexes(post);
    });

    (snapshot.archived || []).forEach((raw) => {
      const post = restorePost(raw);
      if (!post) return;
      post.status = 'ARCHIVED';
      post.archivedAt = post.archivedAt || new Date().toISOString();
      this.archived.append(post);
    });

    (snapshot.trash || []).forEach((raw) => {
      const post = restorePost(raw);
      if (!post) return;
      post.deletedAt = raw.deletedAt || new Date().toISOString();
      this.trash.push(post);
    });

    this.claims = (snapshot.claims || []).filter((claim) => {
      return claim && claim.id != null && claim.postId != null && claim.claimantId && claim.message;
    }).map((claim) => ({
      id: Number(claim.id),
      postId: Number(claim.postId),
      claimantId: String(claim.claimantId).slice(0, 64),
      message: String(claim.message).slice(0, 300),
      status: ['PENDING', 'APPROVED', 'REJECTED'].includes(claim.status) ? claim.status : 'PENDING',
      createdAt: claim.createdAt || new Date().toISOString(),
      decidedAt: claim.decidedAt || null,
    }));
    this.nextClaimId = Math.max(
      Number(snapshot.nextClaimId) || 1,
      this.claims.reduce((max, claim) => Math.max(max, claim.id), 0) + 1
    );

    this.comments = (snapshot.comments || []).filter((comment) => {
      return comment && comment.id != null && comment.postId != null && comment.authorId && comment.message;
    }).map((comment) => ({
      id: Number(comment.id),
      postId: Number(comment.postId),
      authorId: String(comment.authorId).slice(0, 64),
      message: String(comment.message).slice(0, 300),
      createdAt: comment.createdAt || new Date().toISOString(),
    }));
    this.nextCommentId = Math.max(
      Number(snapshot.nextCommentId) || 1,
      this.comments.reduce((max, comment) => Math.max(max, comment.id), 0) + 1
    );

    this.messages = (snapshot.messages || []).filter((message) => {
      return message && message.id != null && message.claimId != null && message.postId != null
        && message.senderId && message.message;
    }).map((message) => ({
      id: Number(message.id),
      claimId: Number(message.claimId),
      postId: Number(message.postId),
      senderId: String(message.senderId).slice(0, 64),
      message: String(message.message).slice(0, 500),
      createdAt: message.createdAt || new Date().toISOString(),
    }));
    this.nextMessageId = Math.max(
      Number(snapshot.nextMessageId) || 1,
      this.messages.reduce((max, message) => Math.max(max, message.id), 0) + 1
    );

    this.nextId = Math.max(Number(snapshot.nextId) || 1, maxId + 1);
    this.demoMode = !!snapshot.demoMode;
    this.myPostIds = new Set((snapshot.myPostIds || []).map(Number).filter((id) => seen[id]));

    this.posts.toArray().forEach((post) => {
      if (post.status === 'ACTIVE') this._findMatchesFor(post);
    });

    (snapshot.suggestions || []).forEach((saved) => {
      if (!saved || !saved.key) return;
      const existing = this.suggestions[saved.key];
      if (existing) {
        existing.status = saved.status || existing.status;
      } else if (saved.status === 'DISMISSED') {
        this.suggestions[saved.key] = saved;
      }
    });

    return true;
  }

  clearAll() {
    this.reset();
  }
}

global.LFStore = { LostFoundStore, STATUS, TYPE_LABEL };

})(typeof window !== 'undefined' ? window : globalThis);
