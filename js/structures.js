(function (global) {
'use strict';
/**
 * 手写数据结构：双向链表、FIFO 链式队列、链地址法哈希表。
 * 只使用 ES6 基础语法，方便浏览器直接运行。
 */

class ListNode {
  constructor(value) {
    this.value = value;
    this.prev = null;
    this.next = null;
  }
}

class DoublyLinkedList {
  constructor() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  append(value) {
    const node = new ListNode(value);
    if (!this.tail) {
      this.head = node;
      this.tail = node;
    } else {
      node.prev = this.tail;
      this.tail.next = node;
      this.tail = node;
    }
    this.size += 1;
    return node;
  }

  find(predicate) {
    let node = this.head;
    while (node) {
      if (predicate(node.value)) return node;
      node = node.next;
    }
    return null;
  }

  getById(id) {
    const node = this.find((item) => item && item.id === id);
    return node ? node.value : null;
  }

  removeNode(node) {
    if (!node) return false;
    if (node.prev) node.prev.next = node.next;
    else this.head = node.next;
    if (node.next) node.next.prev = node.prev;
    else this.tail = node.prev;
    node.prev = null;
    node.next = null;
    this.size = Math.max(0, this.size - 1);
    return true;
  }

  removeById(id) {
    const node = this.find((item) => item && item.id === id);
    return node ? this.removeNode(node) : false;
  }

  toArray() {
    const result = [];
    let node = this.head;
    while (node) {
      result.push(node.value);
      node = node.next;
    }
    return result;
  }

  clear() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  /**
   * 链表归并排序。compare(a, b) < 0 表示 a 排在 b 前面。
   * 只修改 next/prev 指针，不搬移整条记录。
   */
  sortBy(compare) {
    if (this.size < 2) return;
    this.head = this._mergeSort(this.head, compare);
    this._rebuildLinks();
  }

  _mergeSort(head, compare) {
    if (!head || !head.next) return head;
    const second = this._split(head);
    const left = this._mergeSort(head, compare);
    const right = this._mergeSort(second, compare);
    return this._merge(left, right, compare);
  }

  _split(head) {
    let slow = head;
    let fast = head.next;
    while (fast && fast.next) {
      slow = slow.next;
      fast = fast.next.next;
    }
    const second = slow.next;
    slow.next = null;
    if (second) second.prev = null;
    return second;
  }

  _merge(left, right, compare) {
    const dummy = new ListNode(null);
    let tail = dummy;
    while (left && right) {
      if (compare(left.value, right.value) <= 0) {
        tail.next = left;
        left.prev = tail;
        left = left.next;
      } else {
        tail.next = right;
        right.prev = tail;
        right = right.next;
      }
      tail = tail.next;
    }
    const rest = left || right;
    tail.next = rest;
    if (rest) rest.prev = tail;
    return dummy.next;
  }

  _rebuildLinks() {
    let node = this.head;
    let prev = null;
    let tail = null;
    let count = 0;
    while (node) {
      node.prev = prev;
      prev = node;
      tail = node;
      count += 1;
      node = node.next;
    }
    this.tail = tail;
    this.size = count;
    if (this.head) this.head.prev = null;
  }
}

class QueueNode {
  constructor(value) {
    this.value = value;
    this.next = null;
  }
}

class LinkedQueue {
  constructor() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  enqueue(value) {
    const node = new QueueNode(value);
    if (!this.tail) {
      this.head = node;
      this.tail = node;
    } else {
      this.tail.next = node;
      this.tail = node;
    }
    this.size += 1;
  }

  dequeue() {
    if (!this.head) return null;
    const node = this.head;
    this.head = node.next;
    if (!this.head) this.tail = null;
    node.next = null;
    this.size -= 1;
    return node.value;
  }

  peek() {
    return this.head ? this.head.value : null;
  }

  toArray() {
    const result = [];
    let node = this.head;
    while (node) {
      result.push(node.value);
      node = node.next;
    }
    return result;
  }

  clear() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }
}

class IndexEntry {
  constructor(key, postId) {
    this.key = key;
    this.ids = [postId];
    this.next = null;
  }
}

class HashIndex {
  constructor(capacity = 17) {
    this._capacities = [17, 37, 79, 163, 331, 673, 1361, 2729, 5471, 10949];
    this._capacity = this._pickCapacity(capacity);
    this._buckets = new Array(this._capacity).fill(null);
    this._keyCount = 0;
    this._valueCount = 0;
    this._collisions = 0;
  }

  get capacity() {
    return this._capacity;
  }

  get keyCount() {
    return this._keyCount;
  }

  get valueCount() {
    return this._valueCount;
  }

  get loadFactor() {
    return this._capacity ? this._keyCount / this._capacity : 0;
  }

  _pickCapacity(requested) {
    for (let i = 0; i < this._capacities.length; i += 1) {
      if (this._capacities[i] >= Math.max(1, requested)) return this._capacities[i];
    }
    return this._capacities[this._capacities.length - 1];
  }

  _hash(key) {
    let hash = 2166136261;
    for (let i = 0; i < key.length; i += 1) {
      const code = key.charCodeAt(i);
      hash ^= code & 0xff;
      hash = Math.imul(hash, 16777619) >>> 0;
      hash ^= (code >> 8) & 0xff;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash >>> 0;
  }

  _bucketIndex(key) {
    return this._hash(key) % this._capacity;
  }

  _find(bucket, key) {
    let prev = null;
    let entry = bucket;
    while (entry) {
      if (entry.key === key) return { prev, entry };
      prev = entry;
      entry = entry.next;
    }
    return { prev, entry: null };
  }

  add(key, postId) {
    if (!key) return;
    const index = this._bucketIndex(key);
    const found = this._find(this._buckets[index], key);
    if (!found.entry) {
      if (this._buckets[index]) this._collisions += 1;
      const entry = new IndexEntry(key, postId);
      entry.next = this._buckets[index];
      this._buckets[index] = entry;
      this._keyCount += 1;
      this._valueCount += 1;
    } else if (found.entry.ids.indexOf(postId) === -1) {
      found.entry.ids.push(postId);
      this._valueCount += 1;
    }
    if (this.loadFactor > 0.75) this._resize();
  }

  remove(key, postId) {
    const index = this._bucketIndex(key);
    const found = this._find(this._buckets[index], key);
    if (!found.entry) return false;
    const position = found.entry.ids.indexOf(postId);
    if (position === -1) return false;
    found.entry.ids.splice(position, 1);
    this._valueCount -= 1;
    if (!found.entry.ids.length) {
      if (found.prev) found.prev.next = found.entry.next;
      else this._buckets[index] = found.entry.next;
      found.entry.next = null;
      this._keyCount -= 1;
    }
    return true;
  }

  removePost(postId) {
    for (let index = 0; index < this._buckets.length; index += 1) {
      let prev = null;
      let entry = this._buckets[index];
      while (entry) {
        const next = entry.next;
        const position = entry.ids.indexOf(postId);
        if (position !== -1) {
          entry.ids.splice(position, 1);
          this._valueCount -= 1;
          if (!entry.ids.length) {
            if (prev) prev.next = entry.next;
            else this._buckets[index] = entry.next;
            entry.next = null;
            this._keyCount -= 1;
          } else {
            prev = entry;
          }
        } else {
          prev = entry;
        }
        entry = next;
      }
    }
  }

  get(key) {
    const found = this._find(this._buckets[this._bucketIndex(key)], key);
    return found.entry ? found.entry.ids.slice() : [];
  }

  keys() {
    const result = [];
    for (let i = 0; i < this._buckets.length; i += 1) {
      let entry = this._buckets[i];
      while (entry) {
        result.push(entry.key);
        entry = entry.next;
      }
    }
    return result;
  }

  items() {
    const result = [];
    for (let i = 0; i < this._buckets.length; i += 1) {
      let entry = this._buckets[i];
      while (entry) {
        result.push({ key: entry.key, ids: entry.ids.slice() });
        entry = entry.next;
      }
    }
    return result;
  }

  bucketLengths() {
    const result = [];
    for (let i = 0; i < this._buckets.length; i += 1) {
      let count = 0;
      let entry = this._buckets[i];
      while (entry) {
        count += 1;
        entry = entry.next;
      }
      result.push(count);
    }
    return result;
  }

  stats() {
    const lengths = this.bucketLengths();
    let used = 0;
    let longest = 0;
    for (let i = 0; i < lengths.length; i += 1) {
      if (lengths[i] > 0) used += 1;
      if (lengths[i] > longest) longest = lengths[i];
    }
    return {
      capacity: this._capacity,
      usedBuckets: used,
      keys: this._keyCount,
      values: this._valueCount,
      loadFactor: Number(this.loadFactor.toFixed(3)),
      collisions: this._collisions,
      longestChain: longest,
    };
  }

  _resize() {
    const current = this._capacity;
    if (current === this._capacities[this._capacities.length - 1]) return;
    let next = current;
    for (let i = 0; i < this._capacities.length; i += 1) {
      if (this._capacities[i] > current) {
        next = this._capacities[i];
        break;
      }
    }
    const entries = [];
    for (let i = 0; i < this._buckets.length; i += 1) {
      let entry = this._buckets[i];
      while (entry) {
        const nextEntry = entry.next;
        entry.next = null;
        entries.push(entry);
        entry = nextEntry;
      }
    }
    this._capacity = next;
    this._buckets = new Array(next).fill(null);
    this._keyCount = 0;
    this._valueCount = 0;
    this._collisions = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const index = this._hash(entry.key) % next;
      if (this._buckets[index]) this._collisions += 1;
      entry.next = this._buckets[index];
      this._buckets[index] = entry;
      this._keyCount += 1;
      this._valueCount += entry.ids.length;
    }
  }

  clear() {
    this._buckets = new Array(this._capacity).fill(null);
    this._keyCount = 0;
    this._valueCount = 0;
    this._collisions = 0;
  }
}


global.LFStructures = { DoublyLinkedList, LinkedQueue, HashIndex };

})(typeof window !== 'undefined' ? window : globalThis);
