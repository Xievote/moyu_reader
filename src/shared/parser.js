/*!
 * parser.js — 静读 · 共享解析内核
 * 同时运行于 Electron 主进程 (CommonJS) 与渲染进程 (<script> 暴露 window.NovelParser)
 * 仅依赖 JSZip（EPUB）；编码解码使用 WHATWG TextDecoder，Node 22 / Chromium 均原生支持 GBK/Big5/UTF-16。
 * 所有输出均为纯数据 + 已转义的安全 HTML，绝不执行外部文件中的脚本。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NovelParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SUPPORTED_EXTS = ['txt', 'text', 'md', 'markdown', 'epub', 'gbk', 'log', 'htm', 'html'];
  var ENCODING_OPTIONS = [
    { id: 'auto', label: '自动识别' },
    { id: 'utf-8', label: 'UTF-8' },
    { id: 'gb18030', label: 'GBK / GB18030' },
    { id: 'big5', label: 'Big5（繁体）' },
    { id: 'shift_jis', label: 'Shift_JIS（日文）' },
    { id: 'euc-kr', label: 'EUC-KR（韩文）' },
    { id: 'utf-16le', label: 'UTF-16 LE' },
    { id: 'windows-1252', label: 'Windows-1252' }
  ];
  var ENC_LABEL = {
    'utf-8': 'UTF-8', 'gb18030': 'GBK/GB18030', 'big5': 'Big5',
    'shift_jis': 'Shift_JIS', 'euc-kr': 'EUC-KR', 'utf-16le': 'UTF-16 LE',
    'windows-1252': 'Windows-1252'
  };
  var PUNCT = '，。！？；：、\u201c\u201d\u2018\u2019「」『』（）《》〈〉…—～·　【】';

  function perr(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  function hashId(str) {
    var h1 = 0x811c9dc5, h2 = 0x9e3779b9;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    }
    return (h1 >>> 0).toString(36) + '-' + (h2 >>> 0).toString(36);
  }

  function getJSZip() {
    if (typeof JSZip !== 'undefined') return JSZip;
    if (typeof globalThis !== 'undefined' && globalThis.JSZip) return globalThis.JSZip;
    try { if (typeof require === 'function') return require('jszip'); } catch (e) { /* noop */ }
    throw perr('JSZIP_MISSING', 'EPUB 解析组件 JSZip 未加载');
  }

  /* ---------------- 编码识别 ---------------- */

  function decodeUtf16BE(u8) {
    var len = u8.length - (u8.length % 2);
    var swapped = new Uint8Array(len);
    for (var i = 0; i < len; i += 2) { swapped[i] = u8[i + 1]; swapped[i + 1] = u8[i]; }
    return new TextDecoder('utf-16le').decode(swapped);
  }

  function normalizeNewlines(t) {
    return t.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/[\u2028\u2029]/g, '\n');
  }

  function isPlausible(t) {
    if (!t) return true;
    var s = t.length > 30000 ? t.slice(0, 30000) : t;
    var bad = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 0xFFFD) bad += 4;
      else if (c < 0x20 && c !== 9 && c !== 10 && c !== 13) bad += 3;
      else if (c >= 0x80 && c <= 0x9F) bad += 2;
      // 注意：不因私用区字符判死刑 —— GBK/Big5 的自造字常落在 PUA，交由 scoreText 扣分即可
    }
    return bad / (s.length || 1) < 0.015;
  }

  // 对不同候选编码的解码结果打分：常用汉字/中文标点越多越好，私用区/兼容表意文字越少越好
  function scoreText(t) {
    var s = t.length > 30000 ? t.slice(0, 30000) : t;
    var good = 0, bad = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i), ch = s[i];
      if (c >= 0x4E00 && c <= 0x9FFF) good += 2;
      else if (c >= 0x3400 && c <= 0x4DBF) good += 0.5;
      else if (PUNCT.indexOf(ch) >= 0) good += 1;
      else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 32 || c === 10 || c === 9) good += 0.2;
      else if (c >= 0xF900 && c <= 0xFAFF) bad += 2;
      else if (c >= 0xE000 && c <= 0xF8FF) bad += 2;
      else if (c > 0xFFFF) bad += 1;
    }
    return good - bad * 3;
  }

  function decodeBuffer(input, override) {
    var u8 = input instanceof Uint8Array ? input : new Uint8Array(input);

    // 1) BOM 优先
    if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF)
      return { text: normalizeNewlines(new TextDecoder('utf-8').decode(u8.subarray(3))), encoding: 'UTF-8 (BOM)' };
    if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE)
      return { text: normalizeNewlines(new TextDecoder('utf-16le').decode(u8.subarray(2))), encoding: 'UTF-16 LE (BOM)' };
    if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF)
      return { text: normalizeNewlines(decodeUtf16BE(u8.subarray(2))), encoding: 'UTF-16 BE (BOM)' };

    // 2) 无 BOM 的 UTF-16：奇数位大量 0x00
    var n = Math.min(u8.length, 4096), zeroOdd = 0;
    for (var i = 1; i < n; i += 2) if (u8[i] === 0) zeroOdd++;
    var looksUtf16 = n > 4 && zeroOdd / (n / 2) > 0.6;

    var list;
    if (override && override !== 'auto') list = [override];
    else if (looksUtf16) list = ['utf-16le', 'utf-8', 'gb18030', 'big5'];
    // 单字节 windows-1252 与无 BOM 的 utf-16le 对任意字节流都「不会报错」，
    // 放进自动候选会产出看似合法实则乱码的结果，因此仅允许手动指定。
    else list = ['utf-8', 'gb18030', 'big5', 'shift_jis', 'euc-kr'];

    var best = null;
    for (var k = 0; k < list.length; k++) {
      var enc = list[k];
      try {
        var t = new TextDecoder(enc, { fatal: true }).decode(u8);
        var clean = t.replace(/^\uFEFF/, '');
        if (!isPlausible(clean)) continue;
        var candidate = { text: normalizeNewlines(clean), encoding: ENC_LABEL[enc] || enc, score: scoreText(clean) };
        if (!best || candidate.score > best.score) best = candidate;
        if (enc === 'utf-8') break; // 严格 UTF-8 校验通过即可信，无需再猜
      } catch (e) { /* 该编码下存在非法字节序列，尝试下一种 */ }
    }
    if (best) return best;

    return {
      text: normalizeNewlines(new TextDecoder('utf-8').decode(u8).replace(/^\uFEFF/, '')),
      encoding: 'UTF-8（容错）',
      warnings: ['自动编码识别置信度低，已按 UTF-8 容错解码。若正文出现乱码，请在导入管理中手动指定编码后重新解析。']
    };
  }

  /* ---------------- 通用 HTML 工具 ---------------- */

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function decodeEntities(s) {
    var map = {
      amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–',
      hellip: '…', ldquo: '\u201c', rdquo: '\u201d', lsquo: '\u2018', rsquo: '\u2019',
      middot: '·', bull: '•', emsp: '\u2003', ensp: '\u2002', thinsp: '\u2009', laquo: '«', raquo: '»'
    };
    return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (all, g) {
      if (g.charAt(0) === '#') {
        var code = (g.charAt(1) === 'x' || g.charAt(1) === 'X') ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
        try { return String.fromCodePoint(code); } catch (e) { return all; }
      }
      var v = map[g.toLowerCase()];
      return v !== undefined ? v : all;
    });
  }

  function stripTags(s) {
    return decodeEntities(String(s == null ? '' : s).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  }

  function htmlToText(html) {
    if (!html) return '';
    var t = html
      .replace(/<script\b[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[\s\S]*?<\/style>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\s*(?:p|div|h[1-6]|li|blockquote|tr|section|article|br|hr|table|ul|ol|dd|dt|pre)\b[^>]*>/gi, '\n')
      .replace(/<\s*\/\s*(?:p|div|h[1-6]|li|blockquote|tr|section|article|table|ul|ol|dd|dt|pre)\s*>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return decodeEntities(t)
      .replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n').trim();
  }

  function textToHtml(text) {
    return String(text || '').split(/\n{2,}/).map(function (p) {
      var v = p.replace(/^\n+|\n+$/g, '');
      return v ? '<p>' + escapeHtml(v).replace(/\n/g, '<br>') + '</p>' : '';
    }).join('');
  }

  /* ---------------- 章节识别（TXT / HTML） ---------------- */

  var CN = '零〇一二三四五六七八九十百千两廿卅0-9０-９';
  var CHAPTER_RES = [
    new RegExp('^[\\s　]*第[\\s　]*[' + CN + '\\s　]{1,14}[章卷部篇回集节][^\\n]{0,48}$'),
    new RegExp('^[\\s　]*(?:卷|Chapter|CHAPTER|Ch\\.?|Vol\\.?|Volume|Part|Book|Section)[\\s　]*[' + CN + 'IVXLC0-9ivxlc]{1,12}(?:[^\\n]{0,48})$', 'i'),
    /^[\s　]*(?:序章|楔子|引子|序言|自序|前言|后记|后序|尾声|终章|结局|番外|外传|后传|附录|内容简介|序|跋)(?:[^\n]{0,40})$/,
    /^[\s　]*[0-9]{1,4}[\s　]*[、.．:：][\s　]*[^\n]{1,40}$/
  ];

  function looksLikeChapterTitle(line) {
    var t = line.replace(/\s+$/, '');
    var s = t.trim();
    if (!s || s.length > 64) return false;
    if (/[。！？；，,]$/.test(s)) return false; // 以句读结尾，多半是正文
    if (CHAPTER_RES[0].test(t) || CHAPTER_RES[1].test(t) || CHAPTER_RES[2].test(t)) return true;
    if (CHAPTER_RES[3].test(t)) return s.length <= 36 && !/[。！？；]/.test(s);
    return false;
  }

  function splitChapters(text, opts) {
    opts = opts || {};
    var segments = [], cur = { title: null, lines: [] };
    var lines = String(text || '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      if (looksLikeChapterTitle(lines[i])) {
        segments.push(cur);
        cur = { title: lines[i].trim(), lines: [] };
      } else cur.lines.push(lines[i]);
    }
    segments.push(cur);

    var chapters = [], carry = '';
    var minChars = opts.minChars != null ? opts.minChars : 30;
    for (var j = 0; j < segments.length; j++) {
      var seg = segments[j];
      var body = seg.lines.join('\n').trim();
      var title = (carry ? carry + ' · ' : '') + (seg.title || '');
      carry = '';
      if (!body) { if (seg.title) carry = seg.title; continue; } // 连续标题
      if (!title) {
        if (chapters.length) chapters[chapters.length - 1].text += '\n\n' + body;
        else chapters.push({ title: '开篇', text: body });
        continue;
      }
      if (body.length < minChars && chapters.length) {
        // 疑似误识别：把"标题 + 极短正文"并回上一章
        chapters[chapters.length - 1].text += '\n\n' + title + '\n' + body;
        continue;
      }
      chapters.push({ title: title.trim().slice(0, 90), text: body });
    }
    if (!chapters.length) chapters.push({ title: '全文', text: String(text || '').trim() || '（空文件）' });

    return chapters.map(function (c, idx) {
      return { index: idx, title: c.title, text: c.text, html: textToHtml(c.text) };
    });
  }

  /* ---------------- Markdown ---------------- */

  function inlineMd(s) {
    return s
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (m, t) { return t; }); // 不渲染外链，安全
  }

  function renderMarkdown(md) {
    var lines = String(md || '').split('\n'), out = [], para = [], codeBuf = [], inCode = false, list = null;
    function flushPara() {
      if (para.length) { out.push('<p>' + inlineMd(escapeHtml(para.join('\n'))).replace(/\n/g, '<br>') + '</p>'); para = []; }
    }
    function flushList() { if (list) { out.push('</' + list + '>'); list = null; } }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*```/.test(line)) {
        if (inCode) { out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>'); codeBuf = []; inCode = false; }
        else { flushPara(); flushList(); inCode = true; }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }
      var h = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (h) { flushPara(); flushList(); var lv = Math.min(6, h[1].length + 1); out.push('<h' + lv + '>' + inlineMd(escapeHtml(h[2])) + '</h' + lv + '>'); continue; }
      if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }
      var q = line.match(/^\s*>\s?(.*)$/);
      if (q) { flushPara(); flushList(); out.push('<blockquote>' + inlineMd(escapeHtml(q[1])) + '</blockquote>'); continue; }
      var li = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
      if (li) {
        flushPara();
        var want = /\d/.test(li[1]) ? 'ol' : 'ul';
        if (list !== want) { flushList(); out.push('<' + want + '>'); list = want; }
        out.push('<li>' + inlineMd(escapeHtml(li[2])) + '</li>');
        continue;
      }
      if (!line.trim()) { flushPara(); flushList(); continue; }
      para.push(line);
    }
    if (inCode && codeBuf.length) out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
    flushPara(); flushList();
    return out.join('');
  }

  function mdToPlain(md) {
    return String(md || '')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+/gm, '')
      .replace(/\*\*|__|~~|`/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^\s*(?:---|\*\*\*|___)\s*$/gm, '');
  }

  function splitMarkdown(text, opts) {
    var lines = String(text || '').split('\n');
    var segments = [], cur = { title: null, lines: [] }, firstTitle = null;
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/);
      if (m) {
        if (m[1].length === 1 && !firstTitle) firstTitle = m[2].trim();
        segments.push(cur);
        cur = { title: m[2].trim(), lines: [] };
      } else cur.lines.push(lines[i]);
    }
    segments.push(cur);
    var chapters = [];
    for (var j = 0; j < segments.length; j++) {
      var md = segments[j].lines.join('\n').trim();
      // 只有标题没有正文的段（例如书名的 # 一级标题）作为书名，不生成空章节
      if (!md) {
        if (segments[j].title && !firstTitle) firstTitle = segments[j].title;
        continue;
      }
      chapters.push({
        index: chapters.length,
        title: (segments[j].title || (chapters.length ? '小节' : '前言')).slice(0, 90),
        text: mdToPlain(md),
        html: renderMarkdown(md)
      });
    }
    if (!chapters.length) chapters.push({ index: 0, title: '全文', text: mdToPlain(text), html: renderMarkdown(text) });
    return { chapters: chapters, title: firstTitle, tocSource: 'markdown-heading' };
  }

  /* ---------------- EPUB ---------------- */

  function parseAttrs(s) {
    var a = {}, re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g, m;
    while ((m = re.exec(s))) a[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
    return a;
  }

  function normalizeZipPath(p) {
    var parts = String(p || '').replace(/\\/g, '/').split('/'), out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (s === '' || s === '.') continue;
      if (s === '..') { out.pop(); continue; }
      out.push(s);
    }
    return out.join('/');
  }

  function zipFile(zip, p) {
    var f = zip.file(p);
    if (f) return f;
    var names = Object.keys(zip.files), low = p.toLowerCase();
    for (var i = 0; i < names.length; i++) {
      var nm = names[i];
      if (nm.toLowerCase() === low) return zip.file(nm);
      try { if (decodeURIComponent(nm).toLowerCase() === low) return zip.file(nm); } catch (e) { /* noop */ }
    }
    return null;
  }

  async function readZipText(zip, p) {
    var f = zipFile(zip, p);
    if (!f) return null;
    var u8 = await f.async('uint8array');
    var head = new TextDecoder('utf-8').decode(u8.subarray(0, 1024));
    var enc = 'utf-8';
    var m = head.match(/encoding\s*=\s*["']([^"']+)["']/i) || head.match(/charset\s*=\s*["']?([\w-]+)/i);
    if (m && !/^utf-?8$/i.test(m[1])) {
      var e = m[1].toLowerCase();
      enc = /gb|2312|18030/.test(e) ? 'gb18030' : /big5|950/.test(e) ? 'big5' : /shift|sjis|932/.test(e) ? 'shift_jis' : 'utf-8';
    }
    try { return new TextDecoder(enc).decode(u8); } catch (err) { return new TextDecoder('utf-8').decode(u8); }
  }

  async function parseEpub(input, fileName, opts) {
    var JSZipLib = getJSZip();
    var zip;
    try { zip = await JSZipLib.loadAsync(input); }
    catch (e) { throw perr('EPUB_INVALID_ZIP', '不是有效的 EPUB/ZIP 文件，可能已损坏或被加密：' + e.message); }

    var container = await readZipText(zip, 'META-INF/container.xml');
    if (!container) throw perr('EPUB_NO_CONTAINER', '缺少 META-INF/container.xml，不是标准 EPUB');
    var rm = container.match(/<rootfile\b[^>]*full-path\s*=\s*["']([^"']+)["']/i);
    if (!rm) throw perr('EPUB_NO_ROOTFILE', 'container.xml 中未声明 rootfile（OPF 路径）');
    var opfPath;
    try { opfPath = normalizeZipPath(decodeURIComponent(rm[1])); } catch (e) { opfPath = normalizeZipPath(rm[1]); }
    var opf = await readZipText(zip, opfPath);
    if (!opf) throw perr('EPUB_NO_OPF', '找不到 OPF 文件：' + opfPath);
    var base = opfPath.indexOf('/') >= 0 ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    function resolve(href) {
      try { href = decodeURIComponent(href); } catch (e) { /* noop */ }
      return normalizeZipPath(base + String(href).split('#')[0]);
    }

    var title = stripTags((opf.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i) || [])[1]) || fileName.replace(/\.epub$/i, '');
    var author = stripTags((opf.match(/<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/i) || [])[1]) || '未知作者';

    var manifest = {}, manifestRaw = {}, order = [];
    var itemRe = /<item\b([^>]*)\/?>/gi, im;
    while ((im = itemRe.exec(opf))) {
      var a = parseAttrs(im[1]);
      if (!a.id || !a.href) continue;
      manifest[a.id] = { href: a.href, type: a['media-type'] || '' };
      manifestRaw[a.id] = im[1];
      order.push(a.id);
    }
    var spineTag = opf.match(/<spine\b([^>]*)>([\s\S]*?)<\/spine>/i);
    var spineAttrs = spineTag ? parseAttrs(spineTag[1]) : {};
    var spine = [];
    if (spineTag) {
      var refRe = /<itemref\b([^>]*)\/?>/gi, rm2;
      while ((rm2 = refRe.exec(spineTag[2]))) {
        var ra = parseAttrs(rm2[1]);
        if (ra.idref && manifest[ra.idref]) spine.push(manifest[ra.idref]);
      }
    }
    if (!spine.length) order.forEach(function (id) { if (/xhtml|html/i.test(manifest[id].type)) spine.push(manifest[id]); });
    if (!spine.length) throw perr('EPUB_NO_SPINE', 'OPF 中没有可阅读的正文（spine 为空）');
    if (spine.length > 4000) throw perr('EPUB_TOO_MANY_ITEMS', 'EPUB 包含 ' + spine.length + ' 个文档，超出支持上限');

    var spinePaths = spine.map(function (it) { return resolve(it.href); });

    /* 目录：优先 EPUB3 nav.xhtml，其次 EPUB2 toc.ncx */
    var toc = [], tocSource = 'spine';
    var navId = order.filter(function (id) {
      return /xhtml|html/i.test(manifest[id].type) && /\bnav\b/i.test(manifestRaw[id] || '');
    })[0];
    if (!navId) navId = order.filter(function (id) { return /(^|\/)nav\.xhtml$/i.test(resolve(manifest[id].href)); })[0];
    if (navId) {
      var navHtml = await readZipText(zip, resolve(manifest[navId].href));
      if (navHtml) {
        var aRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi, am;
        while ((am = aRe.exec(navHtml))) {
          var aa = parseAttrs(am[1]), tt = stripTags(am[2]);
          if (aa.href && tt) toc.push({ href: aa.href, title: tt.slice(0, 90) });
        }
        if (toc.length) tocSource = 'epub-nav';
      }
    }
    if (!toc.length) {
      var ncxItem = (spineAttrs.toc && manifest[spineAttrs.toc]) || order.map(function (id) { return manifest[id]; })
        .filter(function (it) { return /ncx$/i.test(it.type) || /\.ncx$/i.test(it.href); })[0];
      if (!ncxItem && zipFile(zip, normalizeZipPath(base + 'toc.ncx'))) ncxItem = { href: 'toc.ncx' };
      if (ncxItem) {
        var ncx = await readZipText(zip, resolve(ncxItem.href));
        if (ncx) {
          ncx.split(/<navPoint\b/i).slice(1).forEach(function (p) {
            var c = p.match(/<content\b[^>]*src\s*=\s*["']([^"']+)["']/i);
            var t = p.match(/<text\b[^>]*>([\s\S]*?)<\/text>/i);
            if (c && t) { var tt2 = stripTags(t[1]); if (tt2) toc.push({ href: c[1], title: tt2.slice(0, 90) }); }
          });
          if (toc.length) tocSource = 'epub-ncx';
        }
      }
    }

    var mapped = [];
    toc.forEach(function (t) {
      var target = resolve(t.href), idx = spinePaths.indexOf(target);
      if (idx < 0) {
        var tail = target.split('/').pop();
        for (var s = 0; s < spinePaths.length; s++) if (spinePaths[s].split('/').pop() === tail) { idx = s; break; }
      }
      if (idx >= 0 && !mapped.some(function (x) { return x.idx === idx; })) mapped.push({ idx: idx, title: t.title });
    });
    mapped.sort(function (a, b) { return a.idx - b.idx; });

    var defs = [];
    if (mapped.length) {
      if (mapped[0].idx > 0) defs.push({ title: '开篇', from: 0, to: mapped[0].idx });
      for (var i = 0; i < mapped.length; i++)
        defs.push({ title: mapped[i].title, from: mapped[i].idx, to: i + 1 < mapped.length ? mapped[i + 1].idx : spine.length });
    } else {
      spine.forEach(function (it, i2) { defs.push({ title: '第 ' + (i2 + 1) + ' 节', from: i2, to: i2 + 1 }); });
      tocSource = 'spine';
    }

    var texts = [], total = 0;
    for (var s2 = 0; s2 < spinePaths.length; s2++) {
      var html = await readZipText(zip, spinePaths[s2]);
      var txt = htmlToText(html || '');
      total += txt.length;
      texts.push(txt);
      if (total > 20000000) break; // 约 2000 万字保护
    }

    var chapters = [];
    defs.forEach(function (d) {
      var parts = texts.slice(d.from, Math.min(d.to, texts.length)).filter(Boolean);
      var body = parts.join('\n\n').trim();
      if (body) chapters.push({ title: d.title, text: body, html: textToHtml(body) });
    });
    if (!chapters.length) throw perr('EPUB_EMPTY', '未能提取到任何正文（可能全书为图片或受 DRM 保护）');

    return {
      title: title, author: author, encoding: 'EPUB / ZIP', tocSource: tocSource, chapters: chapters,
      warnings: total > 20000000 ? ['书籍内容过大，仅解析了前约 2000 万字'] : []
    };
  }

  /* ---------------- 统一入口 ---------------- */

  async function parseBook(input, fileName, opts) {
    opts = opts || {};
    var ext = (String(fileName).split('.').pop() || '').toLowerCase();
    if (SUPPORTED_EXTS.indexOf(ext) < 0)
      throw perr('UNSUPPORTED_FORMAT', '不支持 .' + ext + ' 格式（支持 TXT / MD / EPUB / HTML）');
    var u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    var size = u8.byteLength;
    if (!size) throw perr('EMPTY_FILE', '文件内容为空');
    if (size > 80 * 1024 * 1024) throw perr('FILE_TOO_LARGE', '文件超过 80 MB，建议拆分后再导入');

    var result;
    if (ext === 'epub') {
      result = await parseEpub(u8, fileName, opts);
    } else {
      var dec = decodeBuffer(u8, opts.encoding);
      result = { encoding: dec.encoding, warnings: dec.warnings || [] };
      if (ext === 'md' || ext === 'markdown') {
        var mdr = splitMarkdown(dec.text, opts);
        result.chapters = mdr.chapters;
        result.tocSource = mdr.tocSource;
        if (mdr.title) result.title = mdr.title;
      } else if (ext === 'htm' || ext === 'html') {
        var hc = splitChapters(htmlToText(dec.text), opts);
        result.chapters = hc;
        result.tocSource = hc.length > 1 ? 'regex' : 'single';
      } else {
        var tc = splitChapters(dec.text, opts);
        result.chapters = tc;
        result.tocSource = tc.length > 1 ? 'regex' : 'single';
      }
    }

    var chapters = result.chapters || [];
    if (!chapters.length) throw perr('NO_CONTENT', '未解析出任何可阅读内容');
    var wordCount = 0;
    chapters.forEach(function (c) { wordCount += String(c.text || '').replace(/\s/g, '').length; });

    return {
      title: String(opts.title || result.title || fileName.replace(/\.[^.]+$/, '')).trim().slice(0, 120),
      author: result.author || '未知',
      format: ext,
      fileName: fileName,
      fileSize: size,
      encoding: result.encoding,
      tocSource: result.tocSource,
      warnings: result.warnings || [],
      wordCount: wordCount,
      chapterCount: chapters.length,
      chapters: chapters.map(function (c, i) {
        return {
          index: i,
          title: String(c.title || ('第 ' + (i + 1) + ' 章')).slice(0, 100),
          text: c.text || '',
          html: c.html || textToHtml(c.text || '')
        };
      })
    };
  }

  return {
    SUPPORTED_EXTS: SUPPORTED_EXTS,
    ENCODING_OPTIONS: ENCODING_OPTIONS,
    parseBook: parseBook,
    decodeBuffer: decodeBuffer,
    splitChapters: splitChapters,
    renderMarkdown: renderMarkdown,
    textToHtml: textToHtml,
    escapeHtml: escapeHtml,
    hashId: hashId
  };
});
