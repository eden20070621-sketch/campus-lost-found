(function () {
  'use strict';

  const fmt = window.LFFormat;
  const CLIENT_KEY = 'lf_client_id';
  const ADMIN_KEY = 'lf_admin_token';
  const READ_KEY = 'lf_read_notifications';
  const LEGACY_KEY = 'campus-lost-found:v1';

  const state = {
    view: 'home',
    posts: [],
    archived: [],
    trash: [],
    claims: [],
    comments: [],
    messages: [],
    matches: [],
    notifications: [],
    stats: {},
    query: '',
    filterType: 'ALL',
    filterStatus: 'ALL',
    sortBy: 'postedAt',
    location: 'ALL',
    selectedId: null,
    returnView: 'home',
    editingId: null,
    admin: false,
    adminToken: '',
    searchResults: null,
    images: [],
    pendingImages: [],
    imageUploading: false,
    homeLimit: 12,
    browseLimit: 12,
  };

  const form = document.getElementById('post-form');
  const formMessage = document.getElementById('form-message');
  const itemInput = document.getElementById('item-name');
  const locationInput = document.getElementById('location');
  const timeInput = document.getElementById('event-time');
  const contactInput = document.getElementById('contact');
  const descriptionInput = document.getElementById('description');
  const charCount = document.getElementById('char-count');
  const submitButton = form.querySelector('.submit-button');
  const submitLabel = submitButton.querySelector('span');
  const toast = document.getElementById('toast');
  const storageStatus = document.getElementById('storage-status');
  const refreshButton = document.getElementById('refresh-posts');
  const detailPage = document.getElementById('detail-page');
  const publishHeading = document.getElementById('publish-heading');
  const cancelEditButton = document.getElementById('cancel-edit');
  const archiveButton = document.getElementById('archive-button');
  const adminPanel = document.getElementById('admin-panel');
  const importFile = document.getElementById('import-file');
  const identityPanel = document.getElementById('identity-panel');
  const trashList = document.getElementById('trash-list');
  const trashCount = document.getElementById('trash-count');
  const trashEmpty = document.getElementById('trash-empty');
  const messageList = document.getElementById('message-list');
  const messageEmpty = document.getElementById('message-empty');
  const messageBadge = document.getElementById('nav-message-count');
  const markAllRead = document.getElementById('mark-all-read');
  const homeLoadMoreWrap = document.getElementById('home-load-more-wrap');
  const browseLoadMoreWrap = document.getElementById('browse-load-more-wrap');
  const imageInput = document.getElementById('image-input');
  const imagePreviewList = document.getElementById('image-preview-list');
  const imagePickButton = document.getElementById('image-pick-button');

  const ICONS = {
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s6-5.2 6-11a6 6 0 1 0-12 0c0 5.8 6 11 6 11Z"/><circle cx="12" cy="10" r="2.2"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v4.5l3 1.8"/></svg>',
  };

  function getClientId() {
    try {
      let id = window.localStorage.getItem(CLIENT_KEY);
      if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
        id = `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        window.localStorage.setItem(CLIENT_KEY, id);
      }
      return id;
    } catch (error) {
      return `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
  }

  const clientId = getClientId();

  function getAdminToken() {
    try {
      return window.localStorage.getItem(ADMIN_KEY) || '';
    } catch (error) {
      return '';
    }
  }

  state.adminToken = getAdminToken();

  function getReadNotificationIds() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(READ_KEY) || '[]');
      return new Set(Array.isArray(saved) ? saved : []);
    } catch (error) {
      return new Set();
    }
  }

  state.readNotificationIds = getReadNotificationIds();

  function saveReadNotificationIds() {
    try {
      window.localStorage.setItem(READ_KEY, JSON.stringify(Array.from(state.readNotificationIds)));
    } catch (error) {
      // ignore
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function localDateTimeValue(date) {
    const pad = (number) => (number < 10 ? `0${number}` : String(number));
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function resetTime() {
    timeInput.value = localDateTimeValue(new Date());
  }

  function showToast(message, type) {
    toast.textContent = message;
    toast.className = `toast show${type === 'error' ? ' error' : ''}`;
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => {
      toast.className = 'toast';
    }, 2600);
  }

  function showFormMessage(message, type) {
    formMessage.textContent = message;
    formMessage.className = `form-message show ${type}`;
  }

  function clearFormMessage() {
    formMessage.textContent = '';
    formMessage.className = 'form-message';
  }

  async function api(path, options) {
    const config = Object.assign({ cache: 'no-store' }, options || {});
    config.headers = Object.assign({ 'X-Client-Id': clientId }, config.headers || {});
    if (state.adminToken && !config.headers['X-Admin-Token']) {
      config.headers['X-Admin-Token'] = state.adminToken;
    }
    if (config.body) config.headers['Content-Type'] = 'application/json';
    const response = await window.fetch(path, config);
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }
    if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
    return data;
  }

  async function migrateLegacyPosts(posts) {
    if (posts.length) return 0;
    let snapshot = null;
    try {
      const raw = window.localStorage.getItem(LEGACY_KEY);
      if (!raw) return 0;
      snapshot = JSON.parse(raw);
    } catch (error) {
      return 0;
    }
    const localPosts = snapshot && Array.isArray(snapshot.posts) ? snapshot.posts : [];
    if (!localPosts.length) return 0;
    let migrated = 0;
    for (let index = 0; index < localPosts.length && index < 50; index += 1) {
      const post = localPosts[index];
      try {
        await api('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            type: post.type,
            itemName: post.itemName,
            location: post.location,
            eventTime: post.eventTime,
            contact: post.contact,
            description: post.description,
          }),
        });
        migrated += 1;
      } catch (error) {
        // 单条失败时保留旧快照，避免数据被误删。
      }
    }
    if (migrated) {
      try {
        window.localStorage.removeItem(LEGACY_KEY);
      } catch (error) {
        // ignore
      }
    }
    return migrated;
  }

  async function loadState(options) {
    const opts = options || {};
    if (!opts.quiet) storageStatus.textContent = '连接中…';
    try {
      let data = await api('/api/state');
      const migrated = await migrateLegacyPosts(data.posts || []);
      if (migrated) data = await api('/api/state');
      applyState(data);
      storageStatus.textContent = '已连接 · 多人共享';
      if (migrated && !opts.quiet) showToast(`已迁移 ${migrated} 条本地记录到服务器`);
      return true;
    } catch (error) {
      storageStatus.textContent = '服务器未连接';
      if (!opts.quiet) showToast('连接服务器失败，请确认服务已启动', 'error');
      return false;
    }
  }

  function applyState(data) {
    state.posts = data.posts || [];
    state.archived = data.archived || [];
    state.trash = data.trash || [];
    state.claims = data.claims || [];
    state.comments = data.comments || [];
    state.messages = data.messages || [];
    state.matches = data.matches || [];
    state.stats = data.stats || {};
    state.admin = !!data.admin;
    if (!state.admin && state.adminToken) {
      state.adminToken = '';
      try {
        window.localStorage.removeItem(ADMIN_KEY);
      } catch (error) {
        // ignore
      }
    }
    if (state.location !== 'ALL' && !state.posts.some((post) => post.location === state.location)) {
      state.location = 'ALL';
    }
    if (state.query) state.searchResults = null;
    renderAll();
    if (state.query) runSearch(state.query, { silent: true });
  }

  function postCard(post) {
    const mine = post.isMine ? '<span class="post-badge">我的</span>' : '';
    const footTime = post.isArchived
      ? `归档 ${escapeHtml(fmt.relativeTime(post.archivedAt))}`
      : escapeHtml(fmt.relativeTime(post.postedAt));
    const postImages = Array.isArray(post.images) && post.images.length
      ? post.images
      : (post.image ? [post.image] : []);
    const cover = postImages.length
      ? `<img class="post-cover" src="${escapeHtml(postImages[0])}" alt="${escapeHtml(post.itemName)}" loading="lazy" />`
      : `<div class="post-cover post-cover-fallback ${fmt.typeClass(post.type)}">
          <span class="cover-symbol">${post.type === 'FOUND' ? '拾' : '寻'}</span>
          <span class="cover-word">${post.type === 'FOUND' ? 'FOUND' : 'LOST'}</span>
        </div>`;
    return `
      <article class="post-card ${post.isMine ? 'is-mine' : ''}" data-post-id="${post.id}">
        <div class="post-cover-wrap">
          ${cover}
          <span class="post-type-float type-${fmt.typeClass(post.type)}">${fmt.typeLabel(post.type)}</span>
        </div>
        <div class="post-body">
          <div class="post-title-row">
            <h3 class="post-title">${escapeHtml(post.itemName)}</h3>${mine}
          </div>
          <div class="post-meta">
            <span class="meta-item">${ICONS.pin}<span>${escapeHtml(post.location)}</span></span>
          </div>
          <div class="post-bottom">
            <span class="post-time">${footTime}</span>
            <span class="post-status">${escapeHtml(fmt.statusLabel(post.status))}</span>
          </div>
        </div>
      </article>
    `;
  }

  function findPost(id) {
    return state.posts.find((post) => post.id === Number(id))
      || state.archived.find((post) => post.id === Number(id))
      || null;
  }

  function renderStats() {
    const lost = state.posts.filter((post) => post.type === 'LOST').length;
    const found = state.posts.filter((post) => post.type === 'FOUND').length;
    document.getElementById('stat-total').textContent = String(state.posts.length);
    document.getElementById('stat-lost').textContent = String(lost);
    document.getElementById('stat-found').textContent = String(found);
    document.getElementById('nav-match-count').textContent = String(state.matches.length);
  }

  function renderHome() {
    const homePosts = state.posts.slice(0, state.homeLimit);
    const homeList = document.getElementById('home-posts');
    homeList.innerHTML = homePosts.map(postCard).join('');
    homeLoadMoreWrap.hidden = state.posts.length <= homePosts.length;
    document.getElementById('home-empty').hidden = homePosts.length > 0;
  }

  function matchCard(match) {
    const lost = findPost(match.lostId);
    const found = findPost(match.foundId);
    if (!lost || !found) return '';
    const canManage = lost.isMine || found.isMine;
    const actions = canManage
      ? `<div class="match-actions">
          <button class="button button-small button-outline" data-action="dismiss-match" data-key="${match.key}">忽略</button>
          <button class="button button-small" data-action="confirm-match" data-key="${match.key}">确认配对</button>
        </div>`
      : `<div class="match-reasons">等待发布者确认。</div>`;
    return `
      <article class="match-card">
        <div class="match-head">
          <span class="match-score">${match.score.toFixed(1)}<small>分</small></span>
          <span class="match-level">${fmt.matchLevel(match.score)}</span>
        </div>
        <div class="match-pair">
          <div class="pair-item" data-post-id="${lost.id}">
            <span class="pair-type lost">失物</span>
            <span class="pair-name">${escapeHtml(lost.itemName)}</span>
            <span class="pair-place">${escapeHtml(lost.location)}</span>
          </div>
          <span class="pair-divider">↔</span>
          <div class="pair-item" data-post-id="${found.id}">
            <span class="pair-type found">招领</span>
            <span class="pair-name">${escapeHtml(found.itemName)}</span>
            <span class="pair-place">${escapeHtml(found.location)}</span>
          </div>
        </div>
        <p class="match-reasons">${escapeHtml((match.reasons || []).join(' · '))}</p>
        ${actions}
      </article>
    `;
  }

  function renderMatches() {
    document.getElementById('matches-count').textContent = `${state.matches.length} 条待确认`;
    document.getElementById('matches-list').innerHTML = state.matches.map(matchCard).join('');
    document.getElementById('matches-empty').hidden = state.matches.length > 0;
  }

  function filteredPosts() {
    const source = state.query ? (state.searchResults || []) : state.posts;
    let list = source.filter((post) => {
      if (state.filterType !== 'ALL' && post.type !== state.filterType) return false;
      if (state.filterStatus !== 'ALL' && post.status !== state.filterStatus) return false;
      if (state.location !== 'ALL' && post.location !== state.location) return false;
      return true;
    });
    list = list.slice().sort((a, b) => {
      return new Date(b[state.sortBy]).getTime() - new Date(a[state.sortBy]).getTime();
    });
    return list;
  }

  async function runSearch(query, options) {
    const opts = options || {};
    state.query = String(query || '').trim();
    state.browseLimit = 12;
    if (!state.query) {
      state.searchResults = null;
      renderBrowse();
      return;
    }
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(state.query)}`);
      state.searchResults = data.posts || [];
      renderBrowse();
    } catch (error) {
      if (!opts.silent) showToast(error.message || '搜索失败', 'error');
    }
  }

  function renderBrowse() {
    const input = document.getElementById('browse-search');
    if (document.activeElement !== input) input.value = state.query;

    document.querySelectorAll('[data-filter-type]').forEach((button) => {
      button.classList.toggle('active', button.dataset.filterType === state.filterType);
    });
    document.querySelectorAll('[data-sort]').forEach((button) => {
      button.classList.toggle('active', button.dataset.sort === state.sortBy);
    });

    const statusSelect = document.getElementById('browse-status');
    statusSelect.value = state.filterStatus;
    if (statusSelect.value !== state.filterStatus) {
      statusSelect.value = 'ALL';
      state.filterStatus = 'ALL';
    }

    const sourceForLocations = state.query ? (state.searchResults || []) : state.posts;
    const locations = Array.from(new Set(sourceForLocations.map((post) => post.location))).sort();
    const select = document.getElementById('browse-location');
    select.innerHTML = '<option value="ALL">全部地点</option>' + locations.map((location) => {
      return `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`;
    }).join('');
    select.value = state.location;
    if (select.value !== state.location) {
      select.value = 'ALL';
      state.location = 'ALL';
    }

    const list = filteredPosts();
    const page = list.slice(0, state.browseLimit);
    document.getElementById('browse-count').textContent = `${list.length} 条`;
    document.getElementById('browse-list').innerHTML = page.map(postCard).join('');
    browseLoadMoreWrap.hidden = list.length <= page.length;
    document.getElementById('browse-empty').hidden = list.length > 0;
  }

  function renderArchive() {
    document.getElementById('archive-count').textContent = `${state.archived.length} 条`;
    document.getElementById('archive-list').innerHTML = state.archived.map(postCard).join('');
    document.getElementById('archive-empty').hidden = state.archived.length > 0;
    archiveButton.disabled = !state.admin;
    archiveButton.textContent = state.admin ? '清理过期' : '管理员登录后可用';
  }

  function renderMine() {
    const mine = state.posts.filter((post) => post.isMine);
    const pending = state.matches.filter((match) => {
      const lost = findPost(match.lostId);
      const found = findPost(match.foundId);
      return (lost && lost.isMine) || (found && found.isMine);
    }).length;
    document.getElementById('mine-count').textContent = String(mine.length);
    document.getElementById('mine-pending').textContent = String(pending);
    document.getElementById('mine-archived').textContent = String(state.archived.filter((post) => post.isMine).length);
    document.getElementById('mine-list').innerHTML = mine.map(postCard).join('');
    document.getElementById('mine-empty').hidden = mine.length > 0;
  }

  function renderAdmin() {
    if (state.admin) {
      adminPanel.innerHTML = `
        <div class="admin-head">
          <div>
            <p class="kicker">ADMIN</p>
            <h3>管理员模式已登录</h3>
          </div>
          <span class="count-pill">已认证</span>
        </div>
        <div class="admin-actions">
          <button class="button button-small button-outline" data-action="export-data">导出数据</button>
          <button class="button button-small button-outline" data-action="import-data">导入数据</button>
          <button class="button button-small button-outline" data-action="demo">载入演示数据</button>
          <button class="button button-small button-outline" data-action="admin-logout">退出管理员</button>
        </div>
      `;
    } else {
      adminPanel.innerHTML = `
        <div class="admin-head">
          <div>
            <p class="kicker">ADMIN</p>
            <h3>管理员登录</h3>
            <p class="admin-hint">清理过期信息、演示数据、导入导出需要管理员密码。</p>
          </div>
        </div>
        <div class="admin-login">
          <input id="admin-password" type="password" placeholder="管理员密码" autocomplete="off" />
          <button class="button button-small" data-action="admin-login">登录</button>
        </div>
      `;
    }
  }

  function renderNav() {
    document.querySelectorAll('.nav-item').forEach((button) => {
      button.classList.toggle('active', button.dataset.view === state.view);
    });
    document.querySelectorAll('[data-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== state.view;
    });
  }

  function renderAll() {
    renderStats();
    renderHome();
    renderMatches();
    renderBrowse();
    renderArchive();
    renderMine();
    renderAdmin();
    renderIdentity();
    renderTrash();
    renderNotifications();
    if (state.view === 'detail') renderDetail();
  }

  function setView(view) {
    if (!['home', 'publish', 'matches', 'browse', 'archive', 'mine', 'messages', 'detail'].includes(view)) return;
    if (view !== 'detail') {
      state.selectedId = null;
      if (state.view === 'detail') {
        try {
          window.history.replaceState(null, '', window.location.pathname);
        } catch (error) {
          // ignore
        }
      }
    }
    state.view = view;
    renderNav();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (view === 'browse') renderBrowse();
    if (view === 'detail') renderDetail();
    if (view === 'publish') {
      window.setTimeout(() => itemInput.focus(), 50);
    }
  }

  function renderIdentity() {
    identityPanel.innerHTML = `
      <div class="identity-head">
        <div>
          <p class="kicker">IDENTITY</p>
          <h3>身份恢复码</h3>
        </div>
        <span class="count-pill">换设备时使用</span>
      </div>
      <p class="identity-hint">清除浏览器数据或换电脑前，把下面的恢复码复制到安全的地方。没有恢复码时，旧设备里的身份无法找回。</p>
      <div class="identity-code">
        <code>${escapeHtml(clientId)}</code>
        <button class="button button-small button-soft" data-action="copy-identity">复制</button>
      </div>
      <div class="identity-restore">
        <input id="identity-code-input" type="text" placeholder="粘贴旧设备的恢复码" autocomplete="off" />
        <button class="button button-small button-outline" data-action="recover-identity">使用这个身份</button>
      </div>
    `;
  }

  function renderTrash() {
    const items = state.trash || [];
    trashCount.textContent = `${items.length} 条`;
    trashEmpty.hidden = items.length > 0;
    trashList.innerHTML = items.map((post) => {
      return `
        <div class="trash-item">
          <div class="trash-copy">
            <strong>${escapeHtml(post.itemName)}</strong>
            <span>${fmt.typeLabel(post.type)} · 删除于 ${escapeHtml(fmt.formatDateTime(post.deletedAt))}</span>
          </div>
          <button class="button button-small button-outline" data-action="restore-trash" data-id="${post.id}">恢复</button>
        </div>
      `;
    }).join('');
  }

  function buildNotifications() {
    const items = [];
    (state.claims || []).forEach((claim) => {
      const post = findPost(claim.postId);
      if (!post) return;
      if (post.isMine && claim.status === 'PENDING') {
        items.push({
          id: `claim-new-${claim.id}`,
          title: '有人申请认领',
          text: `${post.itemName}：${claim.message}`,
          postId: post.id,
          time: claim.createdAt,
        });
      }
      if (claim.claimantId === clientId && (claim.status === 'APPROVED' || claim.status === 'REJECTED')) {
        items.push({
          id: `claim-result-${claim.id}-${claim.status}`,
          title: claim.status === 'APPROVED' ? '认领申请已通过' : '认领申请未通过',
          text: post.itemName,
          postId: post.id,
          time: claim.decidedAt,
        });
      }
    });
    (state.comments || []).forEach((comment) => {
      const post = findPost(comment.postId);
      if (!post || !post.isMine || comment.authorId === clientId) return;
      items.push({
        id: `comment-${comment.id}`,
        title: '有人留言',
        text: `${post.itemName}：${comment.message}`,
        postId: post.id,
        time: comment.createdAt,
      });
    });
    (state.messages || []).forEach((message) => {
      const claim = (state.claims || []).find((item) => item.id === message.claimId);
      const post = findPost(message.postId);
      if (!claim || !post) return;
      if (!post.isMine && claim.claimantId !== clientId) return;
      if (message.senderId === clientId) return;
      items.push({
        id: `chat-${message.id}`,
        title: '认领沟通有新消息',
        text: message.message,
        postId: post.id,
        time: message.createdAt,
      });
    });
    (state.matches || []).forEach((match) => {
      const lost = findPost(match.lostId);
      const found = findPost(match.foundId);
      if (!lost || !found) return;
      if (!lost.isMine && !found.isMine) return;
      items.push({
        id: `match-${match.key}`,
        title: '有一条新的匹配建议',
        text: `${lost.itemName} ↔ ${found.itemName} · ${match.score.toFixed(1)} 分`,
        postId: lost.isMine ? lost.id : found.id,
        time: match.createdAt || lost.postedAt,
      });
    });
    return items.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }

  function renderNotifications() {
    const items = buildNotifications();
    state.notifications = items;
    const unread = items.filter((item) => !state.readNotificationIds.has(item.id)).length;
    messageBadge.textContent = String(unread);
    messageBadge.hidden = unread === 0;
    messageEmpty.hidden = items.length > 0;
    messageList.innerHTML = items.map((item) => {
      const isUnread = !state.readNotificationIds.has(item.id);
      return `
        <button class="message-item ${isUnread ? 'is-unread' : ''}" data-action="open-message" data-post-id="${item.postId}" data-notification="${escapeHtml(item.id)}">
          <span class="message-dot"></span>
          <span class="message-copy">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${escapeHtml(item.text)}</span>
            <small>${escapeHtml(fmt.formatDateTime(item.time))}</small>
          </span>
        </button>
      `;
    }).join('');
  }

  function markAllNotificationsRead() {
    state.notifications.forEach((item) => state.readNotificationIds.add(item.id));
    saveReadNotificationIds();
    renderNotifications();
  }

  function renderDetail() {
    const post = state.selectedId ? findPost(state.selectedId) : null;
    if (!post) {
      state.selectedId = null;
      setView(state.returnView || 'home');
      return;
    }
    const matched = post.matchedWith ? findPost(post.matchedWith) : null;
    const related = state.matches.filter((match) => match.lostId === post.id || match.foundId === post.id);
    const statusClass = {
      ACTIVE: 'active',
      MATCHED: 'matched',
      RESOLVED: 'resolved',
      ARCHIVED: 'archived',
    }[post.status] || 'active';
    const canManage = post.isMine || state.admin;
    const canDelete = canManage && !post.isArchived;
    const manageButtons = [];
    if (canManage && post.status === 'ACTIVE') {
      manageButtons.push(`<button class="detail-action-link" data-action="edit-post" data-id="${post.id}">编辑信息</button>`);
      manageButtons.push(`<button class="detail-action-link" data-action="resolve-post" data-id="${post.id}">标记已解决</button>`);
    }
    if (canManage && post.status === 'MATCHED') {
      manageButtons.push(`<button class="detail-action-link" data-action="unmatch-post" data-id="${post.id}">取消配对</button>`);
    }
    if (canManage && post.isArchived) {
      manageButtons.push(`<button class="detail-action-link" data-action="restore-archive" data-id="${post.id}">恢复归档</button>`);
    }
    const deleteButton = canDelete
      ? `<button class="detail-action-delete" data-action="delete-post" data-id="${post.id}">删除</button>`
      : '';
    const ownerActions = manageButtons.length || deleteButton
      ? `<div class="detail-actionbar">
          <div class="detail-action-links">${manageButtons.join('')}</div>
          ${deleteButton}
        </div>`
      : '';
    const contactKnown = !!post.contact;
    const contactValue = post.contact || post.contactMasked || '****';
    const contactButton = contactKnown
      ? '<button class="button button-small" data-action="copy-contact">复制联系方式</button>'
      : '';
    const postClaims = (state.claims || []).filter((claim) => claim.postId === post.id);
    const myClaims = postClaims.filter((claim) => claim.claimantId === clientId);
    const myApprovedClaim = myClaims.find((claim) => claim.status === 'APPROVED');
    const myPendingClaim = myClaims.find((claim) => claim.status === 'PENDING');
    const myRejectedClaim = myClaims.slice().reverse().find((claim) => claim.status === 'REJECTED');
    const claimStatusLabel = { PENDING: '待处理', APPROVED: '已同意', REJECTED: '已拒绝' };
    const claimCards = postClaims.map((claim) => {
      const isMineClaim = claim.claimantId === clientId;
      const actions = canManage && claim.status === 'PENDING'
        ? `<div class="claim-actions">
            <button class="button button-small button-outline" data-action="reject-claim" data-id="${claim.id}">拒绝</button>
            <button class="button button-small" data-action="approve-claim" data-id="${claim.id}">同意认领</button>
          </div>`
        : '';
      return `
        <div class="claim-card">
          <div class="claim-head">
            <strong>${isMineClaim ? '我的申请' : '匿名用户'}</strong>
            <span class="claim-status claim-${claim.status.toLowerCase()}">${claimStatusLabel[claim.status] || claim.status}</span>
          </div>
          <p>${escapeHtml(claim.message)}</p>
          <small>${escapeHtml(fmt.formatDateTime(claim.createdAt))}</small>
          ${actions}
        </div>
      `;
    }).join('');
    let claimSection = '';
    if (canManage) {
      claimSection = `<section class="detail-v2-section claims-section">
        <h3>认领申请</h3>
        ${claimCards || '<p class="claim-empty">还没有人申请认领。</p>'}
      </section>`;
    } else if (myApprovedClaim) {
      claimSection = `<div class="claim-result approved">发布者已同意你的认领申请，联系方式已解锁。</div>`;
    } else if (post.status === 'ACTIVE') {
      if (myPendingClaim) {
        claimSection = `<div class="claim-result pending">已提交认领申请，等待发布者确认。</div>`;
      } else {
        claimSection = `<section class="detail-v2-section claims-section">
          <h3>申请认领</h3>
          ${myRejectedClaim ? '<p class="claim-empty">上次申请未通过，可以补充说明后重新申请。</p>' : ''}
          <details class="claim-box">
            <summary>填写认领说明</summary>
            <p>请描述物品特征，发布者同意后才会显示联系方式。</p>
            <textarea id="claim-message" maxlength="300" placeholder="例如：白色耳机，盒子上有一条划痕"></textarea>
            <div class="claim-actions">
              <button class="button button-small" data-action="submit-claim" data-id="${post.id}">提交申请</button>
            </div>
          </details>
        </section>`;
      }
    }
    const approvedClaim = postClaims.find((claim) => claim.status === 'APPROVED');
    const chatMessages = approvedClaim
      ? (state.messages || []).filter((message) => message.claimId === approvedClaim.id)
      : [];
    const canSendChat = !!approvedClaim && (post.isMine || approvedClaim.claimantId === clientId);
    const chatSection = approvedClaim
      ? `<section class="chat-section">
          <h3>认领沟通</h3>
          <div class="chat-list">
            ${chatMessages.length ? chatMessages.map((message) => {
              return `<div class="chat-bubble ${message.senderId === clientId ? 'is-mine' : ''}">
                <p>${escapeHtml(message.message)}</p>
                <small>${escapeHtml(fmt.formatDateTime(message.createdAt))}</small>
              </div>`;
            }).join('') : '<p class="chat-empty">还没有消息，可以和对方确认交接时间和地点。</p>'}
          </div>
          ${canSendChat ? `<div class="chat-form">
            <textarea id="chat-message" maxlength="500" placeholder="输入消息…"></textarea>
            <button class="button button-small" data-action="send-chat" data-claim-id="${approvedClaim.id}">发送</button>
          </div>` : ''}
        </section>`
      : '';
    const postComments = (state.comments || []).filter((comment) => comment.postId === post.id);
    const commentLabel = (comment) => {
      if (comment.authorId === clientId) return '我';
      if (comment.authorId === post.ownerId) return '发布者';
      return '匿名同学';
    };
    const commentsSection = `<section class="comments-section">
      <h3>评论与线索 · ${postComments.length}</h3>
      <div class="comment-list">
        ${postComments.length ? postComments.map((comment) => {
          return `<div class="comment-item ${comment.authorId === clientId ? 'is-mine' : ''}">
            <div class="comment-meta"><strong>${commentLabel(comment)}</strong><small>${escapeHtml(fmt.formatDateTime(comment.createdAt))}</small></div>
            <p>${escapeHtml(comment.message)}</p>
          </div>`;
        }).join('') : '<p class="comment-empty">还没有评论，知道线索可以留言。</p>'}
      </div>
      ${post.isArchived ? '' : `<div class="comment-form">
        <textarea id="comment-message" maxlength="300" placeholder="提供线索，或者补充你的看法…"></textarea>
        <button class="button button-small" data-action="submit-comment" data-id="${post.id}">发表评论</button>
      </div>`}
    </section>`;
    const matchedBlock = matched
      ? `<div class="detail-v2-match">
          <span class="detail-v2-match-label">已经配对</span>
          <button class="detail-v2-match-name" data-post-id="${matched.id}">${escapeHtml(matched.itemName)} · ${escapeHtml(matched.location)} →</button>
        </div>`
      : '';
    const pendingBlock = related.length
      ? `<div class="detail-v2-pending">还有 ${related.length} 条待确认的匹配，可到顶部「匹配」里查看。</div>`
      : '';
    const archiveItem = post.isArchived
      ? `<div class="detail-v2-info-item"><span class="detail-v2-info-icon">⌁</span><div><small>归档时间</small><strong>${escapeHtml(fmt.formatDateTime(post.archivedAt))}</strong></div></div>`
      : '';
    const detailImages = Array.isArray(post.images) && post.images.length
      ? post.images
      : (post.image ? [post.image] : []);
    const cover = detailImages.length === 1
      ? `<img class="detail-v2-cover" src="${escapeHtml(detailImages[0])}" alt="${escapeHtml(post.itemName)}" />`
      : (detailImages.length > 1
        ? `<div class="detail-v2-gallery">${detailImages.map((image) => {
            return `<img src="${escapeHtml(image)}" alt="${escapeHtml(post.itemName)}" />`;
          }).join('')}</div>`
        : `<div class="detail-v2-cover detail-v2-cover-fallback ${fmt.typeClass(post.type)}">
            <span class="detail-v2-cover-symbol">${post.type === 'FOUND' ? '拾' : '寻'}</span>
            <span class="detail-v2-cover-word">${post.type === 'FOUND' ? 'FOUND' : 'LOST'}</span>
          </div>`);
    const description = post.description
      ? `<section class="detail-v2-section">
          <h3>补充描述</h3>
          <p>${escapeHtml(post.description)}</p>
        </section>`
      : '';

    detailPage.innerHTML = `
      <button class="detail-back" data-action="close-detail">← 返回</button>
      <div class="detail-v2">
        ${cover}
        <div class="detail-v2-content">
          <div class="detail-v2-topline">
            <div class="detail-v2-tags">
              <span class="type-badge ${fmt.typeClass(post.type)}">${fmt.typeLabel(post.type)}</span>
              <span class="status-pill status-${statusClass}">${fmt.statusLabel(post.status)}</span>
              ${post.isMine ? '<span class="post-badge">我的</span>' : ''}
            </div>
            <span class="detail-v2-id">编号 #${post.id}</span>
          </div>
          <h2 class="detail-v2-title">${escapeHtml(post.itemName)}</h2>
          <div class="detail-v2-info">
            <div class="detail-v2-info-item">
              <span class="detail-v2-info-icon">${ICONS.pin}</span>
              <div><small>地点</small><strong>${escapeHtml(post.location)}</strong></div>
            </div>
            <div class="detail-v2-info-item">
              <span class="detail-v2-info-icon">${ICONS.clock}</span>
              <div><small>事件时间</small><strong>${escapeHtml(fmt.formatDateTime(post.eventTime))}</strong></div>
            </div>
            <div class="detail-v2-info-item">
              <span class="detail-v2-info-icon">○</span>
              <div><small>发布时间</small><strong>${escapeHtml(fmt.formatDateTime(post.postedAt))}</strong></div>
            </div>
            ${archiveItem}
          </div>
          ${description}
          <div class="detail-v2-contact">
            <div>
              <small>联系方式</small>
              <strong>${escapeHtml(contactValue)}</strong>
              ${contactKnown ? '' : '<em class="contact-locked">申请认领并同意后可见完整联系方式</em>'}
            </div>
            ${contactButton}
          </div>
          ${claimSection}
          ${chatSection}
          ${commentsSection}
          ${matchedBlock}
          ${pendingBlock}
          ${ownerActions}
        </div>
      </div>
    `;
  }

  function openDetail(id) {
    const post = findPost(id);
    if (!post) return;
    if (state.view !== 'detail') state.returnView = state.view || 'home';
    state.selectedId = post.id;
    state.view = 'detail';
    renderNav();
    renderDetail();
    try {
      window.history.replaceState(null, '', `?post=${post.id}`);
    } catch (error) {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeDetail() {
    const target = state.returnView && state.returnView !== 'detail' ? state.returnView : 'home';
    state.selectedId = null;
    state.returnView = 'home';
    setView(target);
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch (error) {
      // ignore
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        resolve();
      } catch (error) {
        reject(error);
      } finally {
        document.body.removeChild(area);
      }
    });
  }

  function renderImagePreviews() {
    const total = state.images.length + state.pendingImages.length;
    if (!total) {
      imagePreviewList.hidden = true;
      imagePreviewList.innerHTML = '';
    } else {
      imagePreviewList.hidden = false;
      const uploaded = state.images.map((url, index) => `
        <div class="image-thumb">
          <img src="${escapeHtml(url)}" alt="已上传图片 ${index + 1}" />
          <button type="button" data-action="remove-image" data-index="${index}" aria-label="移除图片">×</button>
        </div>
      `).join('');
      const pending = state.pendingImages.map((item) => `
        <div class="image-thumb uploading">
          <img src="${escapeHtml(item.url)}" alt="图片上传中" />
          <span>上传中</span>
        </div>
      `).join('');
      imagePreviewList.innerHTML = uploaded + pending;
    }
    imagePickButton.hidden = total >= 3;
    imagePickButton.disabled = state.imageUploading || total >= 3;
    imagePickButton.textContent = total >= 3 ? '已达 3 张' : '＋ 添加图片';
  }

  function setImages(images) {
    state.images = (Array.isArray(images) ? images : [])
      .filter(Boolean)
      .slice(0, 3);
    state.pendingImages.forEach((item) => URL.revokeObjectURL(item.url));
    state.pendingImages = [];
    imageInput.value = '';
    renderImagePreviews();
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('图片读取失败'));
      };
      image.src = url;
    });
  }

  async function compressImage(file) {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowed.indexOf(file.type) === -1) throw new Error('只支持 JPG、PNG、WebP、GIF 图片');
    const image = await loadImageFile(file);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) throw new Error('图片压缩失败');
    if (blob.size > 5 * 1024 * 1024) throw new Error('图片超过 5MB 限制');
    return blob;
  }

  async function uploadImage(file) {
    const blob = await compressImage(file);
    const headers = { 'Content-Type': 'image/jpeg', 'X-Client-Id': clientId };
    if (state.adminToken) headers['X-Admin-Token'] = state.adminToken;
    const response = await window.fetch('/api/upload', { method: 'POST', headers, body: blob });
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }
    if (!response.ok) throw new Error(data.error || '图片上传失败');
    return data.url;
  }

  async function uploadImages(files) {
    if (state.imageUploading) return;
    const remaining = 3 - state.images.length;
    const selected = files.slice(0, Math.max(0, remaining));
    if (!selected.length) {
      showToast('最多上传 3 张图片', 'error');
      return;
    }
    if (files.length > remaining) {
      showToast(`最多上传 3 张图片，已保留前 ${remaining} 张`, 'error');
    }
    const pending = selected.map((file) => ({ file, url: URL.createObjectURL(file) }));
    state.pendingImages.push(...pending);
    state.imageUploading = true;
    submitButton.disabled = true;
    renderImagePreviews();
    showFormMessage('图片上传中，请稍候，上传完成后再发布。', 'success');
    try {
      for (const item of pending) {
        try {
          const url = await uploadImage(item.file);
          state.images.push(url);
        } catch (error) {
          showFormMessage(error.message || '图片上传失败', 'error');
          showToast(error.message || '图片上传失败', 'error');
        } finally {
          state.pendingImages = state.pendingImages.filter((entry) => entry !== item);
          URL.revokeObjectURL(item.url);
          renderImagePreviews();
        }
      }
      if (state.images.length) {
        showFormMessage('图片上传成功，可以发布了。', 'success');
        showToast('图片上传成功');
      }
    } finally {
      state.imageUploading = false;
      submitButton.disabled = false;
      renderImagePreviews();
    }
  }

  function updateSubmitLabel() {
    if (state.editingId) {
      submitLabel.textContent = '保存修改';
      return;
    }
    const type = form.querySelector('input[name="type"]:checked').value;
    submitLabel.textContent = type === 'FOUND' ? '发布招领' : '发布失物';
  }

  function resetForm() {
    state.editingId = null;
    publishHeading.textContent = '发布一条信息';
    cancelEditButton.hidden = true;
    itemInput.value = '';
    locationInput.value = '';
    contactInput.value = '';
    descriptionInput.value = '';
    charCount.textContent = '0';
    setImages([]);
    resetTime();
    updateSubmitLabel();
  }

  function startEdit(post) {
    if (!post) return;
    const radio = form.querySelector(`input[name="type"][value="${post.type}"]`);
    if (radio) radio.checked = true;
    state.editingId = post.id;
    itemInput.value = post.itemName;
    locationInput.value = post.location;
    contactInput.value = post.contact || '';
    descriptionInput.value = post.description || '';
    charCount.textContent = String(descriptionInput.value.length);
    setImages(post.images || (post.image ? [post.image] : []));
    timeInput.value = localDateTimeValue(new Date(post.eventTime));
    publishHeading.textContent = `编辑信息 #${post.id}`;
    cancelEditButton.hidden = false;
    updateSubmitLabel();
    setView('publish');
    showFormMessage('正在编辑这条信息，修改后会重新匹配。', 'success');
  }

  document.addEventListener('click', async (event) => {
    const actionElement = event.target.closest('[data-action]');
    if (actionElement) {
      event.preventDefault();
      const action = actionElement.dataset.action;

      if (action === 'close-detail') {
        closeDetail();
        return;
      }
      if (action === 'copy-contact') {
        const post = state.selectedId ? findPost(state.selectedId) : null;
        if (post && post.contact) {
          copyText(post.contact).then(() => showToast('联系方式已复制')).catch(() => showToast('复制失败', 'error'));
        } else if (post) {
          try {
            const data = await api(`/api/posts/${post.id}/contact`);
            post.contact = data.contact;
            renderDetail();
            showToast('已显示联系方式');
          } catch (error) {
            showToast(error.message, 'error');
          }
        }
        return;
      }
      if (action === 'copy-identity') {
        copyText(clientId).then(() => showToast('身份恢复码已复制')).catch(() => showToast('复制失败', 'error'));
        return;
      }
      if (action === 'recover-identity') {
        const input = document.getElementById('identity-code-input');
        const code = input ? input.value.trim() : '';
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) {
          showToast('恢复码格式不正确', 'error');
          return;
        }
        if (!window.confirm('使用这个恢复码后，会切换到另一个匿名身份，当前身份将不再用于管理帖子。确定继续吗？')) return;
        try {
          window.localStorage.setItem(CLIENT_KEY, code);
          window.location.reload();
        } catch (error) {
          showToast('保存恢复码失败', 'error');
        }
        return;
      }
      if (action === 'open-message') {
        const notificationId = actionElement.dataset.notification;
        if (notificationId) {
          state.readNotificationIds.add(notificationId);
          saveReadNotificationIds();
          renderNotifications();
        }
        openDetail(actionElement.dataset.postId);
        return;
      }
      if (action === 'load-more-home') {
        state.homeLimit += 12;
        renderHome();
        return;
      }
      if (action === 'load-more-browse') {
        state.browseLimit += 12;
        renderBrowse();
        return;
      }
      if (action === 'submit-claim') {
        const input = document.getElementById('claim-message');
        const message = input ? input.value.trim() : '';
        if (message.length < 4) {
          showToast('请填写至少 4 个字的认领说明', 'error');
          return;
        }
        try {
          const data = await api(`/api/posts/${actionElement.dataset.id}/claims`, {
            method: 'POST',
            body: JSON.stringify({ message }),
          });
          applyState(data.state);
          showToast('认领申请已提交');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'send-chat') {
        const input = document.getElementById('chat-message');
        const message = input ? input.value.trim() : '';
        if (!message) {
          showToast('请输入消息内容', 'error');
          return;
        }
        try {
          const data = await api(`/api/claims/${actionElement.dataset.claimId}/messages`, {
            method: 'POST',
            body: JSON.stringify({ message }),
          });
          applyState(data.state);
          showToast('消息已发送');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'submit-comment') {
        const input = document.getElementById('comment-message');
        const message = input ? input.value.trim() : '';
        if (!message) {
          showToast('请填写评论内容', 'error');
          return;
        }
        try {
          const data = await api(`/api/posts/${actionElement.dataset.id}/comments`, {
            method: 'POST',
            body: JSON.stringify({ message }),
          });
          applyState(data.state);
          showToast('评论已发布');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'approve-claim' || action === 'reject-claim') {
        const approve = action === 'approve-claim';
        if (!window.confirm(approve ? '同意这次认领？信息会标记为已解决，其他申请会关闭。' : '拒绝这次认领申请？')) return;
        try {
          const data = await api(`/api/claims/${actionElement.dataset.id}/${approve ? 'approve' : 'reject'}`, { method: 'POST' });
          applyState(data.state);
          showToast(approve ? '已同意认领' : '已拒绝认领');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'unmatch-post') {
        if (!window.confirm('取消这条信息的配对？双方会恢复为待处理，并重新生成匹配建议。')) return;
        try {
          const data = await api(`/api/posts/${actionElement.dataset.id}/unmatch`, { method: 'POST' });
          applyState(data.state);
          showToast('已取消配对');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'restore-archive') {
        try {
          const data = await api(`/api/posts/${actionElement.dataset.id}/restore`, { method: 'POST' });
          applyState(data.state);
          showToast('已恢复到待处理');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'restore-trash') {
        try {
          const data = await api(`/api/trash/${actionElement.dataset.id}/restore`, { method: 'POST' });
          applyState(data.state);
          showToast('已从回收站恢复');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'reveal-contact') {
        const post = state.selectedId ? findPost(state.selectedId) : null;
        if (!post) return;
        try {
          const data = await api(`/api/posts/${post.id}/contact`);
          post.contact = data.contact;
          renderDetail();
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'edit-post') {
        const post = findPost(actionElement.dataset.id);
        if (post) startEdit(post);
        return;
      }
      if (action === 'cancel-edit') {
        resetForm();
        setView('mine');
        return;
      }
      if (action === 'admin-login') {
        const input = document.getElementById('admin-password');
        const password = input ? input.value.trim() : '';
        if (!password) {
          showToast('请输入管理员密码', 'error');
          return;
        }
        try {
          await api('/api/admin/verify', {
            method: 'POST',
            headers: { 'X-Admin-Token': password },
          });
          state.adminToken = password;
          try {
            window.localStorage.setItem(ADMIN_KEY, password);
          } catch (error) {
            // ignore
          }
          await loadState();
          showToast('管理员登录成功');
        } catch (error) {
          showToast(error.message || '管理员密码不正确', 'error');
        }
        return;
      }
      if (action === 'admin-logout') {
        state.adminToken = '';
        state.admin = false;
        try {
          window.localStorage.removeItem(ADMIN_KEY);
        } catch (error) {
          // ignore
        }
        await loadState();
        showToast('已退出管理员');
        return;
      }
      if (action === 'export-data') {
        try {
          const snapshot = await api('/api/export');
          const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `campus-lost-found-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
          URL.revokeObjectURL(url);
          showToast('数据已导出');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'import-data') {
        importFile.click();
        return;
      }
      if (action === 'quick-post') {
        const type = actionElement.dataset.type === 'FOUND' ? 'FOUND' : 'LOST';
        const radio = form.querySelector(`input[name="type"][value="${type}"]`);
        if (radio) radio.checked = true;
        updateSubmitLabel();
        setView('publish');
        return;
      }
      if (action === 'pick-image') {
        imageInput.click();
        return;
      }
      if (action === 'remove-image') {
        const index = Number(actionElement.dataset.index);
        if (Number.isInteger(index) && index >= 0) {
          state.images.splice(index, 1);
          renderImagePreviews();
        }
        return;
      }
      if (action === 'confirm-match') {
        if (!window.confirm('确认这两条信息说的是同一样东西吗？')) return;
        try {
          const data = await api(`/api/matches/${actionElement.dataset.key}/confirm`, { method: 'POST' });
          applyState(data.state);
          showToast('已确认配对');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'dismiss-match') {
        if (!window.confirm('忽略这条建议？')) return;
        try {
          const data = await api(`/api/matches/${actionElement.dataset.key}/dismiss`, { method: 'POST' });
          applyState(data.state);
          showToast('已忽略');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'resolve-post') {
        if (!window.confirm('标记为已解决？标记后不再参与新的匹配。')) return;
        try {
          const data = await api(`/api/posts/${actionElement.dataset.id}/resolve`, { method: 'POST' });
          applyState(data.state);
          showToast('已标记为已解决');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'delete-post') {
        const target = findPost(actionElement.dataset.id);
        const extra = target && target.status === 'MATCHED' ? '它当前的配对对象会恢复为待处理。' : '';
        if (!window.confirm(`确定删除这条信息吗？${extra}删除后会进入回收站，7 天内可以恢复。`)) return;
        try {
          const data = await api(`/api/posts/${actionElement.dataset.id}`, { method: 'DELETE' });
          closeDetail();
          applyState(data.state);
          showToast('已移入回收站，7 天内可以恢复');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'archive') {
        if (!state.admin) {
          showToast('请先在“我的”页面登录管理员', 'error');
          return;
        }
        if (!window.confirm('把发布超过 30 天且仍未处理的信息移到归档区？')) return;
        try {
          const data = await api('/api/archive', { method: 'POST', body: JSON.stringify({ days: 30 }) });
          applyState(data.state);
          showToast(data.archived ? `已归档 ${data.archived} 条` : '没有需要归档的信息');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      if (action === 'demo') {
        if (!state.admin) {
          showToast('请先在“我的”页面登录管理员', 'error');
          return;
        }
        if (!window.confirm('载入演示数据？当前没有数据时才会执行。')) return;
        try {
          const data = await api('/api/demo', { method: 'POST' });
          applyState(data.state);
          showToast('演示数据已载入');
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }
      return;
    }

    const viewElement = event.target.closest('[data-view]');
    if (viewElement) {
      event.preventDefault();
      setView(viewElement.dataset.view);
      return;
    }

    const postElement = event.target.closest('[data-post-id]');
    if (postElement) {
      openDetail(postElement.dataset.postId);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.view === 'detail') closeDetail();
  });

  document.getElementById('home-search-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = document.getElementById('home-search').value.trim();
    setView('browse');
    await runSearch(query);
  });

  document.getElementById('browse-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await runSearch(document.getElementById('browse-search').value.trim());
  });

  document.getElementById('browse-status').addEventListener('change', (event) => {
    state.filterStatus = event.target.value;
    renderBrowse();
  });

  document.getElementById('browse-location').addEventListener('change', (event) => {
    state.location = event.target.value;
    renderBrowse();
  });

  document.querySelectorAll('[data-filter-type]').forEach((button) => {
    button.addEventListener('click', () => {
      state.filterType = button.dataset.filterType;
      renderBrowse();
    });
  });

  document.querySelectorAll('[data-sort]').forEach((button) => {
    button.addEventListener('click', () => {
      state.sortBy = button.dataset.sort;
      renderBrowse();
    });
  });

  document.querySelectorAll('input[name="type"]').forEach((input) => {
    input.addEventListener('change', updateSubmitLabel);
  });

  document.querySelectorAll('[data-place]').forEach((button) => {
    button.addEventListener('click', () => {
      locationInput.value = button.dataset.place;
      locationInput.focus();
      locationInput.classList.remove('is-invalid');
    });
  });

  descriptionInput.addEventListener('input', () => {
    charCount.textContent = String(descriptionInput.value.length);
  });

  imageInput.addEventListener('change', () => {
    const files = Array.from(imageInput.files || []);
    imageInput.value = '';
    if (files.length) uploadImages(files);
  });

  form.addEventListener('input', () => {
    if (formMessage.classList.contains('error')) clearFormMessage();
  });

  ['item-name', 'location', 'contact', 'event-time'].forEach((id) => {
    document.getElementById(id).addEventListener('input', (event) => {
      event.currentTarget.classList.remove('is-invalid');
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormMessage();
    if (state.imageUploading) {
      showFormMessage('图片还在上传，请稍等一下再发布。', 'error');
      showToast('图片还在上传，请稍等', 'error');
      return;
    }

    const type = form.querySelector('input[name="type"]:checked').value;
    const itemName = itemInput.value.trim();
    const location = locationInput.value.trim();
    const contact = contactInput.value.trim();
    const description = descriptionInput.value.trim();
    const eventValue = timeInput.value;

    let firstInvalid = null;
    if (!itemName) {
      itemInput.classList.add('is-invalid');
      firstInvalid = firstInvalid || itemInput;
    }
    if (!location) {
      locationInput.classList.add('is-invalid');
      firstInvalid = firstInvalid || locationInput;
    }
    if (!contact) {
      contactInput.classList.add('is-invalid');
      firstInvalid = firstInvalid || contactInput;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      showFormMessage('物品名称、地点和联系方式要填完整。', 'error');
      showToast('物品名称、地点和联系方式要填完整', 'error');
      return;
    }

    const eventDate = eventValue ? new Date(eventValue) : new Date();
    if (Number.isNaN(eventDate.getTime())) {
      timeInput.classList.add('is-invalid');
      timeInput.focus();
      showFormMessage('时间格式不正确，请重新选择。', 'error');
      showToast('时间格式不正确', 'error');
      return;
    }
    if (eventDate.getTime() > Date.now() + 2 * 60 * 60 * 1000) {
      timeInput.classList.add('is-invalid');
      timeInput.focus();
      showFormMessage('事件时间不能晚于现在。', 'error');
      showToast('事件时间不能晚于现在', 'error');
      return;
    }

    submitButton.disabled = true;
    submitLabel.textContent = state.editingId ? '保存中…' : '发布中…';
    const payload = {
      type,
      itemName,
      location,
      eventTime: eventDate.toISOString(),
      contact,
      description,
      images: state.images,
    };
    try {
      if (state.editingId) {
        await api(`/api/posts/${state.editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        await loadState({ quiet: true });
        resetForm();
        setView('mine');
        showToast('修改成功，已重新匹配');
        return;
      }
      const created = await api('/api/posts', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await loadState({ quiet: true });
      resetForm();
      if (created.matches && created.matches.length) {
        setView('matches');
        showToast(`发布成功，发现 ${created.matches.length} 条可能匹配`);
      } else {
        setView('home');
        showToast('发布成功，已同步到服务器');
      }
    } catch (error) {
      showFormMessage(error.message || '发布失败，请重试。', 'error');
      showToast(error.message || '发布失败，请重试', 'error');
    } finally {
      submitButton.disabled = false;
      updateSubmitLabel();
    }
  });

  refreshButton.addEventListener('click', async () => {
    const ok = await loadState();
    if (ok) showToast('列表已刷新');
  });

  importFile.addEventListener('change', async () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text);
      if (!window.confirm('导入会覆盖服务器当前的全部数据，确定继续吗？')) {
        importFile.value = '';
        return;
      }
      await api('/api/import', {
        method: 'POST',
        body: JSON.stringify(snapshot),
      });
      importFile.value = '';
      state.query = '';
      state.searchResults = null;
      state.filterStatus = 'ALL';
      await loadState();
      setView('home');
      showToast('数据导入成功');
    } catch (error) {
      importFile.value = '';
      showToast(error.message || '导入失败，请检查文件格式', 'error');
    }
  });

  let requestedPostId = null;
  try {
    const params = new URLSearchParams(window.location.search);
    const requestedView = params.get('view');
    if (['home', 'publish', 'matches', 'browse', 'archive', 'mine', 'messages'].includes(requestedView)) {
      state.view = requestedView;
    }
    requestedPostId = params.get('post');
  } catch (error) {
    // ignore
  }

  markAllRead.addEventListener('click', markAllNotificationsRead);

  resetTime();
  updateSubmitLabel();
  renderNav();
  renderAll();
  loadState().then((ok) => {
    if (ok && requestedPostId && findPost(requestedPostId)) openDetail(requestedPostId);
  });
})();
