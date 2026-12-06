(function (root) {
  'use strict';
  const M = root.NovelManuscript;
  const key = 'fernan-novel-manuscript-v1';
  const journalPrefix = key + ':입력:';
  let tab = M.id();
  try {
    tab = sessionStorage.getItem(key + ':창') || tab;
    sessionStorage.setItem(key + ':창', tab);
  } catch {}
  const journalKey = journalPrefix + tab;
  const mainFile = '소설.json';
  const parse = text => JSON.parse(text.replace(/^\uFEFF/, ''));
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(key) : null;
  const onSaved = callback => { if (channel) channel.onmessage = callback; };
  function legacyJournals() {
    const records = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(journalPrefix)) continue;
        try {
          const row = parse(localStorage.getItem(key));
          if (row && row.patches && typeof row.patches === 'object') {
            records.push({key,own:key === journalKey,row});
          }
        } catch {}
      }
    } catch {}
    return records;
  }
  const writeJournal = value => store(journalKey,value);
  const exclusive = (name, callback) => navigator.locks ? navigator.locks.request(key + ':' + name, callback) : callback();
  let opening;
  function database() {
    opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('fernan-novel-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('records');
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { opening = null; throw error; });
    return opening;
  }
  async function withRecords(mode, operation) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', mode);
      const request = operation(tx.objectStore('records'), tx, reject);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error || Error('브라우저 저장에 실패했습니다.'));
    });
  }
  function store(name, value) {
    const writing = arguments.length > 1;
    return withRecords(writing ? 'readwrite' : 'readonly', records =>
      writing ? (value === null ? records.delete(name) : records.put(value,name)) : records.get(name));
  }
  const readLocal = async () => (await store(key)) ?? null;
  async function migrateLocal() {
    return withRecords('readwrite', records => {
      const request = records.get(key);
      request.onsuccess = () => {
        if (request.result !== undefined) return;
        let old;
        try { old = localStorage.getItem(key); } catch {}
        if (old === null || old === undefined) return;
        records.put(old,key);
      };
      return request;
    });
  }
  async function putLocal(raw, baseline, journal, extra = []) {
    await withRecords('readwrite',(records,tx,reject) => {
      const request = records.get(key);
      request.onsuccess = () => {
        if ((request.result ?? null) !== baseline) {
          reject(Error('다른 창에서 원고를 저장했습니다. 이 창의 원고를 파일로 받아 두세요.'));
          tx.abort();
          return;
        }
        try {
          if (raw !== baseline) records.put(raw,key);
          for (const [name,value] of extra) records.put(value,name);
        }
        catch (error) { reject(error); tx.abort(); return; }
        if (!journal) return;
        const draft = records.get(journalKey);
        draft.onsuccess = () => {
          if (draft.result?.updated === journal.updated && draft.result?.sequence === journal.sequence) {
            records.delete(journalKey);
          }
        };
      };
      return request;
    });
    if (raw !== baseline) channel?.postMessage(tab);
  }
  async function listJournals() {
    const rows = await withRecords('readonly', records => records.getAll(
      IDBKeyRange.bound(journalPrefix,journalPrefix+'\uffff')));
    const indexed = rows.filter(row => row?.key && row.patches).map(row =>
      ({key:row.key, own:row.key===journalKey,row}));
    return [...indexed,...legacyJournals().filter(old => !indexed.some(record => record.key===old.key))];
  }
  async function clearRecovered({key,row}) {
    if (row.key === key) {
      await withRecords('readwrite', records => {
        const request = records.get(key);
        request.onsuccess = () => {
          if (JSON.stringify(request.result) === JSON.stringify(row)) records.delete(key);
        };
        return request;
      });
    } else if (key.startsWith(journalPrefix) && localStorage.getItem(key) === JSON.stringify(row)) {
      localStorage.removeItem(key);
    }
  }
  async function emergencyCopies() {
    const keys = await withRecords('readonly', records => records.getAllKeys(IDBKeyRange.bound('emergency:','emergency:~')));
    return Promise.all(keys.map(async key => ({key, raw:await store(key)})));
  }
  async function clearEmergency({key,raw}) {
    await withRecords('readwrite', records => {
      const request = records.get(key);
      request.onsuccess = () => { if (request.result === raw) records.delete(key); };
      return request;
    });
  }
  async function fileText(directory, name) {
    try { return await (await (await directory.getFileHandle(name)).getFile()).text(); }
    catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
  }
  async function child(directory, name) {
    try { return await directory.getDirectoryHandle(name); }
    catch (error) { if (['NotFoundError','TypeMismatchError'].includes(error.name)) return null; throw error; }
  }
  async function write(directory, name, content) {
    const handle = await directory.getFileHandle(name, {create:true});
    const stream = await handle.createWritable();
    try {
      await stream.write(content);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
  }
  async function manuscriptFolder(directory) {
    if (['스토리게임', '스토리보드_편집기', '스토리보드', '페르난_크로니클', 'fernan-chronicle',
      'Assets', 'ProjectSettings', 'Data'].some(x => x.toLowerCase() === directory.name.toLowerCase()) ||
      await child(directory, '스토리보드_편집기') || await child(directory, '스토리보드') ||
      await child(directory, '페르난_크로니클') || await child(directory, 'ProjectSettings') ||
      await fileText(directory, 'storyboard.json') !== null) {
      throw Error('원고 전용 폴더를 골라 주세요. 설정과 게임 폴더는 읽기 전용입니다.');
    }
  }
  const safe = (value, fallback = '제목 없음') => {
    let clean = [...String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim()].slice(0, 38).join('').replace(/[ .]+$/, '');
    if (/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(clean)) clean = '_' + clean;
    return clean || fallback;
  };
  const named = row => safe(row.title) + ' [' + row.id.replace(/[^a-z0-9]/gi, '').slice(0, 12) + ']';
  const textCopy = (folder,name,text) => write(folder,name,'\uFEFF' + text.replace(/\r?\n/g,'\r\n'));
  const diskText = directory => fileText(directory, mainFile);
  async function diskFile(directory) {
    try { return await (await directory.getFileHandle(mainFile)).getFile(); }
    catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
  }
  async function fingerprint(raw) {
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join('');
  }
  async function writeDisk(directory, data, snapshot, expected, textCache, onMainWritten) {
    return exclusive('폴더', async () => {
      if (await diskText(directory) !== expected) throw Error('원고 폴더의 소설.json이 바뀌었습니다. 합치기를 확인해 주세요.');
      const backups = await directory.getDirectoryHandle('백업', {create:true});
      const nameOf = data => '소설-' + new Date(data.savedAt).toISOString().replace(/[^0-9]/g, '') + '-' +
        data.revision.replace(/[^a-z0-9-]/gi, '_') + '.json';
      if (expected !== null && expected !== snapshot) {
        const previous = M.read(expected);
        if (await fileText(backups,nameOf(previous)) !== expected) {
          const oldName = '소설-' + new Date(previous.savedAt).toISOString().replace(/[^0-9]/g,'') +
            '-이전_' + (await fingerprint(expected)).slice(0,16) + '.json';
          if (await fileText(backups,oldName) === null) await write(backups,oldName,expected);
        }
      }
      const backupName = nameOf(data);
      // 같은 판을 다시 저장해도 백업 파일은 하나만 생깁니다.
      if (await fileText(backups, backupName) === null) await write(backups, backupName, snapshot);
      if (expected !== snapshot) {
        if (await diskText(directory) !== expected) throw Error('다른 곳에서 소설.json을 바꿨습니다. 다시 연결해 주세요.');
        await write(directory, mainFile, snapshot);
      }
      onMainWritten(snapshot);
      const names = [];
      for await (const [name, handle] of backups.entries()) {
        if (handle.kind === 'file' && /^소설-\d{17}-(?:이전_)?[a-z0-9_-]+\.json$/i.test(name)) names.push(name);
      }
      for (const name of names.sort().slice(0, Math.max(0, names.length - 50))) await backups.removeEntry(name);
      const paper = await directory.getDirectoryHandle('원고', {create:true});
      const next = new Map();
      for (const work of data.works) {
        for (const {chapter} of M.chapters(work)) {
          const chapterName = named(chapter);
          let chapterDir;
          for (const scene of chapter.scenes) {
            const sceneName = named(scene) + '.txt';
            const filename = chapterName + '/' + sceneName;
            next.set(filename, scene.text);
            if (textCache.get(filename) === scene.text) continue;
            chapterDir ||= await paper.getDirectoryHandle(chapterName, {create:true});
            await textCopy(chapterDir,sceneName,scene.text);
          }
        }
      }
      if (data.memos.length) {
        const memos = await directory.getDirectoryHandle('메모',{create:true});
        for (const memo of data.memos) {
          const name = safe(M.memoTitle(memo)) + ' [' + memo.id + '].txt';
          const filename = '메모/' + name;
          next.set(filename,memo.text);
          if (textCache.get(filename) !== memo.text) await textCopy(memos,name,memo.text);
        }
      }
      return next;
    });
  }
  async function settings(folder) {
    let directory = folder;
    let raw = await fileText(directory, 'storyboard.json');
    if (raw === null) {
      directory = await child(folder, '스토리보드');
      if (directory) raw = await fileText(directory, 'storyboard.json');
    }
    if (raw === null) throw Error('storyboard.json이 있는 스토리보드 폴더를 골라 주세요.');
    const assets = await fileText(directory, '자원_목록.json');
    const known = new Set(root.NovelWorldStart?.entries.flatMap(item => item.images) || []);
    const local = new Set();
    if (location.protocol === 'file:') {
      // 권한 범위 안의 상대 그림만 확인하고, 범위 밖은 시작 사본에서 확인한 경로를 씁니다.
      async function canRead(image) {
        const components = image.split('/');
        if (components.some(x => x === '..') || !components.at(-1)) return;
        let parent = folder;
        if (folder === directory) return;
        for (const name of components.slice(0, -1)) {
          parent = await child(parent, name);
          if (!parent) return;
        }
        try { await parent.getFileHandle(components.at(-1)); local.add(image); }
        catch (error) { if (!['NotFoundError', 'TypeMismatchError'].includes(error.name)) throw error; }
      }
      const candidate = root.NovelWorld.normalize(parse(raw), assets ? parse(assets) : null);
      const requested = new Set(candidate.entries.flatMap(item => item.images).filter(image => !known.has(image)));
      await Promise.all([...requested].map(canRead));
    }
    return root.NovelWorld.normalize(parse(raw), assets ? parse(assets) : null,
      image => location.protocol !== 'file:' || known.has(image) || local.has(image));
  }
  function download(name, content, type = 'application/json;charset=utf-8') {
    const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], {type}));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  root.NovelFiles = {key, tab, journalKey, mainFile, parse, readLocal, putLocal, migrateLocal, listJournals, writeJournal, clearRecovered, onSaved,
    store, emergencyCopies, clearEmergency, exclusive,
    safe, diskText, diskFile, fingerprint, manuscriptFolder, writeDisk, settings, download,fileText,write};
})(globalThis);
