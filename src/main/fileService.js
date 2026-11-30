'use strict';
const fs = require('fs/promises');
const path = require('path');
const parser = require('../shared/parser');

/**
 * 文件服务（仓储层）：只负责读磁盘字节 → 调用共享解析内核 → 归一化书籍实体。
 * 逐文件隔离错误，任何一个文件解析失败都不影响同批次其它文件。
 */
async function parseFiles(paths, overrides) {
  const books = [];
  const errors = [];
  for (const p of paths || []) {
    const fileName = path.basename(p);
    try {
      const stat = await fs.stat(p);
      if (!stat.isFile()) {
        throw Object.assign(new Error('不是普通文件（可能是文件夹或快捷方式）'), { code: 'NOT_A_FILE' });
      }
      const buf = await fs.readFile(p);
      const ov = overrides[p] || overrides[fileName] || {};
      const book = await parser.parseBook(buf, fileName, ov);
      book.id = parser.hashId(p + '|' + stat.size + '|' + Math.round(stat.mtimeMs));
      book.filePath = p;
      book.importedAt = Date.now();
      books.push(book);
    } catch (e) {
      errors.push({
        fileName,
        filePath: p,
        code: e.code || 'UNKNOWN',
        message: e.message || String(e)
      });
    }
  }
  return { books, errors };
}

module.exports = { parseFiles };
