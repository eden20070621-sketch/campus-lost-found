const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const { LostFoundStore, seedDemo } = require('./server-core');

const ROOT = __dirname;
const DEFAULT_DATA_FILE = path.join(ROOT, 'data', 'store.json');
const LEGACY_DATA_FILE = path.join(ROOT, 'data', 'posts.json');
const MAX_BODY = 1024 * 1024;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function backupBroken(file) {
  try {
    const backup = `${file}.broken-${Date.now()}`;
    fs.renameSync(file, backup);
    console.warn(`数据文件损坏，已备份到 ${backup}`);
  } catch (error) {
    console.warn('数据文件损坏，备份失败：', error.message);
  }
}

function loadStore(dataFile) {
  const store = new LostFoundStore();
  let source = dataFile;
  if (!fs.existsSync(source) && dataFile === DEFAULT_DATA_FILE && fs.existsSync(LEGACY_DATA_FILE)) {
    source = LEGACY_DATA_FILE;
  }
  if (!fs.existsSync(source)) return { store, migrated: false };

  try {
    const snapshot = readJsonFile(source);
    const ok = store.restore(snapshot);
    if (!ok) throw new Error('快照结构不合法');
    return { store, migrated: source !== dataFile };
  } catch (error) {
    console.warn(`读取数据失败：${error.message}`);
    backupBroken(source);
    return { store, migrated: false };
  }
}

function saveStore(dataFile, store) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const temporary = `${dataFile}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(store.serialize(), null, 2), 'utf8');
  fs.renameSync(temporary, dataFile);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Client-Id, X-Admin-Token',
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求内容太大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(Object.assign(new Error('请求格式不是合法 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function readBinary(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('图片超过 5MB 限制'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function cleanText(value, maxLength) {
  return String(value == null ? '' : value).trim().slice(0, maxLength);
}

function validatePost(data) {
  const type = data.type === 'FOUND' ? 'FOUND' : 'LOST';
  const itemName = cleanText(data.itemName, 30);
  const location = cleanText(data.location, 40);
  const contact = cleanText(data.contact, 40);
  const description = cleanText(data.description, 200);
  const rawImages = Array.isArray(data.images) ? data.images : (data.image ? [data.image] : []);
  if (rawImages.length > 3) return { error: '最多上传 3 张图片' };
  const images = rawImages.map((item) => cleanText(item, 200)).filter(Boolean);

  if (!itemName) return { error: '请填写物品名称' };
  if (!location) return { error: '请填写地点' };
  if (!contact) return { error: '请填写联系方式' };
  for (const image of images) {
    if (!/^\/uploads\/[A-Za-z0-9_.-]+\.(jpg|jpeg|png|gif|webp)$/.test(image)) {
      return { error: '图片地址不正确' };
    }
  }

  const eventDate = data.eventTime ? new Date(data.eventTime) : new Date();
  if (Number.isNaN(eventDate.getTime())) return { error: '时间格式不正确' };
  if (eventDate.getTime() > Date.now() + 2 * 60 * 60 * 1000) {
    return { error: '事件时间不能晚于现在' };
  }
  return { value: { type, itemName, location, contact, description, images, image: images[0] || null, eventTime: eventDate.toISOString() } };
}

function getClientId(req) {
  const raw = String(req.headers['x-client-id'] || '');
  return /^[A-Za-z0-9_-]{8,64}$/.test(raw) ? raw : null;
}

function isAdmin(req) {
  return String(req.headers['x-admin-token'] || '') === ADMIN_PASSWORD;
}

function maskContact(contact) {
  const value = String(contact || '');
  if (value.length <= 4) return '****';
  return `${value.slice(0, 3)}****${value.slice(-2)}`;
}

function decorate(post, clientId, admin, approved) {
  const mine = !!(clientId && post.ownerId && post.ownerId === clientId);
  const result = Object.assign({}, post, {
    isMine: mine,
    contactMasked: maskContact(post.contact),
    contactVisible: !!(mine || admin || approved),
  });
  if (!mine && !admin && !approved) delete result.contact;
  return result;
}

function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return '.png';
  if (buffer.slice(0, 6).toString('ascii') === 'GIF87a' || buffer.slice(0, 6).toString('ascii') === 'GIF89a') return '.gif';
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

function imagesOf(post) {
  if (!post) return [];
  if (Array.isArray(post.images) && post.images.length) return post.images;
  return post.image ? [post.image] : [];
}

function removeUploadIfUnused(store, image, uploadsDir) {
  if (!image || !/^\/uploads\//.test(image)) return;
  const all = store.posts.toArray().concat(store.archived.toArray(), store.trash);
  if (all.some((post) => imagesOf(post).includes(image))) return;
  const filename = path.basename(image);
  const filePath = path.join(uploadsDir, filename);
  try {
    if (filePath.startsWith(`${uploadsDir}${path.sep}`) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (error) {
    console.warn('删除图片失败：', error.message);
  }
}

function uploadExists(image, uploadsDir) {
  if (!image) return true;
  return fs.existsSync(path.join(uploadsDir, path.basename(image)));
}

function uploadsExist(images, uploadsDir) {
  const list = Array.isArray(images) ? images : (images ? [images] : []);
  return list.every((image) => uploadExists(image, uploadsDir));
}

function isOwner(post, clientId) {
  return !!(clientId && post && post.ownerId && post.ownerId === clientId);
}

function serveStatic(req, res, pathname, uploadsDir) {
  const relative = pathname === '/' ? '/index.html' : pathname;
  if (relative === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  let filePath;
  if (relative.startsWith('/uploads/')) {
    let uploadedName;
    try {
      uploadedName = decodeURIComponent(relative.slice('/uploads/'.length));
    } catch (error) {
      sendJson(res, 400, { error: '路径格式不正确' });
      return;
    }
    if (!/^[A-Za-z0-9_.-]+$/.test(uploadedName)) {
      sendJson(res, 400, { error: '图片地址不正确' });
      return;
    }
    filePath = path.join(uploadsDir, uploadedName);
  } else {
    const allowed = relative === '/index.html'
      || relative.startsWith('/css/')
      || relative.startsWith('/js/')
      || relative.startsWith('/assets/');
    if (!allowed) {
      sendJson(res, 404, { error: '页面不存在' });
      return;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(relative);
    } catch (error) {
      sendJson(res, 400, { error: '路径格式不正确' });
      return;
    }
    filePath = path.resolve(ROOT, `.${decoded}`);
    if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
      sendJson(res, 403, { error: '禁止访问' });
      return;
    }
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendJson(res, 404, { error: '文件不存在' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': content.length,
      'Cache-Control': relative.startsWith('/uploads/') ? 'public, max-age=86400' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  });
}

function createServer(options) {
  const opts = options || {};
  const dataFile = opts.dataFile || process.env.DATA_FILE || DEFAULT_DATA_FILE;
  const uploadsDir = path.join(path.dirname(dataFile), 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const loaded = loadStore(dataFile);
  const store = loaded.store;

  const save = () => saveStore(dataFile, store);

  const purgeTrash = () => {
    const removed = store.purgeTrash(7);
    if (!removed.length) return;
    removed.forEach((post) => {
      imagesOf(post).forEach((image) => removeUploadIfUnused(store, image, uploadsDir));
    });
    save();
  };
  purgeTrash();

  const autoArchive = () => {
    const archived = store.archiveExpired(30);
    if (archived.length) save();
  };
  autoArchive();
  const archiveTimer = setInterval(autoArchive, 60 * 60 * 1000);
  if (archiveTimer.unref) archiveTimer.unref();

  const state = (clientId, admin) => {
    purgeTrash();
    const ownerById = {};
    store.posts.toArray().forEach((post) => { ownerById[post.id] = post.ownerId; });
    store.archived.toArray().forEach((post) => { ownerById[post.id] = post.ownerId; });
    store.trash.forEach((post) => { ownerById[post.id] = post.ownerId; });
    const posts = store.listPosts({ sortBy: 'postedAt' }).map((post) => {
      return decorate(post, clientId, admin, store.hasApprovedClaim(post.id, clientId));
    });
    const archived = store.archivedPosts().map((post) => decorate(post, clientId, admin, false));
    const trash = store.getTrash()
      .filter((post) => admin || (clientId && post.ownerId === clientId))
      .map((post) => decorate(post, clientId, admin, false));
    const claims = store.claims.filter((claim) => {
      return admin || claim.claimantId === clientId || (clientId && ownerById[claim.postId] === clientId);
    });
    const visibleClaimIds = new Set(claims.map((claim) => claim.id));
    const messages = store.messages.filter((message) => visibleClaimIds.has(message.claimId));
    const stats = store.stats();
    stats.myCount = posts.filter((post) => post.isMine).length;
    return {
      posts,
      archived,
      trash,
      claims,
      comments: store.comments,
      messages,
      matches: store.pendingSuggestions(),
      stats,
      admin: !!admin,
      serverTime: new Date().toISOString(),
    };
  };

  const server = http.createServer(async (req, res) => {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch (error) {
      sendJson(res, 400, { error: '请求地址不正确' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Client-Id, X-Admin-Token',
      });
      res.end();
      return;
    }

    const clientId = getClientId(req);
    const admin = isAdmin(req);

    if (pathname === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, posts: store.posts.size, archived: store.archived.size });
      return;
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      sendJson(res, 200, state(clientId, admin));
      return;
    }

    if (pathname === '/api/search' && req.method === 'GET') {
      const query = String(new URL(req.url, 'http://localhost').searchParams.get('q') || '').trim();
      const posts = query ? store.search(query).map((post) => decorate(post, clientId, admin)) : [];
      sendJson(res, 200, { posts, total: posts.length });
      return;
    }

    if (pathname === '/api/admin/verify' && req.method === 'POST') {
      sendJson(res, admin ? 200 : 401, admin ? { ok: true } : { error: '管理员密码不正确' });
      return;
    }

    if (pathname === '/api/export' && req.method === 'GET') {
      if (!admin) {
        sendJson(res, 403, { error: '需要管理员权限' });
        return;
      }
      sendJson(res, 200, store.serialize());
      return;
    }

    if (pathname === '/api/import' && req.method === 'POST') {
      if (!admin) {
        sendJson(res, 403, { error: '需要管理员权限' });
        return;
      }
      try {
        const body = await readJson(req);
        if (!store.restore(body)) {
          sendJson(res, 400, { error: '导入文件格式不正确' });
          return;
        }
        save();
        sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      } catch (error) {
        sendJson(res, error.status || 400, { error: error.message || '导入失败' });
      }
      return;
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      if (!clientId) {
        sendJson(res, 400, { error: '缺少客户端标识' });
        return;
      }
      try {
        const buffer = await readBinary(req, 5 * 1024 * 1024);
        if (!buffer.length) {
          sendJson(res, 400, { error: '图片内容为空' });
          return;
        }
        const extension = detectImageType(buffer);
        if (!extension) {
          sendJson(res, 400, { error: '只支持 JPG、PNG、WebP、GIF 图片' });
          return;
        }
        const filename = `${crypto.randomUUID()}${extension}`;
        fs.mkdirSync(uploadsDir, { recursive: true });
        fs.writeFileSync(path.join(uploadsDir, filename), buffer);
        sendJson(res, 201, { url: `/uploads/${filename}` });
      } catch (error) {
        sendJson(res, error.status || 500, { error: error.message || '图片上传失败' });
      }
      return;
    }

    if (pathname === '/api/posts' && req.method === 'POST') {
      try {
        const body = await readJson(req);
        const checked = validatePost(body);
        if (checked.error) {
          sendJson(res, 400, { error: checked.error });
          return;
        }
        if (!uploadsExist(checked.value.images, uploadsDir)) {
          sendJson(res, 400, { error: '图片文件不存在，请重新上传图片' });
          return;
        }
        if (clientId) {
          const duplicate = store.posts.toArray().find((post) => {
            return post.ownerId === clientId
              && post.status === 'ACTIVE'
              && post.type === checked.value.type
              && post.itemName === checked.value.itemName
              && post.location === checked.value.location
              && Date.now() - new Date(post.postedAt).getTime() < 10 * 60 * 1000;
          });
          if (duplicate) {
            sendJson(res, 409, { error: '你刚才已经发过一条相同的信息，请勿重复发布' });
            return;
          }
        }
        const result = store.addPost({
          ...checked.value,
          ownerId: clientId,
        }, { isMine: false });
        save();
        sendJson(res, 201, {
          post: decorate(result.post, clientId, admin),
          matches: result.matches,
          total: store.posts.size,
        });
      } catch (error) {
        sendJson(res, error.status || 500, { error: error.message || '发布失败' });
      }
      return;
    }

    let match = pathname.match(/^\/api\/posts\/(\d+)\/contact$/);
    if (match && req.method === 'GET') {
      const post = store.getPost(Number(match[1]));
      if (!post) {
        sendJson(res, 404, { error: '信息不存在' });
        return;
      }
      const allowed = isOwner(post, clientId)
        || admin
        || !post.ownerId
        || store.hasApprovedClaim(post.id, clientId);
      if (!allowed) {
        sendJson(res, 403, { error: '请先提交认领申请，等待发布者同意后查看联系方式' });
        return;
      }
      sendJson(res, 200, { contact: post.contact });
      return;
    }

    match = pathname.match(/^\/api\/posts\/(\d+)\/claims$/);
    if (match && req.method === 'POST') {
      try {
        const body = await readJson(req);
        const claim = store.addClaim(Number(match[1]), clientId, body.message);
        save();
        sendJson(res, 201, { ok: true, claim, state: state(clientId, admin) });
      } catch (error) {
        sendJson(res, error.status || 400, { error: error.message || '申请失败' });
      }
      return;
    }

    match = pathname.match(/^\/api\/posts\/(\d+)\/comments$/);
    if (match && req.method === 'POST') {
      try {
        const body = await readJson(req);
        const comment = store.addComment(Number(match[1]), clientId, body.message);
        save();
        sendJson(res, 201, { ok: true, comment, state: state(clientId, admin) });
      } catch (error) {
        sendJson(res, error.status || 400, { error: error.message || '评论失败' });
      }
      return;
    }

    match = pathname.match(/^\/api\/claims\/(\d+)\/messages$/);
    if (match && req.method === 'POST') {
      try {
        const body = await readJson(req);
        const message = store.addMessage(Number(match[1]), clientId, body.message);
        save();
        sendJson(res, 201, { ok: true, message, state: state(clientId, admin) });
      } catch (error) {
        sendJson(res, error.status || 400, { error: error.message || '发送失败' });
      }
      return;
    }

    match = pathname.match(/^\/api\/claims\/(\d+)\/(approve|reject)$/);
    if (match && req.method === 'POST') {
      const claim = store.getClaim(Number(match[1]));
      if (!claim) {
        sendJson(res, 404, { error: '认领申请不存在' });
        return;
      }
      const post = store.getPost(claim.postId);
      if (!post) {
        sendJson(res, 404, { error: '对应信息不存在' });
        return;
      }
      if (!isOwner(post, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以处理认领申请' });
        return;
      }
      const changed = match[2] === 'approve' ? store.approveClaim(claim.id) : store.rejectClaim(claim.id);
      if (!changed) {
        sendJson(res, 409, { error: '这条申请已经处理过了' });
        return;
      }
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    match = pathname.match(/^\/api\/posts\/(\d+)\/unmatch$/);
    if (match && req.method === 'POST') {
      const post = store.getPost(Number(match[1]));
      if (!post) {
        sendJson(res, 404, { error: '信息不存在' });
        return;
      }
      if (!isOwner(post, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以取消配对' });
        return;
      }
      if (!store.cancelMatch(post.id)) {
        sendJson(res, 409, { error: '这条信息当前没有配对' });
        return;
      }
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    match = pathname.match(/^\/api\/posts\/(\d+)\/restore$/);
    if (match && req.method === 'POST') {
      const archived = store.archived.getById(Number(match[1]));
      if (!archived) {
        sendJson(res, 404, { error: '归档信息不存在' });
        return;
      }
      if (!isOwner(archived, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以恢复归档' });
        return;
      }
      store.restoreArchived(archived.id);
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    match = pathname.match(/^\/api\/trash\/(\d+)\/restore$/);
    if (match && req.method === 'POST') {
      const trashed = store.trash.find((post) => post.id === Number(match[1]));
      if (!trashed) {
        sendJson(res, 404, { error: '回收站信息不存在' });
        return;
      }
      if (!isOwner(trashed, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以恢复这条信息' });
        return;
      }
      store.restoreTrash(trashed.id);
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    match = pathname.match(/^\/api\/posts\/(\d+)\/resolve$/);
    if (match && req.method === 'POST') {
      const post = store.getPost(Number(match[1]));
      if (!post) {
        sendJson(res, 404, { error: '信息不存在' });
        return;
      }
      if (!isOwner(post, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以操作这条信息' });
        return;
      }
      store.resolvePost(post.id);
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    match = pathname.match(/^\/api\/posts\/(\d+)$/);
    if (match && req.method === 'PATCH') {
      const post = store.getPost(Number(match[1]));
      if (!post) {
        sendJson(res, 404, { error: '信息不存在' });
        return;
      }
      if (!isOwner(post, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以修改这条信息' });
        return;
      }
      if (post.status !== 'ACTIVE') {
        sendJson(res, 409, { error: '只有待处理的信息可以修改' });
        return;
      }
      try {
        const body = await readJson(req);
        const checked = validatePost(body);
        if (checked.error) {
          sendJson(res, 400, { error: checked.error });
          return;
        }
        if (!uploadsExist(checked.value.images, uploadsDir)) {
          sendJson(res, 400, { error: '图片文件不存在，请重新上传图片' });
          return;
        }
        const oldImages = imagesOf(post);
        const matches = store.updatePost(post.id, checked.value);
        if (!matches) {
          sendJson(res, 409, { error: '这条信息当前不能修改' });
          return;
        }
        oldImages.forEach((image) => {
          if (!checked.value.images.includes(image)) removeUploadIfUnused(store, image, uploadsDir);
        });
        save();
        sendJson(res, 200, { ok: true, matches, state: state(clientId, admin) });
      } catch (error) {
        sendJson(res, error.status || 500, { error: error.message || '修改失败' });
      }
      return;
    }

    if (match && req.method === 'DELETE') {
      const post = store.getPost(Number(match[1]));
      if (!post) {
        sendJson(res, 404, { error: '信息不存在' });
        return;
      }
      if (!isOwner(post, clientId) && !admin) {
        sendJson(res, 403, { error: '只有发布者可以删除这条信息' });
        return;
      }
      const oldImages = imagesOf(post);
      if (!store.deletePost(post.id)) {
        sendJson(res, 409, { error: '这条信息当前不能删除' });
        return;
      }
      oldImages.forEach((image) => removeUploadIfUnused(store, image, uploadsDir));
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    match = pathname.match(/^\/api\/matches\/(\d+)-(\d+)\/(confirm|dismiss)$/);
    if (match && req.method === 'POST') {
      const lostId = Number(match[1]);
      const foundId = Number(match[2]);
      const action = match[3];
      const lost = store.getPost(lostId);
      const found = store.getPost(foundId);
      if (!lost || !found) {
        sendJson(res, 404, { error: '配对信息不存在' });
        return;
      }
      if (!isOwner(lost, clientId) && !isOwner(found, clientId) && !admin
        && (lost.ownerId || found.ownerId)) {
        sendJson(res, 403, { error: '只有信息发布者可以处理这条建议' });
        return;
      }
      if (action === 'confirm') {
        if (!store.confirmMatch(lostId, foundId)) {
          sendJson(res, 409, { error: '这条建议已经处理过了' });
          return;
        }
      } else if (!store.dismissSuggestion(lostId, foundId)) {
        sendJson(res, 409, { error: '这条建议已经处理过了' });
        return;
      }
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    if (pathname === '/api/archive' && req.method === 'POST') {
      if (!admin) {
        sendJson(res, 403, { error: '需要管理员权限' });
        return;
      }
      try {
        const body = await readJson(req);
        const days = Number(body.days) || 30;
        if (days < 1 || days > 3650) {
          sendJson(res, 400, { error: '归档天数必须在 1 到 3650 之间' });
          return;
        }
        const archived = store.archiveExpired(days);
        save();
        sendJson(res, 200, { archived: archived.length, state: state(clientId, admin) });
      } catch (error) {
        sendJson(res, error.status || 500, { error: error.message || '归档失败' });
      }
      return;
    }

    if (pathname === '/api/demo' && req.method === 'POST') {
      if (!admin) {
        sendJson(res, 403, { error: '需要管理员权限' });
        return;
      }
      if (store.posts.size || store.archived.size) {
        sendJson(res, 409, { error: '当前已有数据，不能载入演示数据' });
        return;
      }
      seedDemo(store);
      if (clientId) {
        store.posts.toArray().forEach((post) => {
          post.ownerId = clientId;
        });
      }
      save();
      sendJson(res, 200, { ok: true, state: state(clientId, admin) });
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, pathname, uploadsDir);
      return;
    }

    sendJson(res, 405, { error: '不支持的请求方式' });
  });

  server.dataFile = dataFile;
  server.store = store;
  return server;
}

function localAddresses() {
  const result = [];
  const interfaces = os.networkInterfaces();
  Object.keys(interfaces).forEach((name) => {
    (interfaces[name] || []).forEach((item) => {
      if (item.family === 'IPv4' && !item.internal) result.push(item.address);
    });
  });
  return result;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8000;
  const host = process.env.HOST || '0.0.0.0';
  const dataFile = process.env.DATA_FILE || DEFAULT_DATA_FILE;
  const server = createServer({ dataFile });
  server.listen(port, host, () => {
    console.log(`校园寻物服务已启动：http://127.0.0.1:${port}/`);
    localAddresses().forEach((address) => {
      console.log(`局域网访问：http://${address}:${port}/`);
    });
    console.log(`数据文件：${dataFile}`);
  });
}

module.exports = {
  createServer,
  loadStore,
  saveStore,
  validatePost,
  localAddresses,
  DEFAULT_DATA_FILE,
};
