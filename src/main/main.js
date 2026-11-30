'use strict';
const {
  app, BrowserWindow, ipcMain, dialog, globalShortcut, screen,
  Tray, Menu, nativeImage
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { parseFiles } = require('./fileService');

const IS_SMOKE = process.argv.indexOf('--smoke') >= 0;
// 自检使用独立数据目录，避免污染真实书架数据
if (IS_SMOKE) {
  try { app.setPath('userData', path.join(os.tmpdir(), 'jingdu-smoke-' + Date.now())); } catch (e) { /* noop */ }
}

let win = null;
let tray = null;
let bossHidden = false;
let clickThrough = false;
let currentOpacity = 1;
let isQuitting = false;      // true = 真正退出，允许窗口关闭
let trayTipShown = false;
const BOUNDS_FILE = path.join(app.getPath('userData'), 'window-bounds.json');

function readBounds() {
  try { return JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8')); } catch (e) { return {}; }
}
function writeBounds() {
  if (!win || win.isDestroyed()) return;
  try {
    fs.mkdirSync(path.dirname(BOUNDS_FILE), { recursive: true });
    fs.writeFileSync(BOUNDS_FILE, JSON.stringify(win.getBounds()));
  } catch (e) { /* 忽略配置写入失败 */ }
}

function createWindow() {
  const work = screen.getPrimaryDisplay().workAreaSize;
  const saved = readBounds();
  const width = Math.min(Math.max(saved.width || 1180, 820), work.width - 40);
  const height = Math.min(Math.max(saved.height || 820, 560), work.height - 40);

  win = new BrowserWindow({
    width,
    height,
    x: Number.isInteger(saved.x) ? saved.x : undefined,
    y: Number.isInteger(saved.y) ? saved.y : undefined,
    minWidth: 820,
    minHeight: 560,
    frame: false,          // 自定义标题栏
    transparent: true,     // 摸鱼模式的真实透明窗口（正常模式由 CSS 绘制不透明底色）
    hasShadow: false,
    resizable: true,
    show: false,
    title: '静读 · Novel Reader',
    icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });

  win.setMenu(null);
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.webContents.on('console-message', (event) => {
    if (!IS_SMOKE || !event || !event.message) return;
    console.log('[renderer:' + event.level + '] ' + event.message);
  });
  win.webContents.on('preload-error', (_e, p, err) => console.error('[preload-error] ' + p + ' ' + err.message));
  win.webContents.on('did-fail-load', (_e, code, desc) => console.error('[did-fail-load] ' + code + ' ' + desc));
  win.once('ready-to-show', () => { if (win) { win.show(); win.focus(); } });
  if (IS_SMOKE) runSmoke(win);
  win.on('resize', () => { if (win) win.webContents.send('window:maximized-changed', win.isMaximized()); });
  // 点标题栏 × → 最小化到托盘；只有托盘菜单「退出」或系统关机才真正关闭
  win.on('close', (e) => {
    writeBounds();
    if (isQuitting) return;
    e.preventDefault();
    hideToTray();
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!String(url).startsWith('file://')) e.preventDefault(); // 禁止跳转到外部页面
  });
}

/* ---------- 系统托盘：关闭窗口不退出程序 ---------- */

function notifySave() {
  // 隐藏 / 退出前通知渲染层把阅读进度写入 IndexedDB
  if (win && !win.isDestroyed()) {
    try { win.webContents.send('app:before-hide'); } catch (e) { /* noop */ }
  }
}

function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  try { win.setSkipTaskbar(false); } catch (e) { /* 仅部分平台支持 */ }
  bossHidden = false;
  refreshTrayMenu();
}

function hideToTray(showTip) {
  if (!win || win.isDestroyed()) return;
  notifySave();
  win.hide();
  try { win.setSkipTaskbar(true); } catch (e) { /* 仅部分平台支持 */ }
  bossHidden = true;
  refreshTrayMenu();
  if (showTip !== false && !trayTipShown && tray && !tray.isDestroyed()) {
    trayTipShown = true;
    try {
      tray.displayBalloon({
        iconType: 'info',
        title: '静读仍在后台运行',
        content: '已最小化到系统托盘。双击托盘图标恢复，右键菜单可彻底退出。'
      });
    } catch (e) { /* 部分系统不支持气泡提示 */ }
  }
}

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const hidden = !win || win.isDestroyed() || !win.isVisible();
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: hidden ? '显示静读' : '隐藏到托盘',
      click: () => (hidden ? showWindow() : hideToTray())
    },
    {
      label: '切换摸鱼模式',
      click: () => {
        if (!win || win.isDestroyed()) return;
        if (!win.isVisible()) showWindow();
        win.webContents.send('shortcut:moyu-toggle');
      }
    },
    { type: 'separator' },
    { label: '老板键（立即隐藏）', click: () => hideToTray(false) },
    { type: 'separator' },
    {
      label: '退出静读',
      click: () => {
        isQuitting = true;
        notifySave();
        // 留出 IndexedDB 写盘时间后再真正退出
        setTimeout(() => app.quit(), 350);
      }
    }
  ]));
}

function createTray() {
  try {
    let img = nativeImage.createFromPath(path.join(__dirname, '../../assets/icon.png'));
    if (img.isEmpty()) {
      // 兜底：图标缺失时生成一个 16x16 纯色方块，保证托盘始终可用
      const buf = Buffer.alloc(16 * 16 * 4);
      for (let i = 0; i < 16 * 16; i++) {
        buf[i * 4] = 49; buf[i * 4 + 1] = 54;
        buf[i * 4 + 2] = 91; buf[i * 4 + 3] = 255;
      }
      img = nativeImage.createFromBuffer(buf, { width: 16, height: 16 });
    }
    tray = new Tray(img.resize({ width: 20, height: 20 }));
    tray.setToolTip('静读 · 小说阅读器（关闭窗口不会退出）');
    refreshTrayMenu();
    tray.on('double-click', () => showWindow());
  } catch (e) {
    console.error('[tray] create failed: ' + e.message);
  }
}

/* ---------- 窗口能力 ---------- */

function setAlwaysOnTop(on) {
  if (!win || win.isDestroyed()) return;
  try { win.setAlwaysOnTop(on, 'screen-saver'); } catch (e) { try { win.setAlwaysOnTop(on); } catch (_) { /* noop */ } }
  try { win.setVisibleOnAllWorkspaces(on, { visibleOnFullScreen: true }); } catch (e) { /* 仅 macOS */ }
}

function applyOpacity(v) {
  currentOpacity = Math.max(0.1, Math.min(1, Number(v) || 1));
  if (win && !win.isDestroyed() && process.platform !== 'linux') {
    try { win.setOpacity(currentOpacity); } catch (e) { /* noop */ }
  }
}

function applyClickThrough(on) {
  clickThrough = !!on;
  if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(clickThrough, { forward: true });
}

function toggleBoss() {
  if (!win || win.isDestroyed()) return;
  if (bossHidden || !win.isVisible()) showWindow();
  else hideToTray(false);
}

/* ---------- IPC ---------- */

ipcMain.handle('dialog:openFiles', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '导入小说文件',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '小说文本', extensions: ['txt', 'text', 'md', 'markdown', 'epub', 'gbk', 'log', 'htm', 'html'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('books:parse', async (_e, paths, overrides) => parseFiles(paths, overrides || {}));
ipcMain.handle('window:maximize', () => {
  if (!win || win.isDestroyed()) return false;
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
  return win.isMaximized();
});
ipcMain.on('window:minimize', () => { if (win && !win.isDestroyed()) win.minimize(); });
// 标题栏 × 走这里：close 事件会拦截为「隐藏到托盘」
ipcMain.on('window:close', () => { if (win && !win.isDestroyed()) win.close(); });

ipcMain.on('moyu:enter', (_e, opacity) => {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) showWindow();
  win.focus();
  setAlwaysOnTop(true);
  applyOpacity(opacity != null ? opacity : (currentOpacity === 1 ? 0.88 : currentOpacity));
});
ipcMain.on('moyu:leave', () => {
  applyClickThrough(false);
  setAlwaysOnTop(false);
  applyOpacity(1);
});
ipcMain.on('moyu:setOpacity', (_e, v) => applyOpacity(v));
ipcMain.on('moyu:clickThrough', (_e, v) => applyClickThrough(v));
ipcMain.on('moyu:alwaysOnTop', (_e, v) => setAlwaysOnTop(!!v));

/* ---------- 全局快捷键 ---------- */

function registerShortcuts() {
  const reg = (accel, fn) => { try { return globalShortcut.register(accel, fn); } catch (e) { return false; } };
  reg('CommandOrControl+Alt+Q', () => {
    if (!win || win.isDestroyed()) return;
    if (!win.isVisible()) showWindow();
    win.webContents.send('shortcut:moyu-toggle');
  });
  reg('CommandOrControl+Alt+H', () => {
    toggleBoss();
    if (win && !win.isDestroyed()) win.webContents.send('shortcut:boss-toggle', bossHidden);
  });
  reg('CommandOrControl+Alt+C', () => {
    if (win && !win.isDestroyed()) win.webContents.send('shortcut:clickthrough-toggle');
  });
  reg('CommandOrControl+Alt+Minus', () => {
    if (win && !win.isDestroyed()) win.webContents.send('shortcut:opacity-delta', -0.08);
  });
  reg('CommandOrControl+Alt+Equal', () => {
    if (win && !win.isDestroyed()) win.webContents.send('shortcut:opacity-delta', 0.08);
  });
}

/* ---------- 启动自检（仅 --smoke 时执行，不影响正常使用） ---------- */

function runSmoke(target) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  target.webContents.once('did-finish-load', async () => {
    try {
      await sleep(700);
      const boot = await target.webContents.executeJavaScript(`(function () {
        return {
          parser: typeof window.NovelParser,
          db: typeof window.ReaderDB,
          api: typeof window.electronAPI,
          title: document.title,
          shelf: !!document.getElementById('bookGrid'),
          css: getComputedStyle(document.getElementById('app')).backgroundColor
        };
      })()`);
      console.log('[smoke] boot ' + JSON.stringify(boot));

      // 走一遍完整链路：载入示例书 → 解析 → 入库 → 打开 → 章节目录渲染
      await target.webContents.executeJavaScript(`document.getElementById('btnSample').click()`);
      await sleep(1200);
      const read = await target.webContents.executeJavaScript(`(function () {
        return {
          readerActive: document.getElementById('readerView').classList.contains('active'),
          chapters: document.querySelectorAll('#tocList .toc-item').length,
          contentLen: document.getElementById('chapterContent').textContent.length,
          bookTitle: document.getElementById('readerTitle').textContent
        };
      })()`);
      console.log('[smoke] read ' + JSON.stringify(read));

      // 设置弹窗：打开后点右上角 × 必须能关闭（回归断言）
      // 修复前 showModal 里 root.querySelector('.modal-mask') 返回 null 抛异常，
      // 导致 × 与底部按钮都没绑定，弹窗关不掉。
      await target.webContents.executeJavaScript(`document.getElementById('btnSettings').click()`);
      await sleep(250);
      const modalOpen = await target.webContents.executeJavaScript(`(function () {
        return {
          x: document.querySelectorAll('#modalHost .modal-x').length,
          footBtns: document.querySelectorAll('#modalHost .modal-foot button').length,
          themeBtns: document.querySelectorAll('#modalHost [data-theme]').length
        };
      })()`);
      await target.webContents.executeJavaScript(`document.querySelector('#modalHost .modal-x').click()`);
      await sleep(250);
      const modalClosed = await target.webContents.executeJavaScript(`document.getElementById('modalHost').children.length === 0`);
      console.log('[smoke] settings-modal ' + JSON.stringify({ open: modalOpen, closed: modalClosed }));

      // 进度保存 → 返回书架 → 重新打开 → 自动恢复章内位置
      await target.webContents.executeJavaScript(`(function () {
        var el = document.getElementById('readingScroll');
        el.scrollTop = Math.round(Math.max(0, el.scrollHeight - el.clientHeight) * 0.6);
        el.dispatchEvent(new Event('scroll'));
      })()`);
      await sleep(700);
      await target.webContents.executeJavaScript(`document.getElementById('btnBack').click()`);
      await sleep(500);
      await target.webContents.executeJavaScript(`document.querySelector('.book-card [data-op="open"]').click()`);
      await sleep(1000);
      const restore = await target.webContents.executeJavaScript(`(function () {
        var el = document.getElementById('readingScroll');
        var max = Math.max(0, el.scrollHeight - el.clientHeight);
        return { ratio: max ? Math.round(el.scrollTop / max * 100) / 100 : 0, label: document.getElementById('chapterLabel').textContent };
      })()`);
      console.log('[smoke] restore ' + JSON.stringify(restore));

      // 全文搜索
      await target.webContents.executeJavaScript(`document.getElementById('btnSearch').click()`);
      await sleep(250);
      await target.webContents.executeJavaScript(`(function () {
        var i = document.getElementById('searchInput'); i.value = '灯'; i.dispatchEvent(new Event('input'));
      })()`);
      await sleep(700);
      const search = await target.webContents.executeJavaScript(`(function () {
        return { hits: document.querySelectorAll('#searchResults .result-item').length };
      })()`);
      console.log('[smoke] search ' + JSON.stringify(search));

      // 摸鱼模式（最后执行，避免影响上面依赖面板的用例）
      await target.webContents.executeJavaScript(`document.getElementById('btnMoyu').click()`);
      await sleep(400);
      const moyu = await target.webContents.executeJavaScript(`(function () {
        return { active: document.body.classList.contains('moyu'), bar: getComputedStyle(document.getElementById('moyuBar')).display };
      })()`);
      console.log('[smoke] moyu ' + JSON.stringify(moyu));
      console.log('[smoke] window opacity=' + target.getOpacity() + ' alwaysOnTop=' + target.isAlwaysOnTop());
      console.log('[smoke] tray ' + JSON.stringify({ created: !!(tray && !tray.isDestroyed()), quitting: isQuitting }));

      // 关闭窗口 → 最小化到托盘：窗口应隐藏但对象不被销毁，程序不退出
      await target.webContents.executeJavaScript(`window.electronAPI.winClose()`);
      await sleep(400);
      const trayClose = {
        visible: target.isVisible(), destroyed: target.isDestroyed(), quitting: isQuitting
      };
      console.log('[smoke] close-to-tray ' + JSON.stringify(trayClose));

      const good = boot.parser === 'object' && boot.db === 'object' && boot.api === 'object' &&
        read.readerActive && read.chapters >= 6 && read.contentLen > 200 &&
        restore.ratio > 0.4 && search.hits > 0 && moyu.active && moyu.bar === 'flex' &&
        target.isAlwaysOnTop() && !!(tray && !tray.isDestroyed()) &&
        !trayClose.visible && !trayClose.destroyed && !trayClose.quitting &&
        modalOpen.x === 1 && modalOpen.footBtns === 1 && modalClosed;
      console.log('[smoke] RESULT ' + (good ? 'OK' : 'FAILED'));
      if (!good) console.log('[smoke] detail ' + JSON.stringify({ boot: boot, read: read, restore: restore, search: search, moyu: moyu }));
    } catch (e) {
      console.error('[smoke] EXCEPTION ' + (e && e.message));
      console.log('[smoke] RESULT FAILED');
    }
    setTimeout(() => app.exit(0), 350);
  });
}

/* ---------- 生命周期 ---------- */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow()); // 重复双击 exe 只恢复已有窗口
  app.whenReady().then(() => { createWindow(); registerShortcuts(); createTray(); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  // 系统关机 / 托盘退出时允许窗口真正关闭，不被 close 拦截
  app.on('before-quit', () => { isQuitting = true; });
  app.on('window-all-closed', () => { if (isQuitting) app.quit(); });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (tray && !tray.isDestroyed()) tray.destroy();
  });
}
