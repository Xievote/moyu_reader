'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// 只允许渲染进程订阅白名单内的主进程事件，避免暴露原始 ipcRenderer
const ALLOWED_CHANNELS = [
  'shortcut:moyu-toggle',
  'shortcut:boss-toggle',
  'shortcut:clickthrough-toggle',
  'shortcut:opacity-delta',
  'window:maximized-changed',
  'app:before-hide'
];

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  /** 拖放文件时把渲染进程的 File 还原为真实磁盘路径（Electron 30+ 的 webUtils） */
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch (e) { return ''; }
  },

  openFiles: () => ipcRenderer.invoke('dialog:openFiles'),
  parseFiles: (paths, overrides) => ipcRenderer.invoke('books:parse', paths, overrides || {}),

  winMinimize: () => ipcRenderer.send('window:minimize'),
  winMaximize: () => ipcRenderer.invoke('window:maximize'),
  winClose: () => ipcRenderer.send('window:close'),

  moyuEnter: (opacity) => ipcRenderer.send('moyu:enter', opacity),
  moyuLeave: () => ipcRenderer.send('moyu:leave'),
  moyuSetOpacity: (v) => ipcRenderer.send('moyu:setOpacity', v),
  setClickThrough: (v) => ipcRenderer.send('moyu:clickThrough', v),
  setAlwaysOnTop: (v) => ipcRenderer.send('moyu:alwaysOnTop', v),

  on: (channel, cb) => {
    if (ALLOWED_CHANNELS.indexOf(channel) < 0) return () => {};
    const handler = (_event, ...args) => cb(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  }
});
