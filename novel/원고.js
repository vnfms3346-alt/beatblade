(function (root) {
  'use strict';
  const seasons = ['봄', '여름', '가을', '겨울'];
  const slots = ['새벽', '아침', '점심', '낮', '저녁', '밤'];
  const statuses = ['구상', '초안', '퇴고', '완성'];
  const id = () => crypto.randomUUID();
  const now = () => new Date().toISOString();
  function today(date = new Date()) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  }
  const count = (value, spaces = true) => [...value.replace(spaces ? /[\r\n]/g : /\s/gu, '')].length;
  const makePart = (title = '새 권') => ({id:id(), title, chapters:[]});
  const makeChapter = (title = '새 장') => ({id:id(), title, scenes:[]});
  const makeScene = (title = '새 장면') => ({id:id(), title, text:'', summary:'', pov:'', cast:[],
    place:'', time:{year:'', season:'', day:'', dayEnd:'', slot:''}, status:'구상', tags:[], notes:'',
    source:'', versions:[], modifiedAt:now()});
  function makeWork(title, kind = 'novel') {
    return {id:id(), title, kind, example:false, parts:[makePart('제1권')], goal:700, days:{}, last:'', lastWritten:'', edited:now()};
  }
  const defaultPrefs = {theme:'dark', font:'batang', size:21, leading:2, width:710,
    indent:false, typewriter:false, paragraph:false, underline:true, tour:false, storageHintDismissed:false};
  const ordered = work => work.parts.flatMap(part => part.chapters.flatMap(chapter =>
    chapter.scenes.map(scene => ({part, chapter, scene}))));
  const chapters = work => work.parts.flatMap(part => part.chapters.map(chapter => ({part, chapter})));
  function imported(event) {
    return {...makeScene(event.title), text:event.text, summary:event.summary, pov:event.pov, cast:[...event.cast],
      place:event.place, time:{...event.time}, tags:[...event.tags], source:event.id, status:'초안'};
  }
  function makeExample(event) {
    const text = root.NovelExample;
    if (!Array.isArray(text) || text.length !== 2 || ![text[0],text[1]].every(value => typeof value === 'string' && value.trim())) {
      throw Error('예시 원고 파일을 읽을 수 없어요. 페이지를 새로 고친 뒤 다시 눌러 주세요.');
    }
    const work = makeWork('페르난 크로니클 — 1권: 퇴근길');
    work.example = true;
    const chapter = makeChapter('하늘에 금이 간 밤');
    const [first,second] = ['비가 오던 퇴근길','낯선 들판'].map((title,index) => ({
      ...(event ? imported(event) : makeScene()), title, text:text[index], status:'초안'
    }));
    if (event) {
      first.notes = '퇴근길에 본 금과 빗소리를 가희의 감각으로 따라간다.';
      second.summary = '가희는 눈을 뜨고 처음 보는 들판을 살핀다.';
      second.place = '들판 어귀';
    }
    chapter.scenes.push(first,second);
    work.parts[0].chapters.push(chapter);
    work.last = first.id;
    work.lastWritten = first.id;
    checkpoint(first);
    checkpoint(second);
    return work;
  }
  function checkpoint(scene, reason) {
    if (!reason && (scene.versions[0]?.text === scene.text || !scene.text && !scene.versions.length)) return;
    scene.versions.unshift({id:id(), date:now(), text:scene.text,...(reason ? {reason} : {})});
    scene.versions.length = Math.min(scene.versions.length, 30);
  }
  function makeData() {
    return {version:1, revision:id(), savedAt:now(), works:[], memos:[], trash:[], prefs:{...defaultPrefs}};
  }
  const memoTitle = memo => memo.title.trim() || memo.text.split(/\r?\n/,1)[0].trim() || '제목 없는 메모';
  function read(raw) {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
    const obj = x => x && typeof x === 'object' && !Array.isArray(x);
    const item = x => obj(x) && typeof x.id === 'string' && typeof x.title === 'string';
    const strings = (x,fields) => fields.every(key => typeof x[key] === 'string');
    const stringList = x => Array.isArray(x) && x.every(v => typeof v === 'string');
    const date = x => typeof x === 'string' && Number.isFinite(Date.parse(x));
    const scene = x => item(x) && strings(x,['text','summary','pov','place','notes','source']) && statuses.includes(x.status) &&
      Array.isArray(x.versions) && x.versions.length <= 30 &&
      x.versions.every(v => obj(v) && strings(v,['id','text']) && date(v.date) &&
        (v.reason === undefined || typeof v.reason === 'string' && v.reason.length <= 100)) &&
      stringList(x.cast) && stringList(x.tags) && obj(x.time);
    const chapter = x => item(x) && Array.isArray(x.scenes) && x.scenes.every(scene);
    const part = x => item(x) && Array.isArray(x.chapters) && x.chapters.every(chapter);
    const work = x => item(x) && Array.isArray(x.parts) && x.parts.every(part) && obj(x.days) &&
      [ 'novel','serial' ].includes(x.kind) && Number.isSafeInteger(x.goal) && x.goal >= 1;
    const memo = x => item(x) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x.id) &&
      typeof x.text === 'string' && date(x.createdAt) && date(x.modifiedAt) &&
      (x.workId === undefined || typeof x.workId === 'string') && (x.pinned === undefined || typeof x.pinned === 'boolean');
    const memos = data?.memos === undefined ? [] : data.memos;
    const kinds = {work, part, chapter, scene, memo};
    if (data?.version !== 1 || typeof data.revision !== 'string' || !date(data.savedAt) ||
      !Array.isArray(data.works) || !data.works.every(work) ||
      !Array.isArray(memos) || !memos.every(memo) ||
      !Array.isArray(data.trash) || !data.trash.every(t => obj(t) && Object.hasOwn(kinds, t.kind) && kinds[t.kind](t.item) &&
        date(t.date) && Number.isSafeInteger(t.index) && t.index >= 0)) {
      throw Error('소설.json의 저장 형식을 확인해 주세요.');
    }
    data.prefs = {...defaultPrefs, ...data.prefs};
    data.memos = memos;
    return data;
  }
  function mergeAssistant(local = {},remote = {}) {
    const recent = (a,b) => !a || (b?.updated || '') > (a.updated || '') ? b : a;
    const value = {};
    for (const key of ['tasks','hooks','decisions','journal','chapterGoals']) {
      const a = local[key] || {}, b = remote[key] || {};
      if (Object.keys(a).length || Object.keys(b).length) value[key] = Object.fromEntries(
        [...new Set([...Object.keys(a),...Object.keys(b)])].map(id => [id,recent(a[id],b[id])]));
    }
    for (const key of ['habits','goal']) {
      const row = recent(local[key],remote[key]);
      if (row) value[key] = row;
    }
    return value;
  }
  function locate(data, kind, key) {
    if (kind === 'memo') {
      const item = data.memos.find(row => row.id === key);
      return item ? {item,list:data.memos} : undefined;
    }
    for (const work of data.works) {
      if (kind === 'work' && work.id === key) return {item:work, list:data.works, work};
      for (const part of work.parts) {
        if (kind === 'part' && part.id === key) return {item:part, list:work.parts, work, part, parent:work.id};
        for (const chapter of part.chapters) {
          if (kind === 'chapter' && chapter.id === key) return {item:chapter, list:part.chapters, work, part, chapter, parent:part.id};
          if (kind === 'scene') {
            const item = chapter.scenes.find(x => x.id === key);
            if (item) return {item, list:chapter.scenes, work, part, chapter, parent:chapter.id};
          }
        }
      }
    }
  }
  const parentOf = {part:'work', chapter:'part', scene:'chapter'};
  const childrenOf = {part:'parts', chapter:'chapters', scene:'scenes'};
  function move(data, kind, key, targetKind, targetId, side) {
    if (key === targetId) return false;
    const from = locate(data, kind, key);
    const target = locate(data, targetKind, targetId);
    if (!from || !target || from.work !== target.work && kind !== 'work') return false;
    if (kind === targetKind && side === 'inside' || kind !== targetKind && parentOf[kind] !== targetKind) return false;
    const destination = kind === targetKind ? target.list : target.item[childrenOf[kind]];
    from.list.splice(from.list.indexOf(from.item), 1);
    const at = kind === targetKind ? destination.indexOf(target.item) + Number(side === 'after') : destination.length;
    destination.splice(at, 0, from.item);
    return true;
  }
  function discard(data, kind, key) {
    const found = locate(data, kind, key);
    if (!found) return;
    const index = found.list.indexOf(found.item);
    found.list.splice(index, 1);
    data.trash.unshift({id:id(), date:now(), kind, item:found.item, parent:found.parent, index,
      workId:kind === 'memo' ? found.item.workId : found.work.id});
  }
  function recover(data, entry, activeWork) {
    const kind = entry.kind;
    let destination = kind === 'memo' ? data.memos : kind === 'work' ? data.works :
      locate(data, parentOf[kind], entry.parent)?.item[childrenOf[kind]];
    if (!destination) {
      const work = activeWork || makeWork('휴지통에서 복구한 원고');
      if (!activeWork) data.works.push(work);
      const part = work.parts[0] || work.parts[work.parts.push(makePart()) - 1];
      if (kind === 'part') destination = work.parts;
      if (kind === 'chapter') destination = part.chapters;
      if (kind === 'scene') {
        if (!part.chapters.length) part.chapters.push(makeChapter('복구한 장'));
        destination = part.chapters[0].scenes;
      }
    }
    // 맞추기에서 살린 장면과 같은 ID의 삭제 판을 복구할 때 두 판을 모두 고를 수 있게 합니다.
    const item = structuredClone(entry.item);
    const ids = new Map();
    function renew(kind,item) {
      const old = item.id;
      if (locate(data,kind,old)) {
        item.id = id();
        ids.set(old,item.id);
        if (kind==='scene') { item.conflictOf ||= old; item.modifiedAt = now(); }
      }
      const next = {work:'part',part:'chapter',chapter:'scene'}[kind];
      if (next) for (const child of item[childrenOf[next]]) renew(next,child);
    }
    renew(kind,item);
    if (kind==='memo') item.modifiedAt = now();
    if (kind==='work') {
      item.last = ids.get(item.last) || item.last;
      item.lastWritten = ids.get(item.lastWritten) || item.lastWritten;
    }
    destination.splice(Math.min(entry.index, destination.length), 0, item);
    data.trash.splice(data.trash.indexOf(entry), 1);
    return item;
  }
  function timeValue(time) {
    const season = seasons.indexOf(time.season);
    return +time.year >= 1 && +time.year <= 3 && season >= 0 ?
      [ (+time.year - 1) * 4 + season, time.day === '' ? null : +time.day,
        slots.includes(time.slot) ? slots.indexOf(time.slot) : null ] : null;
  }
  function timeLabel(t) {
    return [t.year && t.year + '년 차', t.season, t.day && (t.dayEnd && +t.dayEnd !== +t.day ? t.day + '–' + t.dayEnd : t.day) + '일', t.slot].filter(Boolean).join(' ');
  }
  root.NovelManuscript = {seasons, slots, statuses, id, now, today, count, makePart, makeChapter, makeScene, makeWork,
    ordered, chapters, imported, checkpoint, makeExample, makeData, read, locate, move, discard, recover, timeValue, timeLabel,defaultPrefs,mergeAssistant,memoTitle};
})(globalThis);
