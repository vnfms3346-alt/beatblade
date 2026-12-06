(function (root) {
  'use strict';
  const M = root.NovelManuscript;
  const entries = value => Object.entries(value || {});
  const key = id => 'k' + [...new TextEncoder().encode(id)].map(byte => byte.toString(16).padStart(2,'0')).join('');
  function memoId(encoded) {
    if (!/^k[0-9a-f]{72}$/.test(encoded)) throw Error('클라우드의 메모 ID를 읽지 못했어요.');
    return new TextDecoder().decode(Uint8Array.from(encoded.slice(1).match(/../g),byte => parseInt(byte,16)));
  }
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k,canonical(value[k])])) : value;
  const same = (a,b) => a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  const timestamp = {'.sv':'timestamp'};
  const parts = work => work.parts.map(part => ({...part,chapters:part.chapters.map(chapter =>
    ({...chapter,scenes:chapter.scenes.map(({id,title}) => ({id,title}))}))}));
  function scenePayload(scene, prior, device) {
    const {id,text,versions,modifiedAt,...memo} = scene;
    const history = versions.slice(0,30);
    const edited = Number.isFinite(Date.parse(modifiedAt)) ? Date.parse(modifiedAt) : 0;
    const row = {text,memo:JSON.stringify(canonical(memo)),edited};
    if (history.length) row.versions = history.map(({id,date,text,reason}) => ({id,date,text,...(reason ? {reason} : {})}));
    const previousHistory = Object.values(prior?.versions || {});
    if (prior && prior.text === text && prior.memo === row.memo && prior.edited === edited &&
        previousHistory.length === history.length && previousHistory.every((version,index) => {
          const current = history[index];
          return version.id === current.id && version.date === current.date && version.text === current.text &&
            version.reason === current.reason;
        })) return prior;
    if (text.length > 500000 || row.memo.length > 250000 || history.some(v => v.text.length > 500000)) {
      throw Error('「' + scene.title + '」의 본문, 메모 또는 판 기록이 연동 크기 한도를 넘었어요. 이 기기에 저장했어요.');
    }
    return {...row,updatedAt:timestamp,device,revision:(prior?.revision || 0)+1};
  }
  function memoPayload(memo, prior, device) {
    const {title,text,createdAt,modifiedAt,workId = '',pinned = false} = memo;
    const row = {title,text,createdAt,modifiedAt,workId,pinned};
    if (prior && Object.keys(row).every(field => row[field] === prior[field])) return prior;
    if (title.length > 250000 || text.length > 500000 || workId.length > 768 || createdAt.length > 80 || modifiedAt.length > 80) {
      throw Error('「' + M.memoTitle(memo).slice(0,40) + '」의 메모가 연동 크기 한도를 넘었어요. 이 기기에 저장했어요.');
    }
    return {...row,updatedAt:timestamp,device};
  }
  function pack(data, remote, device) {
    const works = {};
    const trash = {};
    for (const work of data.works) {
      const id = key(work.id), prior = remote.works?.[id];
      const {parts:children,last,lastWritten,...meta} = work;
      works[id] = {meta:JSON.stringify(canonical(meta)),tree:JSON.stringify(parts(work)),scenes:Object.fromEntries(
        M.ordered(work).map(({scene}) => [key(scene.id),scenePayload(scene,prior?.scenes?.[key(scene.id)],device)]))};
    }
    for (const {item,...row} of data.trash) {
      const id = key(row.id);
      const prior = remote.trash?.[id];
      if (row.kind === 'memo') {
        trash[id] = {meta:JSON.stringify(canonical({...row,item:{id:item.id}})),memo:memoPayload(item,prior?.memo,device)};
        continue;
      }
      const work = row.kind === 'work' ? item : {parts:row.kind === 'part' ? [item] :
        [{chapters:row.kind === 'chapter' ? [item] : [{scenes:[item]}]}]};
      const tree = parts(work);
      row.item = {work:{...item,parts:tree},part:tree[0],chapter:tree[0]?.chapters[0],scene:{id:item.id,title:item.title}}[row.kind];
      trash[id] = {meta:JSON.stringify(canonical(row)),scenes:Object.fromEntries(M.ordered(work).map(({scene}) =>
        [key(scene.id),scenePayload(scene,prior?.scenes?.[key(scene.id)],device)]))};
    }
    const memos = Object.fromEntries(data.memos.map(memo => [key(memo.id),memoPayload(memo,remote.memos?.[key(memo.id)],device)]));
    return {works,memos,trash,order:JSON.stringify(data.works.map(work => key(work.id)))};
  }
  function unpack(wire) {
    const data = M.makeData();
    const revisions = new Map();
    function memo(id,{title,text,createdAt,modifiedAt,workId,pinned}) {
      return {id,title,text,createdAt,modifiedAt,...(workId ? {workId} : {}),...(pinned ? {pinned} : {})};
    }
    function scene(stub, rows, active) {
      const row = rows?.[key(stub.id)];
      if (!row) throw Error('클라우드에서 장면을 찾지 못했어요.');
      if (active) revisions.set(stub.id,row.revision);
      return {...JSON.parse(row.memo),id:stub.id,title:stub.title,text:row.text,
        versions:Object.values(row.versions || {}),...(row.edited ? {modifiedAt:new Date(row.edited).toISOString()} : {})};
    }
    const chapter = (item,rows,active) => ({...item,scenes:item.scenes.map(stub => scene(stub,rows,active))});
    const part = (item,rows,active) => ({...item,chapters:item.chapters.map(c => chapter(c,rows,active))});
    const work = (item,rows,active) => ({...item,parts:item.parts.map(p => part(p,rows,active))});
    const order = JSON.parse(wire.order || '[]');
    const known = wire.works || {};
    for (const id of new Set([...order,...Object.keys(known)])) {
      const row = known[id];
      if (!row) continue;
      data.works.push(work({...JSON.parse(row.meta),parts:JSON.parse(row.tree)},row.scenes,true));
    }
    data.memos = entries(wire.memos).map(([encoded,row]) => memo(memoId(encoded),row));
    for (const [,row] of entries(wire.trash)) {
      const value = JSON.parse(row.meta);
      value.item = value.kind === 'memo' ? memo(value.item.id,row.memo) :
        {work,part,chapter,scene}[value.kind](value.item,row.scenes,false);
      data.trash.push(value);
    }
    data.trash.sort((a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    return {data:M.read(JSON.stringify(data)),revisions};
  }
  function changes(remote, next) {
    const patch = {};
    function add(path, a, b) {
      if (!same(a,b)) patch[path] = b ?? null;
    }
    for (const id of new Set([...Object.keys(remote.memos || {}),...Object.keys(next.memos)])) {
      add('memos/'+id,remote.memos?.[id],next.memos[id]);
    }
    add('order',remote.order || '[]',next.order);
    for (const group of ['works','trash']) {
      const before = remote[group] || {}, after = next[group];
      for (const id of new Set([...Object.keys(before),...Object.keys(after)])) {
        const path = group + '/' + id, a = before[id], b = after[id];
        if (!a || !b) { add(path,a,b); continue; }
        add(path+'/meta',a.meta,b.meta);
        if (group === 'works') add(path+'/tree',a.tree,b.tree);
        if (group === 'trash') add(path+'/memo',a.memo,b.memo);
        for (const sceneId of new Set([...Object.keys(a.scenes || {}),...Object.keys(b.scenes || {})])) {
          add(path+'/scenes/'+sceneId,a.scenes?.[sceneId],b.scenes?.[sceneId]);
        }
      }
    }
    return patch;
  }
  function slice(data, excluded, other = data) {
    const owner = row => row.workId || (row.kind === 'work' ? row.item.id : row.kind === 'part' ? row.parent :
      M.locate(data,row.kind === 'chapter' ? 'part' : 'chapter',row.parent)?.work.id ||
      M.locate(other,row.kind === 'chapter' ? 'part' : 'chapter',row.parent)?.work.id);
    const includes = id => !excluded.includes(id);
    return {...data,works:data.works.filter(w => includes(w.id)),trash:data.trash.filter(row => row.kind === 'memo' || includes(owner(row)))};
  }
  function combine(shared, privateData, orderFrom = privateData) {
    const works = new Map([...shared.works,...privateData.works].map(w => [w.id,w]));
    const order = new Set([...orderFrom.works.map(w => w.id),...works.keys()]);
    return {...shared,works:[...order].flatMap(id => works.has(id) ? [works.get(id)] : []),
      memos:[...shared.memos,...privateData.memos],
      trash:[...shared.trash,...privateData.trash].sort((a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))};
  }
  function keepPrivateOrder(shared, privateData, orderFrom) {
    const held = new Set(privateData.works.map(work => work.id));
    const next = shared.works[Symbol.iterator]();
    const works = orderFrom.works.map(work => held.has(work.id) ? work : next.next().value).filter(Boolean);
    return combine(shared,privateData,{works:[...works,...next]});
  }
  function split(data, excluded, other) {
    const shared = slice(data,excluded,other);
    const trash = new Set(shared.trash.map(row => row.id));
    return {shared,privateData:{...data,works:data.works.filter(w => excluded.includes(w.id)),memos:[],
      trash:data.trash.filter(row => !trash.has(row.id))}};
  }
  function count(patch, wire, prior) {
    const scenes = new Set();
    const memos = new Set();
    for (const path of Object.keys(patch)) {
      const [group,id,,scene] = path.split('/');
      if (group === 'memos') memos.add(id);
      if (scene) scenes.add(scene);
      if (id && Boolean(wire[group]?.[id]) !== Boolean(prior[group]?.[id])) {
        Object.keys((wire[group]?.[id] || prior[group]?.[id]).scenes || {}).forEach(key => scenes.add(key));
      }
    }
    return scenes.size + memos.size || Number(Object.keys(patch).length > 0);
  }
  root.NovelCloudData = {key,same,pack,unpack,changes,slice,split,combine,keepPrivateOrder,count,timestamp};
})(globalThis);
