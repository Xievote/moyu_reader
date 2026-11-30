'use strict';
/**
 * app.js — 静读 · 渲染层（控制器 / 视图编排）
 * 职责：UI 事件、视图切换、进度与书签编排；解析交给共享内核，持久化交给 ReaderDB。
 * 无任何网络请求。
 */
(function () {
  var NP = window.NovelParser;
  var DB = window.ReaderDB;
  var API = window.electronAPI || null;
  var IS_E = !!API;
  var $ = function (id) { return document.getElementById(id); };
  var esc = NP.escapeHtml;

  var FONTS = {
    system: 'system-ui, -apple-system, "Microsoft YaHei", "PingFang SC", sans-serif',
    serif: '"Songti SC", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", serif',
    sans: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    kai: '"Kaiti SC", "KaiTi", "STKaiti", serif',
    mono: 'Consolas, "Cascadia Mono", "Sarasa Mono SC", monospace'
  };
  var FONT_LABEL = { system: '系统默认', serif: '宋体 / 衬线', sans: '黑体 / 无衬线', kai: '楷体', mono: '等宽' };
  var THEMES = [
    { id: 'light', label: '浅色' }, { id: 'paper', label: '羊皮纸' },
    { id: 'dark', label: '深色' }, { id: 'night', label: '夜间' }
  ];
  var UNITS = { fontSize: 'px', lineHeight: '', letterSpacing: 'px', paraSpacing: 'em', pageWidth: 'px', moyuOpacity: '%' };
  var TABS = [['search', '搜索'], ['bookmarks', '书签'], ['settings', '设置']];
  var TOC_SOURCE_LABEL = {
    'epub-nav': 'EPUB3 原生目录 (nav)', 'epub-ncx': 'EPUB2 目录 (ncx)',
    'spine': 'EPUB 文档顺序', 'markdown-heading': 'Markdown 标题',
    'regex': '文本规则识别', 'single': '未识别到分章，按全文显示'
  };
  var DEFAULT_SETTINGS = {
    theme: 'paper', fontSize: 19, fontFamily: 'system', lineHeight: 1.9,
    letterSpacing: 0, paraSpacing: 0.9, pageWidth: 760,
    restoreScroll: true, moyuOpacity: 0.88, moyuAutoHide: true,
    moyuAlwaysOnTop: true, moyuClickThrough: false
  };

  var S = {
    view: 'shelf', books: [], book: null, bookId: null, chapterIndex: 0,
    settings: null, progress: {}, bookmarks: [], rightPanel: null,
    searchQuery: '', highlightQuery: '', moyu: false,
    saveTimer: null, settingsTimer: null, moyuTimer: null
  };

  /* ---------------- 工具 ---------------- */

  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts), now = new Date();
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    if (d.toDateString() === now.toDateString()) return '今天 ' + p(d.getHours()) + ':' + p(d.getMinutes());
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtSize(n) {
    if (!n) return '—';
    return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  }
  function fmtNum(n) { return n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : String(n || 0); }
  function fmtVal(v, u) {
    if (u === '%') return Math.round(v * 100) + '%';
    if (u === '') return String(Math.round(v * 100) / 100);
    return (Math.round(v * 10) / 10) + u;
  }
  function hashHue(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
    return h % 360;
  }

  function toast(msg, type, ms) {
    var d = document.createElement('div');
    d.className = 'toast ' + (type || 'info');
    d.textContent = msg;
    $('toastHost').appendChild(d);
    var t = setTimeout(function () { d.style.opacity = '0'; setTimeout(function () { d.remove(); }, 240); }, ms || 3400);
    d.addEventListener('click', function () { clearTimeout(t); d.remove(); });
    return d;
  }
  function toastRemove(d) { if (d && d.parentNode) d.remove(); }

  function showModal(opts) {
    var host = $('modalHost');
    host.innerHTML = '<div class="modal-mask"><div class="modal" style="max-width:' + (opts.width || 520) + 'px">' +
      '<div class="modal-head"><h3>' + esc(opts.title) + '</h3><button class="modal-x">×</button></div>' +
      '<div class="modal-body">' + opts.body + '</div>' +
      '<div class="modal-foot"></div></div></div>';
    var root = host.firstElementChild;
    function close() { host.innerHTML = ''; }
    // root 本身就是 .modal-mask；querySelector 只查后代、找不到自身，
    // 之前写成 root.querySelector('.modal-mask') 会返回 null 并抛异常，
    // 导致下面的 × 关闭按钮与底部按钮全部没绑定上（设置弹窗关不掉）。
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
    root.querySelector('.modal-x').onclick = close;
    var foot = root.querySelector('.modal-foot');
    (opts.buttons || [{ label: '关闭' }]).forEach(function (b) {
      var btn = document.createElement('button');
      btn.className = 'btn ' + (b.cls || (b.primary ? 'primary' : ''));
      btn.textContent = b.label;
      btn.onclick = function () { if (b.onClick) b.onClick(root, close); else close(); };
      foot.appendChild(btn);
    });
    if (opts.onOpen) opts.onOpen(root, close);
    return { root: root, close: close };
  }

  /* ---------------- 设置 ---------------- */

  function applySettings() {
    var st = document.documentElement.style, s = S.settings;
    document.documentElement.setAttribute('data-theme', s.theme);
    st.setProperty('--fs', s.fontSize + 'px');
    st.setProperty('--lh', s.lineHeight);
    st.setProperty('--ls', s.letterSpacing + 'px');
    st.setProperty('--p-spacing', s.paraSpacing + 'em');
    st.setProperty('--page-width', s.pageWidth + 'px');
    st.setProperty('--reader-font', FONTS[s.fontFamily] || FONTS.system);
  }
  function saveSettings() {
    clearTimeout(S.settingsTimer);
    S.settingsTimer = setTimeout(function () { DB.putSettings(S.settings).catch(function () {}); }, 200);
  }
  function rangeRow(label, key, min, max, step, val, unit) {
    return '<div class="set-row"><label>' + label + '</label>' +
      '<input type="range" data-set="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '">' +
      '<span data-val="' + key + '" style="min-width:46px;text-align:right;color:var(--accent)">' + fmtVal(val, unit) + '</span></div>';
  }
  function buildSettingsHtml() {
    var s = S.settings;
    return '<div class="settings-box">' +
      '<div class="set-group"><h4>主题</h4><div class="theme-row">' +
        THEMES.map(function (t) { return '<button class="theme-chip' + (s.theme === t.id ? ' on' : '') + '" data-theme="' + t.id + '">' + t.label + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="set-group"><h4>字体</h4><select data-set="fontFamily">' +
        Object.keys(FONTS).map(function (k) { return '<option value="' + k + '"' + (s.fontFamily === k ? ' selected' : '') + '>' + FONT_LABEL[k] + '</option>'; }).join('') +
      '</select></div>' +
      rangeRow('字号', 'fontSize', 14, 34, 1, s.fontSize, 'px') +
      rangeRow('行距', 'lineHeight', 1.4, 2.6, 0.1, s.lineHeight, '') +
      rangeRow('字距', 'letterSpacing', 0, 3, 0.1, s.letterSpacing, 'px') +
      rangeRow('段距', 'paraSpacing', 0.3, 2, 0.1, s.paraSpacing, 'em') +
      rangeRow('正文宽度', 'pageWidth', 560, 1100, 20, s.pageWidth, 'px') +
      '<div class="set-group"><h4>阅读</h4><label class="set-check"><input type="checkbox" data-set="restoreScroll"' + (s.restoreScroll ? ' checked' : '') + '> 打开书籍时恢复上次位置</label></div>' +
      '<div class="set-group"><h4>摸鱼模式</h4>' +
        '<label class="set-check"><input type="checkbox" data-set="moyuAutoHide"' + (s.moyuAutoHide ? ' checked' : '') + '> 工具条 3 秒无操作自动隐藏</label>' +
        '<label class="set-check"><input type="checkbox" data-set="moyuAlwaysOnTop"' + (s.moyuAlwaysOnTop ? ' checked' : '') + '> 窗口始终置顶</label>' +
        '<label class="set-check"><input type="checkbox" data-set="moyuClickThrough"' + (s.moyuClickThrough ? ' checked' : '') + '> 鼠标穿透（窗口不再响应点击）</label>' +
        rangeRow('默认透明度', 'moyuOpacity', 0.15, 1, 0.01, s.moyuOpacity, '%') +
      '</div>' +
      '<div class="set-group"><h4>快捷键（桌面版全局可用）</h4><table class="kbd-table">' +
        '<tr><td>Ctrl+Alt+Q</td><td>进入 / 退出摸鱼模式</td></tr>' +
        '<tr><td>Ctrl+Alt+H</td><td>老板键：瞬间隐藏 / 显示窗口</td></tr>' +
        '<tr><td>Ctrl+Alt+C</td><td>切换鼠标穿透</td></tr>' +
        '<tr><td>Ctrl+Alt+- / =</td><td>降低 / 提高透明度</td></tr>' +
        '<tr><td>Esc</td><td>退出摸鱼 / 关闭面板 / 返回书架</td></tr>' +
        '<tr><td>Ctrl+F / Ctrl+B</td><td>全文搜索 / 添加书签</td></tr>' +
        '<tr><td>← / →</td><td>上一章 / 下一章</td></tr>' +
      '</table></div>' +
      '<div class="set-group"><h4>数据</h4><button class="btn danger" data-action="clearAll" style="font-size:12px">清空书架与全部进度</button>' +
        '<p class="hint" style="margin-top:8px">书籍、进度、书签均存于本机 IndexedDB，不会上传；磁盘原文件不会被删除。</p></div>' +
      '</div>';
  }
  function syncSettingsUI(root) {
    root.querySelectorAll('[data-theme]').forEach(function (b) { b.classList.toggle('on', b.dataset.theme === S.settings.theme); });
    root.querySelectorAll('[data-set]').forEach(function (el) {
      var k = el.dataset.set, v = S.settings[k];
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
      var lab = root.querySelector('[data-val="' + k + '"]');
      if (lab) lab.textContent = fmtVal(v, UNITS[k] || '');
    });
  }
  function bindSettings(root) {
    root.querySelectorAll('[data-theme]').forEach(function (b) {
      b.onclick = function () { S.settings.theme = b.dataset.theme; applySettings(); saveSettings(); syncSettingsUI(root); };
    });
    root.querySelectorAll('[data-set]').forEach(function (el) {
      var key = el.dataset.set;
      var handler = function () {
        var v = el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value);
        S.settings[key] = v; applySettings(); saveSettings(); syncSettingsUI(root);
        if (key === 'moyuOpacity') {
          $('moyuOpacity').value = Math.round(v * 100);
          $('moyuOpacityVal').textContent = Math.round(v * 100) + '%';
          if (S.moyu && IS_E) API.moyuSetOpacity(v);
        }
        if (key === 'moyuAlwaysOnTop' && S.moyu && IS_E) API.setAlwaysOnTop(v);
        if (key === 'moyuClickThrough' && S.moyu && IS_E) API.setClickThrough(v);
      };
      if (el.type === 'checkbox' || el.tagName === 'SELECT') el.onchange = handler; else el.oninput = handler;
    });
    var clr = root.querySelector('[data-action="clearAll"]');
    if (clr) clr.onclick = confirmClearAll;
  }
  function confirmClearAll() {
    showModal({
      title: '清空所有数据？', width: 460,
      body: '<p>将删除书架中的全部书籍、阅读进度与书签，<b>此操作不可恢复</b>。</p><p class="hint">磁盘上的原始文件不会被删除。</p>',
      buttons: [{ label: '取消' }, {
        label: '确认清空', cls: 'danger', onClick: async function (root, close) {
          close();
          await DB.clearAll();
          S.books = []; S.progress = {}; S.bookmarks = []; S.book = null; S.bookId = null;
          if (S.moyu) leaveMoyu();
          switchView('shelf');
          await renderShelf();
          toast('已清空全部数据', 'success');
        }
      }]
    });
  }

  /* ---------------- 书架 ---------------- */

  async function renderShelf() {
    var ps = await DB.getAllProgress().catch(function () { return []; }) || [];
    S.progress = {};
    ps.forEach(function (p) { S.progress[p.bookId] = p; });
    S.books.sort(function (a, b) {
      var la = (S.progress[a.id] || {}).lastReadAt || a.importedAt || 0;
      var lb = (S.progress[b.id] || {}).lastReadAt || b.importedAt || 0;
      return lb - la;
    });

    $('bookGrid').innerHTML = S.books.map(function (b) {
      var p = S.progress[b.id];
      var pct = p ? Math.min(100, Math.round(p.percent || 0)) : 0;
      var hue = hashHue(b.title || b.fileName || 'x');
      var readTo = p ? (b.chapters[p.chapterIndex] || {}).title || '' : '未开始阅读';
      return '<div class="book-card" data-id="' + esc(b.id) + '">' +
        '<div class="cover" style="background:linear-gradient(145deg,hsl(' + hue + ',30%,34%),hsl(' + ((hue + 42) % 360) + ',26%,17%))">' +
          '<span class="cover-fmt">' + esc(String(b.format || '').toUpperCase()) + '</span>' +
          '<span class="cover-title">' + esc(b.title) + '</span>' +
          '<span class="cover-author">' + esc(b.author || '') + '</span>' +
        '</div>' +
        '<div class="book-meta">' +
          '<div class="book-name" title="' + esc(b.title) + '">' + esc(b.title) + '</div>' +
          '<div class="book-sub">' + esc(fmtSize(b.fileSize)) + ' · ' + b.chapterCount + ' 章 · ' + esc(fmtNum(b.wordCount)) + ' 字</div>' +
          '<div class="book-progress"><div style="width:' + pct + '%"></div></div>' +
          '<div class="book-foot"><span title="' + esc(readTo) + '">' + esc(readTo) + '</span><span>' + (p ? esc(fmtTime(p.lastReadAt)) : '') + '</span></div>' +
        '</div>' +
        '<div class="book-ops">' +
          '<button data-op="open">继续阅读</button><button data-op="reparse">重解析</button><button data-op="remove">移除</button>' +
        '</div></div>';
    }).join('');

    $('emptyShelf').style.display = S.books.length ? 'none' : 'block';
    $('shelfSub').textContent = S.books.length
      ? '共 ' + S.books.length + ' 本 · 全部数据保存在本机，不上传、不联网'
      : '所有书籍都保存在本机，不上传、不联网';

    var banner = $('resumeBanner'), last = S.books[0], lp = last && S.progress[last.id];
    if (last && lp) {
      banner.hidden = false;
      banner.innerHTML = '<div class="rb-text">继续阅读 <b>' + esc(last.title) + '</b> · ' +
        esc((last.chapters[lp.chapterIndex] || {}).title || '') + ' · 已读 ' + Math.round(lp.percent || 0) + '%</div>' +
        '<button class="btn primary" id="btnResume">继续阅读 →</button>';
      $('btnResume').onclick = function () { openBook(last.id); };
    } else { banner.hidden = true; banner.innerHTML = ''; }
  }

  function confirmRemove(id) {
    var b = S.books.find(function (x) { return x.id === id; });
    if (!b) return;
    showModal({
      title: '移除书籍', width: 460,
      body: '<p>确定从书架移除《' + esc(b.title) + '》吗？</p><p class="hint">阅读进度与该书书签会一并删除，磁盘原文件不受影响。</p>',
      buttons: [{ label: '取消' }, {
        label: '移除', cls: 'danger', onClick: async function (root, close) {
          close();
          await DB.deleteBook(id);
          await DB.deleteProgress(id);
          var bms = await DB.getBookmarks(id).catch(function () { return []; });
          for (var i = 0; i < bms.length; i++) await DB.deleteBookmark(bms[i].id);
          S.books = S.books.filter(function (x) { return x.id !== id; });
          if (S.bookId === id) { S.book = null; S.bookId = null; }
          await renderShelf();
          toast('已移除《' + b.title + '》', 'success');
        }
      }]
    });
  }

  function reparseBook(id) {
    var b = S.books.find(function (x) { return x.id === id; });
    if (!b) return;
    if (!b.filePath || !IS_E) { toast('该书没有本地源文件（粘贴 / 示例书籍），无法重新解析', 'warn'); return; }
    var opts = NP.ENCODING_OPTIONS.map(function (o) {
      return '<option value="' + o.id + '"' + (o.id === 'auto' ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('');
    showModal({
      title: '重新解析《' + b.title + '》', width: 500,
      body: '<p class="hint">当前编码：' + esc(b.encoding || '未知') + '。若正文乱码，可指定编码重新解析；章节与正文会更新，阅读进度保留。</p>' +
        '<div class="form-row"><label>编码</label><select id="reEnc">' + opts + '</select></div>',
      buttons: [{ label: '取消' }, {
        label: '重新解析', primary: true, onClick: function (root, close) {
          var enc = $('reEnc').value;
          close();
          var ov = {}; ov[b.fileName] = { encoding: enc };
          doImport([{ path: b.filePath, name: b.fileName }], ov);
        }
      }]
    });
  }

  /* ---------------- 导入 ---------------- */

  async function doImport(sources, overrides) {
    if (!sources || !sources.length) return;
    var loading = toast('正在解析 ' + sources.length + ' 个文件…', 'info', 60000);
    var books = [], errors = [];
    try {
      if (IS_E) {
        var res = await API.parseFiles(sources.map(function (s) { return s.path; }).filter(Boolean), overrides || {});
        books = res.books || []; errors = res.errors || [];
      } else {
        for (var i = 0; i < sources.length; i++) {
          var s = sources[i];
          try {
            var buf = await s.file.arrayBuffer();
            var bk = await NP.parseBook(new Uint8Array(buf), s.name, (overrides || {})[s.name] || {});
            bk.id = 'web-' + NP.hashId(s.name + '|' + buf.byteLength);
            bk.filePath = ''; bk.importedAt = Date.now();
            books.push(bk);
          } catch (e) {
            errors.push({ fileName: s.name, filePath: '', code: e.code || 'UNKNOWN', message: e.message || String(e) });
          }
        }
      }
    } catch (e) {
      errors.push({ fileName: '导入过程', filePath: '', code: 'IMPORT_FAILED', message: e.message || String(e) });
    }
    toastRemove(loading);

    for (var k = 0; k < books.length; k++) {
      var b = books[k];
      await DB.putBook(b);
      var idx = S.books.findIndex(function (x) { return x.id === b.id; });
      if (idx >= 0) S.books[idx] = b; else S.books.push(b);
    }
    await renderShelf();
    if (books.length) toast('成功导入 ' + books.length + ' 本：' + books.slice(0, 2).map(function (x) { return x.title; }).join('、') + (books.length > 2 ? ' 等' : ''), 'success', 4200);
    books.forEach(function (bk) { (bk.warnings || []).forEach(function (w) { toast(bk.title + '：' + w, 'warn', 7000); }); });
    if (errors.length) showImportErrors(errors, sources, overrides || {});
  }

  function showImportErrors(errors, sources, overrides) {
    var opts = NP.ENCODING_OPTIONS.map(function (o) { return '<option value="' + o.id + '">' + esc(o.label) + '</option>'; }).join('');
    var rows = errors.map(function (e, i) {
      return '<tr data-i="' + i + '"><td>' + esc(e.fileName) + '</td><td>' + esc(e.message) + '</td>' +
        '<td><select class="retry-enc">' + opts + '</select></td></tr>';
    }).join('');
    showModal({
      title: '部分文件导入失败（' + errors.length + '）', width: 780,
      body: '<p class="hint">常见原因：EPUB 结构损坏 / 受 DRM 保护 / 编码识别偏差导致乱码。可指定编码后仅重试失败文件。</p>' +
        '<table class="err-table"><thead><tr><th style="width:26%">文件</th><th style="width:48%">原因</th><th>指定编码</th></tr></thead><tbody>' + rows + '</tbody></table>',
      buttons: [{ label: '关闭' }, {
        label: '重试所选编码', primary: true, onClick: function (root, close) {
          var ov = Object.assign({}, overrides);
          root.querySelectorAll('tbody tr').forEach(function (tr) {
            var name = errors[+tr.dataset.i].fileName;
            ov[name] = Object.assign({}, ov[name], { encoding: tr.querySelector('.retry-enc').value });
          });
          var failed = {}; errors.forEach(function (e) { failed[e.fileName] = 1; });
          var retry = sources.filter(function (s) { return failed[s.name]; });
          close();
          if (retry.length) doImport(retry, ov);
        }
      }]
    });
  }

  async function createBookFromText(title, text, fmt) {
    var fileName = (title || '未命名').replace(/[\\/:*?"<>|]/g, '_') + '.' + fmt;
    var b = await NP.parseBook(new TextEncoder().encode(text), fileName, { title: title, minChars: 0 });
    b.id = 'local-' + NP.hashId(fileName + '|' + Date.now());
    b.filePath = ''; b.importedAt = Date.now();
    return b;
  }

  /* ---------------- 阅读 ---------------- */

  function switchView(v) {
    S.view = v;
    $('shelfView').classList.toggle('active', v === 'shelf');
    $('readerView').classList.toggle('active', v === 'reader');
    if (v === 'shelf') {
      if (S.moyu) leaveMoyu();
      S.highlightQuery = '';
      closeRightPanel();
      $('tbTitle').textContent = '本地小说阅读器';
      renderShelf();
    }
  }

  async function openBook(id, chapterIndex, scrollTop, scrollRatio) {
    var b = S.books.find(function (x) { return x.id === id; }) || await DB.getBook(id);
    if (!b) { toast('书籍不存在或已被移除', 'error'); return; }
    if (S.bookId && S.view === 'reader') saveProgress();
    S.book = b; S.bookId = id;

    var p = null;
    if (chapterIndex == null && S.settings.restoreScroll) p = S.progress[id] || await DB.getProgress(id);
    var target = chapterIndex != null ? chapterIndex : (p ? p.chapterIndex : 0) || 0;
    var restore = chapterIndex != null
      ? { top: scrollTop || 0, ratio: scrollRatio || 0 }
      : (p ? { top: p.scrollTop || 0, ratio: p.scrollRatio || 0 } : { top: 0, ratio: 0 });

    switchView('reader');
    $('readerTitle').textContent = b.title;
    $('tocFilter').value = '';
    $('tocPanel').classList.add('open');
    renderChapter(target, { restore: restore });
    if (S.rightPanel) renderRightPanel();
    await loadBookmarks();
  }

  function renderChapter(idx, opts) {
    opts = opts || {};
    var b = S.book;
    if (!b) return;
    idx = Math.max(0, Math.min(b.chapters.length - 1, idx));
    S.chapterIndex = idx;
    var ch = b.chapters[idx];
    $('chapterContent').innerHTML = ch.html || NP.textToHtml(ch.text || '');
    $('chapterLabel').textContent = '第 ' + (idx + 1) + ' / ' + b.chapters.length + ' 章 · ' + ch.title;
    $('tbTitle').textContent = b.title + ' — ' + ch.title;
    $('readingScroll').scrollTop = 0;
    if (S.highlightQuery) applyHighlight(S.highlightQuery);
    renderToc();
    updateProgressUI();
    if (opts.restore) {
      requestAnimationFrame(function () { setTimeout(function () { restoreScroll(opts.restore); }, 60); });
    } else {
      saveProgress();
    }
  }

  function restoreScroll(r) {
    var el = $('readingScroll');
    var max = Math.max(0, el.scrollHeight - el.clientHeight);
    var target = (r && r.ratio > 0) ? r.ratio * max : ((r && r.top) || 0);
    el.scrollTop = Math.max(0, Math.min(max, target));
    if (S.highlightQuery) {
      var mk = $('chapterContent').querySelector('mark');
      if (mk) mk.scrollIntoView({ block: 'center' });
    }
    updateProgressUI();
    saveProgress();
  }

  function stepChapter(d) {
    if (!S.book) return;
    var n = S.chapterIndex + d;
    if (n < 0) { toast('已经是第一章了', 'warn'); return; }
    if (n >= S.book.chapters.length) { toast('已经是最后一章了', 'warn'); return; }
    renderChapter(n);
  }

  function updateProgressUI() {
    if (!S.book) return;
    var el = $('readingScroll');
    var max = Math.max(0, el.scrollHeight - el.clientHeight);
    var ratio = max > 0 ? el.scrollTop / max : 0;
    var total = S.book.chapters.length;
    var v = total ? Math.min(100, ((S.chapterIndex + ratio) / total) * 100) : 0;
    $('progressBar').style.width = v + '%';
    $('progressText').textContent = '第 ' + (S.chapterIndex + 1) + ' / ' + total + ' 章 · ' + Math.round(v) + '% · ' + S.book.chapters[S.chapterIndex].title;
  }

  function saveProgress() {
    if (!S.bookId || !S.book || S.view !== 'reader') return;
    var el = $('readingScroll');
    var max = Math.max(0, el.scrollHeight - el.clientHeight);
    var ratio = max > 0 ? el.scrollTop / max : 0;
    var total = S.book.chapters.length;
    var pct = total ? Math.min(100, Math.round(((S.chapterIndex + ratio) / total) * 1000) / 10) : 0;
    var p = {
      bookId: S.bookId, chapterIndex: S.chapterIndex, scrollTop: el.scrollTop,
      scrollRatio: ratio, percent: pct, lastReadAt: Date.now()
    };
    S.progress[S.bookId] = p;
    DB.putProgress(p).catch(function () {});
    updateProgressUI();
  }

  function renderToc() {
    var b = S.book;
    if (!b) return;
    var f = ($('tocFilter').value || '').trim().toLowerCase();
    var items = b.chapters.map(function (c, i) { return { i: i, t: c.title }; })
      .filter(function (x) { return !f || x.t.toLowerCase().indexOf(f) >= 0; });
    $('tocList').innerHTML = items.length
      ? items.map(function (x) { return '<button class="toc-item' + (x.i === S.chapterIndex ? ' on' : '') + '" data-i="' + x.i + '">' + esc((x.i + 1) + '. ' + x.t) + '</button>'; }).join('')
      : '<div class="toc-empty">没有匹配的章节</div>';
    $('tocList').querySelectorAll('.toc-item').forEach(function (btn) {
      btn.onclick = function () {
        renderChapter(+btn.dataset.i);
        if (S.moyu) closeMoyuToc();
      };
    });
    $('tocSource').textContent = '目录来源：' + (TOC_SOURCE_LABEL[b.tocSource] || b.tocSource || '—') + ' · 共 ' + b.chapters.length + ' 章';
  }

  /* ---------------- 搜索与高亮 ---------------- */

  function clearHighlight(root) {
    root.querySelectorAll('mark').forEach(function (m) {
      m.parentNode.replaceChild(document.createTextNode(m.textContent), m);
    });
    root.normalize();
  }
  function applyHighlight(q) {
    var root = $('chapterContent');
    clearHighlight(root);
    if (!q) return;
    var ql = q.toLowerCase();
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    var nodes = [], n;
    while ((n = walker.nextNode())) if (n.nodeValue.toLowerCase().indexOf(ql) >= 0) nodes.push(n);
    nodes.forEach(function (node) {
      var text = node.nodeValue, lower = text.toLowerCase(), pos, last = 0;
      var frag = document.createDocumentFragment();
      while ((pos = lower.indexOf(ql, last)) >= 0) {
        if (pos > last) frag.appendChild(document.createTextNode(text.slice(last, pos)));
        var mk = document.createElement('mark');
        mk.textContent = text.slice(pos, pos + q.length);
        frag.appendChild(mk);
        last = pos + q.length;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
  }

  function runSearch(q) {
    S.searchQuery = q || '';
    var host = $('searchResults');
    if (!host) return;
    if (!q || !S.book) { host.innerHTML = '<p class="hint">输入关键词，跨章节检索全书。</p>'; return; }
    var ql = q.toLowerCase(), res = [], limit = 300;
    for (var i = 0; i < S.book.chapters.length && res.length < limit; i++) {
      var t = S.book.chapters[i].text, tl = t.toLowerCase(), pos = 0;
      while ((pos = tl.indexOf(ql, pos)) >= 0 && res.length < limit) {
        var start = Math.max(0, pos - 24), end = Math.min(t.length, pos + q.length + 36);
        res.push({ chapterIndex: i, snippet: (start > 0 ? '…' : '') + t.slice(start, end).replace(/\s+/g, ' ') + (end < t.length ? '…' : '') });
        pos += q.length;
      }
    }
    host.innerHTML = '<div class="panel-summary">共找到 ' + res.length + ' 处' + (res.length >= limit ? '（仅显示前 ' + limit + ' 处）' : '') + '</div>' +
      (res.length ? res.map(function (r, k) {
        return '<div class="result-item" data-k="' + k + '"><div class="result-ch">' + esc(S.book.chapters[r.chapterIndex].title) + '</div>' +
          '<div class="result-sn">' + esc(r.snippet) + '</div></div>';
      }).join('') : '<p class="hint">没有找到匹配内容。</p>') +
      (res.length ? '<button class="btn" id="btnClearHl" style="font-size:12px">清除高亮</button>' : '');
    host.querySelectorAll('.result-item').forEach(function (it) {
      it.onclick = function () {
        var r = res[+it.dataset.k];
        S.highlightQuery = q;
        renderChapter(r.chapterIndex, { restore: { top: 0, ratio: 0 } });
        setTimeout(function () {
          var mk = $('chapterContent').querySelector('mark');
          if (mk) mk.scrollIntoView({ block: 'center' });
        }, 80);
      };
    });
    var c = $('btnClearHl');
    if (c) c.onclick = function () { S.highlightQuery = ''; clearHighlight($('chapterContent')); toast('已清除高亮'); };
  }

  /* ---------------- 书签 ---------------- */

  async function loadBookmarks() {
    S.bookmarks = await DB.getBookmarks(S.bookId).catch(function () { return []; }) || [];
    if (S.rightPanel === 'bookmarks') renderRightPanel();
  }
  function addBookmark() {
    if (!S.book) { toast('请先打开一本书', 'warn'); return; }
    var el = $('readingScroll');
    var max = Math.max(0, el.scrollHeight - el.clientHeight);
    var ratio = max > 0 ? el.scrollTop / max : 0;
    var ch = S.book.chapters[S.chapterIndex];
    var approx = Math.floor(ratio * Math.max(0, ch.text.length - 70));
    var bm = {
      id: 'bm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      bookId: S.bookId, chapterIndex: S.chapterIndex, chapterTitle: ch.title,
      scrollTop: el.scrollTop, scrollRatio: ratio,
      excerpt: (ch.text.slice(approx, approx + 70) || ch.title).replace(/\s+/g, ' ').trim(),
      createdAt: Date.now()
    };
    DB.addBookmark(bm).then(async function () {
      await loadBookmarks();
      toast('已添加书签：' + ch.title, 'success');
    }).catch(function (e) { toast('书签保存失败：' + e.message, 'error'); });
  }

  /* ---------------- 右栏 ---------------- */

  function openRightPanel(tab) {
    S.rightPanel = tab;
    $('rightPanel').classList.add('open');
    $('rightHead').innerHTML = TABS.map(function (t) {
      return '<button data-tab="' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
    }).join('');
    $('rightHead').querySelectorAll('button').forEach(function (b) { b.onclick = function () { openRightPanel(b.dataset.tab); }; });
    renderRightPanel();
  }
  function closeRightPanel() {
    S.rightPanel = null;
    $('rightPanel').classList.remove('open');
  }
  function renderRightPanel() {
    if (!S.rightPanel) return;
    var body = $('rightBody');
    if (S.rightPanel === 'search') {
      body.innerHTML = '<input type="text" id="searchInput" placeholder="输入关键词，跨章节检索" value="' + esc(S.searchQuery) + '">' +
        '<div id="searchResults" style="margin-top:12px"></div>';
      var inp = $('searchInput'), timer;
      inp.oninput = function () { clearTimeout(timer); timer = setTimeout(function () { runSearch(inp.value.trim()); }, 260); };
      inp.onkeydown = function (e) { if (e.key === 'Enter') { clearTimeout(timer); runSearch(inp.value.trim()); } };
      runSearch(S.searchQuery);
      setTimeout(function () { inp.focus(); }, 40);
    } else if (S.rightPanel === 'bookmarks') {
      var list = S.bookmarks || [];
      body.innerHTML = '<div class="panel-summary">共 ' + list.length + ' 个书签 · <button class="btn" id="bmAdd" style="padding:4px 9px;font-size:11px">＋ 添加当前位置</button></div>' +
        (list.length ? list.map(function (bm) {
          return '<div class="bm-item" data-id="' + esc(bm.id) + '">' +
            '<div class="bm-top"><span>' + esc(bm.chapterTitle || '') + '</span><span>' + esc(fmtTime(bm.createdAt)) + '</span></div>' +
            '<div class="bm-excerpt">' + esc(bm.excerpt || '') + '…</div>' +
            '<div class="bm-foot"><button data-act="jump">跳转</button><button data-act="del">删除</button></div></div>';
        }).join('') : '<p class="hint">还没有书签。阅读时按 Ctrl+B 或点击 🔖 记录当前位置。</p>');
      var add = body.querySelector('#bmAdd');
      if (add) add.onclick = addBookmark;
      body.querySelectorAll('.bm-item').forEach(function (it) {
        var bm = list.find(function (x) { return x.id === it.dataset.id; });
        it.querySelector('[data-act="jump"]').onclick = function () {
          S.highlightQuery = '';
          openBook(bm.bookId, bm.chapterIndex, bm.scrollTop, bm.scrollRatio);
        };
        it.querySelector('[data-act="del"]').onclick = async function () {
          await DB.deleteBookmark(bm.id);
          await loadBookmarks();
          toast('已删除书签');
        };
      });
    } else if (S.rightPanel === 'settings') {
      body.innerHTML = buildSettingsHtml();
      bindSettings(body);
    }
  }

  /* ---------------- 摸鱼模式 ---------------- */

  function showMoyuBar() {
    clearTimeout(S.moyuTimer);
    $('moyuBar').classList.remove('hidden');
    if (!S.moyu || !S.settings.moyuAutoHide) return;
    S.moyuTimer = setTimeout(function () { if (S.moyu) $('moyuBar').classList.add('hidden'); }, 3200);
  }
  function closeMoyuToc() { var p = $('moyuTocPop'); if (p) p.remove(); }
  function showMoyuToc() {
    closeMoyuToc();
    if (!S.book) return;
    var pop = document.createElement('div');
    pop.className = 'moyu-toc-pop';
    pop.id = 'moyuTocPop';
    pop.innerHTML = S.book.chapters.map(function (c, i) {
      return '<button data-i="' + i + '" class="' + (i === S.chapterIndex ? 'on' : '') + '">' + esc((i + 1) + '. ' + c.title) + '</button>';
    }).join('');
    document.body.appendChild(pop);
    pop.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { renderChapter(+b.dataset.i); closeMoyuToc(); showMoyuBar(); };
    });
  }

  function enterMoyu() {
    if (!S.book) { toast('请先打开一本书再进入摸鱼模式', 'warn'); return; }
    var top = $('readingScroll').scrollTop;
    S.moyu = true;
    document.body.classList.add('moyu');
    closeRightPanel();
    closeMoyuToc();
    $('tocPanel').classList.remove('open');
    $('moyuOpacity').value = Math.round(S.settings.moyuOpacity * 100);
    $('moyuOpacityVal').textContent = Math.round(S.settings.moyuOpacity * 100) + '%';
    $('moyuThrough').classList.toggle('on', !!S.settings.moyuClickThrough);
    if (IS_E) {
      API.moyuEnter(S.settings.moyuOpacity);
      API.setClickThrough(!!S.settings.moyuClickThrough);
      API.setAlwaysOnTop(!!S.settings.moyuAlwaysOnTop);
    } else {
      toast('浏览器模式为模拟透明：用 npm start 启动桌面版可获得真实透明窗口', 'warn', 5000);
    }
    requestAnimationFrame(function () { setTimeout(function () { $('readingScroll').scrollTop = top; }, 80); });
    showMoyuBar();
    toast('摸鱼模式已开启 · Esc / Ctrl+Alt+Q 快速恢复', 'info', 3800);
  }
  function leaveMoyu() {
    if (!S.moyu) return;
    var top = $('readingScroll').scrollTop;
    S.moyu = false;
    document.body.classList.remove('moyu');
    clearTimeout(S.moyuTimer);
    $('moyuBar').classList.remove('hidden');
    closeMoyuToc();
    if (IS_E) API.moyuLeave();
    requestAnimationFrame(function () { setTimeout(function () { $('readingScroll').scrollTop = top; }, 80); });
  }
  function adjustOpacity(d) {
    var v = Math.max(0.15, Math.min(1, (S.settings.moyuOpacity || 0.88) + d));
    S.settings.moyuOpacity = v; saveSettings();
    $('moyuOpacity').value = Math.round(v * 100);
    $('moyuOpacityVal').textContent = Math.round(v * 100) + '%';
    if (S.moyu && IS_E) API.moyuSetOpacity(v);
    if (S.moyu) showMoyuBar();
  }
  function toggleThrough() {
    S.settings.moyuClickThrough = !S.settings.moyuClickThrough; saveSettings();
    $('moyuThrough').classList.toggle('on', S.settings.moyuClickThrough);
    if (IS_E) API.setClickThrough(S.settings.moyuClickThrough);
    toast(S.settings.moyuClickThrough
      ? '鼠标穿透已开启：窗口不再响应点击，用 Ctrl+Alt+C 或 Ctrl+Alt+Q 关闭'
      : '鼠标穿透已关闭', S.settings.moyuClickThrough ? 'warn' : 'success', 4200);
  }

  /* ---------------- 事件绑定 ---------------- */

  function registerShortcuts() {
    if (!IS_E) return;
    API.on('shortcut:moyu-toggle', function () { S.moyu ? leaveMoyu() : enterMoyu(); });
    API.on('shortcut:boss-toggle', function () { /* 主进程已处理显隐 */ });
    API.on('shortcut:clickthrough-toggle', function () { if (!S.moyu) enterMoyu(); toggleThrough(); });
    API.on('shortcut:opacity-delta', function (d) { if (!S.moyu) enterMoyu(); adjustOpacity(d); });
    API.on('window:maximized-changed', function (m) { document.body.classList.toggle('maximized', !!m); });
    // 最小化到托盘 / 退出前，主进程会通知这里把阅读进度落盘
    API.on('app:before-hide', function () { if (S.view === 'reader') saveProgress(); });
  }

  function bind() {
    // 标题栏窗口控制
    $('titlebar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-win]');
      if (!b || !IS_E) return;
      if (b.dataset.win === 'minimize') API.winMinimize();
      else if (b.dataset.win === 'maximize') API.winMaximize();
      else if (b.dataset.win === 'close') { saveProgress(); API.winClose(); }
    });
    $('titlebar').addEventListener('dblclick', function (e) {
      if (!IS_E || e.target.closest('[data-win]')) return;
      API.winMaximize();
    });

    // 书架操作
    $('btnImport').onclick = async function () {
      if (IS_E) {
        var paths = await API.openFiles();
        if (paths && paths.length) doImport(paths.map(function (p) { return { path: p, name: p.split(/[\\/]/).pop() }; }));
      } else $('fileInput').click();
    };
    $('fileInput').onchange = function () {
      var files = Array.from(this.files || []);
      this.value = '';
      if (files.length) doImport(files.map(function (f) { return { path: '', file: f, name: f.name }; }));
    };
    $('btnPaste').onclick = function () {
      showModal({
        title: '粘贴文本建书', width: 640,
        body: '<div class="form-row"><label>书名</label><input id="pTitle" type="text" placeholder="例如：我的读书笔记" value="粘贴文本"></div>' +
          '<div class="form-row"><label>格式</label><select id="pFmt"><option value="txt">TXT（按「第X章」识别目录）</option><option value="md">Markdown（按 # 标题识别目录）</option></select></div>' +
          '<div class="form-row"><label>正文</label><textarea id="pText" placeholder="在此粘贴小说正文…"></textarea></div>',
        buttons: [{ label: '取消' }, {
          label: '创建并阅读', primary: true, onClick: async function (root, close) {
            var t = $('pTitle').value.trim() || '粘贴文本', fmt = $('pFmt').value, txt = $('pText').value;
            if (!txt.trim()) { toast('正文不能为空', 'warn'); return; }
            close();
            try {
              var b = await createBookFromText(t, txt, fmt);
              await DB.putBook(b); S.books.push(b);
              await renderShelf();
              toast('已创建《' + t + '》，共 ' + b.chapterCount + ' 章', 'success');
              await openBook(b.id);
            } catch (e) { toast('创建失败：' + e.message, 'error'); }
          }
        }]
      });
    };
    $('btnSample').onclick = async function () {
      var sm = window.SAMPLE_BOOK;
      var exist = S.books.find(function (x) { return x.title === sm.title; });
      if (exist) { toast('示例书籍已在书架，直接打开', 'info'); await openBook(exist.id); return; }
      var b = await createBookFromText(sm.title, sm.text, 'txt');
      await DB.putBook(b); S.books.push(b);
      await renderShelf();
      await openBook(b.id);
      toast('已载入示例《' + sm.title + '》，共 ' + b.chapterCount + ' 章', 'success');
    };
    $('btnSettings').onclick = function () {
      var m = showModal({ title: '设置与快捷键', width: 620, body: buildSettingsHtml(), buttons: [{ label: '完成', primary: true }] });
      bindSettings(m.root);
    };
    $('bookGrid').addEventListener('click', function (e) {
      var card = e.target.closest('.book-card');
      if (!card) return;
      var id = card.dataset.id, op = e.target.closest('[data-op]');
      if (op) {
        if (op.dataset.op === 'open') openBook(id);
        else if (op.dataset.op === 'remove') confirmRemove(id);
        else if (op.dataset.op === 'reparse') reparseBook(id);
        return;
      }
      openBook(id);
    });

    // 阅读器顶栏
    $('btnBack').onclick = function () { saveProgress(); switchView('shelf'); };
    $('btnToc').onclick = function () { $('tocPanel').classList.toggle('open'); };
    $('btnSearch').onclick = function () { openRightPanel('search'); };
    $('btnBmList').onclick = function () { openRightPanel('bookmarks'); };
    $('btnBookmark').onclick = addBookmark;
    $('btnReadSettings').onclick = function () { openRightPanel('settings'); };
    $('btnTheme').onclick = function () {
      var i = THEMES.findIndex(function (t) { return t.id === S.settings.theme; });
      var next = THEMES[(i + 1) % THEMES.length];
      S.settings.theme = next.id; applySettings(); saveSettings();
      if (S.rightPanel === 'settings') renderRightPanel();
      toast('主题：' + next.label);
    };
    $('btnMoyu').onclick = enterMoyu;
    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.close === 'left') $('tocPanel').classList.remove('open');
        else closeRightPanel();
      };
    });
    $('tocFilter').oninput = renderToc;

    // 翻章与进度
    $('btnPrevChapter').onclick = function () { stepChapter(-1); };
    $('btnNextChapter').onclick = function () { stepChapter(1); };
    $('btnPrevChapter2').onclick = function () { stepChapter(-1); };
    $('btnNextChapter2').onclick = function () { stepChapter(1); };
    $('readingScroll').addEventListener('scroll', function () {
      clearTimeout(S.saveTimer);
      S.saveTimer = setTimeout(saveProgress, 350);
      updateProgressUI();
    });

    // 摸鱼工具条
    $('moyuPrev').onclick = function () { stepChapter(-1); showMoyuBar(); };
    $('moyuNext').onclick = function () { stepChapter(1); showMoyuBar(); };
    $('moyuToc').onclick = function () { showMoyuToc(); showMoyuBar(); };
    $('moyuExit').onclick = leaveMoyu;
    $('moyuThrough').onclick = function () { toggleThrough(); showMoyuBar(); };
    $('moyuOpacity').addEventListener('input', function () {
      var v = Number(this.value) / 100;
      S.settings.moyuOpacity = v; saveSettings();
      $('moyuOpacityVal').textContent = this.value + '%';
      if (IS_E) API.moyuSetOpacity(v);
      showMoyuBar();
    });
    document.addEventListener('mousemove', function () { if (S.moyu) showMoyuBar(); });

    // 拖放导入
    var dragDepth = 0;
    document.addEventListener('dragenter', function (e) {
      e.preventDefault(); dragDepth++; $('dropOverlay').classList.add('show');
    });
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('dragleave', function () {
      dragDepth--; if (dragDepth <= 0) { dragDepth = 0; $('dropOverlay').classList.remove('show'); }
    });
    document.addEventListener('drop', function (e) {
      e.preventDefault();
      dragDepth = 0; $('dropOverlay').classList.remove('show');
      var files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) return;
      var sources = files.map(function (f) {
        var p = '';
        if (IS_E) { try { p = API.getPathForFile(f); } catch (err) { p = ''; } }
        return { path: p, file: f, name: f.name };
      });
      var ok = sources.filter(function (s) {
        var ext = (s.name.split('.').pop() || '').toLowerCase();
        return NP.SUPPORTED_EXTS.indexOf(ext) >= 0 && (IS_E ? !!s.path : !!s.file);
      });
      if (!ok.length) { toast('没有可导入的 TXT / EPUB / MD 文件', 'warn'); return; }
      if (sources.length !== ok.length) toast('已忽略 ' + (sources.length - ok.length) + ' 个不支持的文件', 'warn');
      doImport(ok);
    });

    // 键盘
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (S.moyu) { leaveMoyu(); e.preventDefault(); return; }
        if (S.rightPanel) { closeRightPanel(); return; }
        if ($('modalHost').firstElementChild) { $('modalHost').innerHTML = ''; return; }
        if (S.view === 'reader') { saveProgress(); switchView('shelf'); return; }
      }
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault(); openRightPanel('search'); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault(); addBookmark(); return;
      }
      if (typing) return;
      if (S.view === 'reader' && !S.moyu) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepChapter(-1); }
        if (e.key === 'ArrowRight') { e.preventDefault(); stepChapter(1); }
      }
    });

    window.addEventListener('beforeunload', function () { if (S.view === 'reader') saveProgress(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden && S.view === 'reader') saveProgress(); });
  }

  /* ---------------- 启动 ---------------- */

  async function init() {
    var saved = await DB.getSettings().catch(function () { return null; });
    S.settings = Object.assign({}, DEFAULT_SETTINGS, saved || {});
    applySettings();
    S.books = await DB.getBooks().catch(function () { return []; }) || [];
    if (!IS_E) {
      document.body.classList.add('no-electron');
      $('envHint').textContent = '浏览器模式：摸鱼为模拟透明，请用 npm start 启动桌面版获得真实透明窗口';
    } else {
      $('envHint').textContent = '桌面版 · Ctrl+Alt+Q 摸鱼 / Ctrl+Alt+H 老板键';
    }
    bind();
    registerShortcuts();
    await renderShelf();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
