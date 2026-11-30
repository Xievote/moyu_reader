'use strict';
/**
 * 解析内核自检：不启动 GUI，直接验证 TXT(UTF-8/GBK/UTF-16) / MD / EPUB / 错误处理。
 * 运行： npm run verify
 */
const assert = require('assert');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const iconv = require('iconv-lite');
const P = require('../src/shared/parser');
const { parseFiles } = require('../src/main/fileService');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}
async function test(name, fn) {
  try { await fn(); } catch (e) { fail++; console.log('  FAIL  ' + name + '  -> ' + (e && e.stack || e)); }
}

function para(n, tag) {
  const out = [];
  for (let i = 0; i < n; i++) out.push('　　' + tag + ' 第' + (i + 1) + '段正文，用来验证章节切分是否稳定可靠，内容足够长不会被误合并。天色渐晚，风从窗缝里钻进来。');
  return out.join('\n\n');
}

const TXT = [
  '第一章 初见', para(4, '初见'),
  '',
  '第二章 旧信', para(4, '旧信'),
  '',
  '第三章 远行', para(4, '远行')
].join('\n');

async function buildEpub() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  zip.file('META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('OEBPS/content.opf',
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>星海拾遗</dc:title><dc:creator>测试作者</dc:creator></metadata>' +
    '<manifest>' +
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' +
    '<item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>' +
    '<item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>' +
    '</manifest><spine toc="ncx"><itemref idref="c1"/><itemref idref="c2"/></spine></package>');
  zip.file('OEBPS/nav.xhtml',
    '<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>' +
    '<li><a href="c1.xhtml">第一章 灯塔</a></li><li><a href="c2.xhtml">第二章 潮汐</a></li>' +
    '</ol></nav></body></html>');
  zip.file('OEBPS/toc.ncx', '<ncx><navMap><navPoint><navLabel><text>第一章 灯塔</text></navLabel><content src="c1.xhtml"/></navPoint></navMap></ncx>');
  zip.file('OEBPS/c1.xhtml', '<html><body><h1>第一章 灯塔</h1><p>灯塔亮了整整一夜，海面像一块被擦亮的黑玻璃。</p><p>守塔人没有说话，只是添了一铲煤。</p></body></html>');
  zip.file('OEBPS/c2.xhtml', '<html><body><h1>第二章 潮汐</h1><p>潮水退去之后，沙滩上留下一枚锈掉的铜钥匙。</p></body></html>');
  return zip.generateAsync({ type: 'uint8array' });
}

async function main() {
  console.log('\n=== 静读 · 解析内核自检 ===\n');

  await test('TXT / UTF-8 章节识别', async () => {
    const b = await P.parseBook(new TextEncoder().encode(TXT), '测试小说.txt', {});
    ok('识别为 UTF-8', /UTF-8/.test(b.encoding), b.encoding);
    ok('切出 3 章', b.chapters.length === 3, '实际 ' + b.chapters.length);
    ok('章节标题正确', b.chapters[0].title.indexOf('第一章') === 0 && b.chapters[2].title.indexOf('第三章') === 0,
      b.chapters.map(c => c.title).join(' | '));
    ok('正文未丢失', b.chapters[1].text.indexOf('旧信 第2段') >= 0);
    ok('HTML 已转义且分段', b.chapters[0].html.indexOf('<p>') === 0 && b.chapters[0].html.indexOf('<script') < 0);
    ok('字数统计 > 0', b.wordCount > 100, String(b.wordCount));
  });

  await test('TXT / GBK 自动识别', async () => {
    const buf = iconv.encode(TXT, 'gb18030');
    const b = await P.parseBook(buf, '繁花.txt', {});
    ok('识别为 GBK 系列', /GBK|GB18030/.test(b.encoding), b.encoding);
    ok('中文未乱码', b.chapters[0].text.indexOf('初见 第1段') >= 0, b.chapters[0].text.slice(0, 60));
    ok('仍能切章', b.chapters.length === 3, '实际 ' + b.chapters.length);
  });

  await test('TXT / Big5 自动识别', async () => {
    const s = '第一章 山雨\n' + para(4, '山雨') + '\n\n第二章 歸途\n' + para(4, '歸途');
    const b = await P.parseBook(iconv.encode(s, 'big5'), '繁體.txt', {});
    ok('识别为 Big5', /Big5/.test(b.encoding), b.encoding);
    ok('内容可辨认', b.chapters[0].text.indexOf('山雨 第1段') >= 0, b.chapters[0].text.slice(0, 60));
  });

  await test('TXT / UTF-16 LE BOM', async () => {
    const body = '第一章 雪夜\n' + para(4, '雪夜') + '\n\n第二章 炉火\n' + para(4, '炉火');
    const buf = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(body, 'utf16le')]);
    const b = await P.parseBook(buf, '雪夜.txt', {});
    ok('识别 BOM', /UTF-16 LE \(BOM\)/.test(b.encoding), b.encoding);
    ok('切出 2 章', b.chapters.length === 2, '实际 ' + b.chapters.length);
    ok('中文正确', b.chapters[0].text.indexOf('雪夜 第1段') >= 0);
  });

  await test('TXT / 手动指定编码覆盖', async () => {
    const b = await P.parseBook(iconv.encode(TXT, 'gb18030'), '手动.txt', { encoding: 'gb18030' });
    ok('使用指定编码', /GBK|GB18030/.test(b.encoding));
    ok('内容正确', b.chapters[0].text.indexOf('初见 第1段') >= 0);
  });

  await test('Markdown 标题目录 + 安全渲染', async () => {
    const md = '# 星海拾遗\n\n## 第一章 灯塔\n\n' + para(4, '灯塔') +
      '\n\n## 第二章 潮汐\n\n' + para(4, '潮汐') + '\n\n**加粗** 与 `代码`\n';
    const b = await P.parseBook(new TextEncoder().encode(md), '星海.md', {});
    ok('书名取自 H1', b.title === '星海拾遗', b.title);
    ok('切出 2 章', b.chapters.length === 2, '实际 ' + b.chapters.length);
    ok('目录来源为 markdown', b.tocSource === 'markdown-heading');
    ok('渲染 strong/code', b.chapters[1].html.indexOf('<strong>') > 0 || b.chapters[0].html.indexOf('<strong>') > 0);
    ok('不外链注入', b.chapters[0].html.indexOf('<a ') < 0);
    ok('纯文本可检索', b.chapters[0].text.indexOf('灯塔 第1段') >= 0);
  });

  await test('EPUB / 原生 nav 目录 + spine', async () => {
    const buf = await buildEpub();
    const b = await P.parseBook(buf, '星海拾遗.epub', {});
    ok('标题取 dc:title', b.title === '星海拾遗', b.title);
    ok('作者取 dc:creator', b.author === '测试作者', b.author);
    ok('目录来自 epub-nav', b.tocSource === 'epub-nav', b.tocSource);
    ok('切出 2 章', b.chapters.length === 2, '实际 ' + b.chapters.length);
    ok('章节标题来自目录', b.chapters[0].title === '第一章 灯塔' && b.chapters[1].title === '第二章 潮汐',
      b.chapters.map(c => c.title).join(' | '));
    ok('正文提取成功', b.chapters[0].text.indexOf('黑玻璃') > 0, b.chapters[0].text.slice(0, 80));
    ok('script 被剥离', (await P.parseBook(buf, 'x.epub', {})).chapters[0].html.indexOf('<script') < 0);
  });

  await test('错误处理', async () => {
    await assert.rejects(() => P.parseBook(new Uint8Array([1, 2, 3, 4]), '坏书.epub', {}),
      e => e.code === 'EPUB_INVALID_ZIP');
    ok('损坏 EPUB 报明确错误', true);
    await assert.rejects(() => P.parseBook(new TextEncoder().encode('x'), 'a.pdf', {}),
      e => e.code === 'UNSUPPORTED_FORMAT');
    ok('不支持格式报错', true);
    await assert.rejects(() => P.parseBook(new Uint8Array(0), 'a.txt', {}),
      e => e.code === 'EMPTY_FILE');
    ok('空文件报错', true);
  });

  await test('文件服务 / 真实磁盘读取 + 错误隔离 + 编码覆盖', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'jingdu-verify-'));
    const utf8 = path.join(dir, '正常.txt');
    const gbk = path.join(dir, '乱码.txt');
    const bad = path.join(dir, '损坏.epub');
    const other = path.join(dir, '不支持.pdf');
    await fs.writeFile(utf8, TXT);
    await fs.writeFile(gbk, iconv.encode(TXT, 'gb18030'));
    await fs.writeFile(bad, 'not a zip at all');
    await fs.writeFile(other, 'pdf');
    try {
      const r = await parseFiles([utf8, gbk, bad, other], { '乱码.txt': { encoding: 'auto' } });
      ok('成功解析 2 本', r.books.length === 2, '实际 ' + r.books.length);
      ok('逐文件隔离出 2 个错误', r.errors.length === 2, '实际 ' + r.errors.length);
      ok('EPUB 错误码正确', r.errors.some(e => e.code === 'EPUB_INVALID_ZIP'));
      ok('不支持格式错误码正确', r.errors.some(e => e.code === 'UNSUPPORTED_FORMAT'));
      ok('生成稳定 id 与源文件路径', r.books.every(b => !!b.id && !!b.filePath && b.id === P.hashId(b.filePath + '|' + b.fileSize + '|' + Math.round((require('fs').statSync(b.filePath).mtimeMs)))));
      ok('覆盖项生效且编码正确', r.books.some(b => /GBK|GB18030/.test(b.encoding)));
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  await test('HTML 转义防注入', async () => {
    const s = '第一章 注入\n' + para(3, '注入') + '\n\n<img src=x onerror=alert(1)><script>alert(2)</script>';
    const b = await P.parseBook(new TextEncoder().encode(s), 'x.txt', {});
    ok('不产生可执行标签', b.chapters[0].html.indexOf('<script') < 0 && b.chapters[0].html.indexOf('<img') < 0);
    ok('原文以文本保留', b.chapters[0].html.indexOf('&lt;script&gt;') > 0);
  });

  console.log('\n=== 结果：' + pass + ' 通过 / ' + fail + ' 失败 ===\n');
  if (fail) process.exitCode = 1;
}

main();
