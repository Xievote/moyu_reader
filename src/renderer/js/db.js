'use strict';
/**
 * db.js — 本地持久化（IndexedDB）
 * 书籍、进度、书签、设置全部留在本机；不发起任何网络请求。
 */
(function (root) {
  var DB_NAME = 'jingdu-reader';
  var DB_VER = 1;
  var _db = null;

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('books')) d.createObjectStore('books', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('progress')) d.createObjectStore('progress', { keyPath: 'bookId' });
        if (!d.objectStoreNames.contains('bookmarks')) {
          var s = d.createObjectStore('bookmarks', { keyPath: 'id' });
          s.createIndex('byBook', 'bookId', { unique: false });
        }
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
      };
      req.onsuccess = function () { _db = req.result; resolve(_db); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('数据库被其它标签页占用，请关闭后重试')); };
    });
  }

  function run(store, mode, fn) {
    return open().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(store, mode);
        var req = fn(tx.objectStore(store));
        if (!req) { tx.oncomplete = function () { resolve(); }; tx.onerror = function () { reject(tx.error); }; return; }
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  var DB = {
    getBooks: function () { return run('books', 'readonly', function (s) { return s.getAll(); }); },
    getBook: function (id) { return run('books', 'readonly', function (s) { return s.get(id); }); },
    putBook: function (b) { return run('books', 'readwrite', function (s) { return s.put(b); }); },
    deleteBook: function (id) { return run('books', 'readwrite', function (s) { return s.delete(id); }); },

    getProgress: function (id) { return run('progress', 'readonly', function (s) { return s.get(id); }); },
    getAllProgress: function () { return run('progress', 'readonly', function (s) { return s.getAll(); }); },
    putProgress: function (p) { return run('progress', 'readwrite', function (s) { return s.put(p); }); },
    deleteProgress: function (id) { return run('progress', 'readwrite', function (s) { return s.delete(id); }); },

    getBookmarks: function (bookId) {
      return open().then(function (d) {
        return new Promise(function (resolve, reject) {
          var tx = d.transaction('bookmarks', 'readonly');
          var idx = tx.objectStore('bookmarks').index('byBook');
          var req = idx.getAll(bookId);
          req.onsuccess = function () {
            resolve((req.result || []).sort(function (a, b) { return b.createdAt - a.createdAt; }));
          };
          req.onerror = function () { reject(req.error); };
        });
      });
    },
    addBookmark: function (bm) { return run('bookmarks', 'readwrite', function (s) { return s.put(bm); }); },
    deleteBookmark: function (id) { return run('bookmarks', 'readwrite', function (s) { return s.delete(id); }); },

    getSettings: function () { return run('settings', 'readonly', function (s) { return s.get('app'); }); },
    putSettings: function (obj) {
      return run('settings', 'readwrite', function (s) { return s.put(Object.assign({ key: 'app' }, obj)); });
    },

    clearAll: function () {
      return open().then(function (d) {
        return new Promise(function (resolve, reject) {
          var tx = d.transaction(['books', 'progress', 'bookmarks'], 'readwrite');
          tx.objectStore('books').clear();
          tx.objectStore('progress').clear();
          tx.objectStore('bookmarks').clear();
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    }
  };

  root.ReaderDB = DB;
})(window);
