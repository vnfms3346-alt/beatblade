(function (root) {
  'use strict';
  const M = root.NovelManuscript;
  const F = root.NovelFiles;
  const enc = new TextEncoder();
  const crcTable = Uint32Array.from({length:256}, (_, initial) => {
    let value = initial;
    for (let i = 0; i < 8; i++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value;
  });
  // ZIP 저장 형식입니다. EPUB의 첫 mimetype 항목도 추가 헤더 없이 그대로 기록합니다.
  function zip(files, type = 'application/zip') {
    const blocks = [], directory = [];
    let position = 0, directorySize = 0;
    if (files.length > 65535) throw Error('파일이 너무 많습니다. 장별로 나누어 내보내 주세요.');
    for (const [filename, value] of files) {
      const name = enc.encode(filename);
      const bytes = typeof value === 'string' ? enc.encode(value) : value;
      if (position + bytes.length >= 0xffffffff) throw Error('파일이 너무 큽니다. 원고를 나누어 내보내 주세요.');
      let crc = 0xffffffff;
      for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
      crc = (crc ^ 0xffffffff) >>> 0;
      const local = new DataView(new ArrayBuffer(30));
      const central = new DataView(new ArrayBuffer(46));
      const writeEntries = (view, values) => values.forEach(([at,n,bits]) =>
        bits === 32 ? view.setUint32(at,n,true) : view.setUint16(at,n,true));
      writeEntries(local, [[0,0x04034b50,32],[4,20],[6,2048],[12,33],[14,crc,32],[18,bytes.length,32],[22,bytes.length,32],[26,name.length]]);
      writeEntries(central, [[0,0x02014b50,32],[4,20],[6,20],[8,2048],[14,33],[16,crc,32],[20,bytes.length,32],
        [24,bytes.length,32],[28,name.length],[42,position,32]]);
      blocks.push(local.buffer, name, bytes);
      directory.push(central.buffer, name);
      position += 30 + name.length + bytes.length;
      directorySize += 46 + name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);
    end.setUint16(8,files.length,true);
    end.setUint16(10,files.length,true);
    end.setUint32(12,directorySize,true);
    end.setUint32(16,position,true);
    return new Blob([...blocks, ...directory, end.buffer], {type});
  }
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8"?>';
  const xml = text => String(text ?? '').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const links = body => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + body + '</Relationships>';
  const rel = (id, type, target) => '<Relationship Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' +
    type + '" Target="' + target + '"/>';
  const rows = (work, chapterId) => M.chapters(work).filter(({chapter}) => !chapterId || chapter.id === chapterId);
  const sceneBody = chapter => chapter.scenes.map(s => s.text).join('\n\n');
  function text(work, chapterId, markdown = false) {
    const result = [markdown ? '# ' + work.title : work.title];
    let last;
    for (const {part, chapter} of rows(work, chapterId)) {
      if (!chapterId && work.parts.length > 1 && part !== last) result.push((markdown ? '## ' : '') + part.title);
      last = part;
      result.push((markdown ? (work.parts.length > 1 && !chapterId ? '### ' : '## ') : '') + chapter.title, sceneBody(chapter));
    }
    return result.join('\n\n') + '\n';
  }
  function docx(work) {
    const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const run = text => '<w:r>' + text.split('\t').map(value => '<w:t xml:space="preserve">' + xml(value) + '</w:t>').join('<w:tab/>') + '</w:r>';
    const p = (text, style, before = false) => '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' +
      (before ? '<w:pageBreakBefore/>' : '') + '</w:pPr>' + run(text) + '</w:p>';
    const style = (id, name, size, paragraph = '', run = '', isDefault = false) =>
      '<w:style w:type="paragraph" w:styleId="' + id + '"' + (isDefault ? ' w:default="1"' : '') +
      '><w:name w:val="' + name + '"/>' + (isDefault ? '' : '<w:basedOn w:val="Normal"/>') +
      '<w:pPr>' + paragraph + '</w:pPr><w:rPr>' + run + '<w:sz w:val="' + size + '"/></w:rPr></w:style>';
    const document = [p(work.title, 'Title')];
    let last;
    for (const {part, chapter} of rows(work)) {
      const newPart = work.parts.length > 1 && part !== last;
      if (newPart) document.push(p(part.title, 'Heading1', true));
      document.push(p(chapter.title, newPart || work.parts.length > 1 ? 'Heading2' : 'Heading1', !newPart));
      document.push(...sceneBody(chapter).split('\n').map(value => p(value, 'Normal')));
      last = part;
    }
    return zip([
      ['[Content_Types].xml', xmlHeader + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
      ['_rels/.rels', xmlHeader + links(rel('rId1','officeDocument','word/document.xml'))],
      ['word/_rels/document.xml.rels', xmlHeader + links(rel('rId1','styles','styles.xml'))],
      ['word/styles.xml', xmlHeader + '<w:styles xmlns:w="' + ns + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Batang" w:hAnsi="Batang" w:eastAsia="Batang"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault></w:docDefaults>' +
        style('Normal','Normal',23,'<w:spacing w:after="40" w:line="420" w:lineRule="auto"/>','',true) +
        style('Title','Title',62,'<w:spacing w:before="3200"/><w:jc w:val="center"/>','<w:b/>') +
        style('Heading1','heading 1',37,'<w:keepNext/><w:spacing w:after="320"/><w:outlineLvl w:val="0"/>','<w:b/>') +
        style('Heading2','heading 2',30,'<w:keepNext/><w:spacing w:after="320"/><w:outlineLvl w:val="1"/>','<w:b/>') + '</w:styles>'],
      ['word/document.xml', xmlHeader + '<w:document xmlns:w="' + ns + '"><w:body>' + document.join('') +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>']
    ], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }
  function epub(work) {
    const xhtml = (title, body) => xmlHeader + '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko"><head><title>' +
      xml(title) + '</title><link rel="stylesheet" href="book.css"/></head><body>' + body + '</body></html>';
    const contents = rows(work).map(({part, chapter}, i) => ({id:'c' + (i + 1), part, chapter}));
    const sections = contents.map(({id,chapter}) => [id + '.xhtml', xhtml(chapter.title, '<main><h1>' +
      xml(chapter.title) + '</h1>' + sceneBody(chapter).split('\n').map(line =>
      line ? '<p>' + xml(line) + '</p>' : '<p class="blank"><br/></p>').join('') + '</main>')]);
    const toc = (contents.length ? contents : [{id:'title',chapter:{title:work.title}}]).map(({id, chapter, part}) =>
      '<li><a href="' + id + '.xhtml">' + xml((part && work.parts.length > 1 ? part.title + ' · ' : '') + chapter.title) + '</a></li>').join('');
    const manifest = sections.map(([file], i) => '<item id="' + contents[i].id + '" href="' + file + '" media-type="application/xhtml+xml"/>').join('');
    const spine = contents.map(({id}) => '<itemref idref="' + id + '"/>').join('');
    return zip([
      ['mimetype','application/epub+zip'],
      ['META-INF/container.xml',xmlHeader + '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
      ['EPUB/book.opf', xmlHeader + '<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book-id" version="3.0" xml:lang="ko"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">urn:uuid:' +
        xml(work.id) + '</dc:identifier><dc:title>' + xml(work.title) + '</dc:title><dc:language>ko</dc:language><meta property="dcterms:modified">' +
        new Date().toISOString().slice(0,19) + 'Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="title" href="title.xhtml" media-type="application/xhtml+xml"/><item id="css" href="book.css" media-type="text/css"/>' +
        manifest + '</manifest><spine><itemref idref="title"/>' + spine + '</spine></package>'],
      ['EPUB/book.css','body{font-family:serif;line-height:1.8}h1{margin:2em 0 1.5em}p{white-space:pre-wrap;margin:0}.blank{min-height:1em}'],
      ['EPUB/nav.xhtml',xhtml('목차','<nav epub:type="toc" id="toc"><h1>목차</h1><ol>' + toc + '</ol></nav>')],
      ['EPUB/title.xhtml',xhtml(work.title,'<section epub:type="titlepage"><h1>' + xml(work.title) + '</h1></section>')],
      ...sections.map(([file, body]) => ['EPUB/' + file, body])
    ], 'application/epub+zip');
  }
  function serialText(text) {
    return text.replace(/\r/g,'').replace(/[ \t]*「([^「」]*)」[ \t]*/g, '\n\n「$1」\n\n')
      .replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n+/g, '\n\n').trim();
  }
  function episodes(work, mode, limit) {
    if (mode === 'chapter') return rows(work).map(({chapter}) => ({title:chapter.title, text:serialText(sceneBody(chapter))}));
    const scenes = M.ordered(work).map(({scene}) => ({title:scene.title, text:serialText(scene.text)}));
    if (mode === 'scene') return scenes;
    const size = Math.max(100, Math.min(50000, Number(limit) || 3000));
    const chunks = [];
    let current = '', used = 0;
    const finish = () => {
      if (current.trim()) chunks.push({title:'제' + (chunks.length + 1) + '화', text:current.trim()});
      current = ''; used = 0;
    };
    for (const paragraph of scenes.flatMap(item => item.text.split('\n\n')).filter(Boolean)) {
      const points = [...paragraph];
      if (used && used + points.length > size) finish();
      for (let i = 0; i < points.length; i += size) {
        const section = points.slice(i, i + size);
        current += (current ? '\n\n' : '') + section.join('');
        used += section.length;
        if (used >= size) finish();
      }
    }
    finish();
    return chunks;
  }
  function serialZip(episodeList) {
    return zip(episodeList.map((episode,i) => [String(i + 1).padStart(3,'0') + '화 — ' + F.safe(episode.title) + '.txt',
      '\uFEFF' + (episode.title + '\n\n' + episode.text + '\n').replace(/\n/g,'\r\n')]));
  }
  function printable(work, layout) {
    const styled = layout === 'grid' ?
      'main{max-width:20em}.grid{display:grid;grid-template-columns:repeat(20,1em);border-top:1px solid #b98d8d;border-left:1px solid #b98d8d;margin:0;break-inside:avoid}.grid span{height:1.5em;line-height:1.5em;border-bottom:1px solid #b98d8d;border-right:1px solid #b98d8d;text-align:center;white-space:pre}' :
      'main{max-width:36em}p{margin:0;text-indent:1em;white-space:pre-wrap}.blank{height:1em}';
    const paper = text => text.split('\n').flatMap(line => {
      if (layout !== 'grid') return '<p' + (line ? '' : ' class="blank"') + '>' + xml(line) + '</p>';
      const glyphs = [...line];
      const lines = [];
      for (let i = 0; i < Math.max(1,glyphs.length); i += 20) {
        lines.push('<div class="grid">' + Array.from({length:20}, (_, j) => '<span>' + xml(glyphs[i+j] || ' ') + '</span>').join('') + '</div>');
      }
      return lines;
    }).join('');
    return '<!doctype html><html lang="ko"><meta charset="utf-8"><title>' + xml(work.title) + '</title><style>' +
      '@page{size:A4;margin:24mm}*{box-sizing:border-box}body{color:#151515;font:16px/1.85 Batang,serif;margin:2em}main{margin:auto}h1,h2{text-align:center;line-height:1.4}h2{margin:2em 0 1em;break-after:avoid}@media print{body{margin:0}section+section{break-before:page}}' +
      styled + '</style><main><h1>' + xml(work.title) + '</h1>' +
      rows(work).map(({chapter}) => '<section><h2>' + xml(chapter.title) + '</h2>' + paper(sceneBody(chapter)) + '</section>').join('') + '</main></html>';
  }
  root.NovelExport = {zip, text, docx, epub, episodes, serialZip, printable};
})(globalThis);
