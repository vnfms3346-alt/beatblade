(function (root) {
  'use strict';
  const M = root.NovelManuscript;
  const children = {work:'parts',part:'chapters',chapter:'scenes'};
  const kinds = ['work','part','chapter','scene'];
  function lists(nodes) {
    const grouped = new Map();
    for (const node of nodes.values()) {
      if (!grouped.has(node.parent)) grouped.set(node.parent,[]);
      grouped.get(node.parent).push(node);
    }
    return grouped;
  }
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k,canonical(value[k])])) : value;
  // 두 정수 지문으로 공통 판의 장면 내용만 기록합니다. 폴더 파일은 별도로 SHA-256을 씁니다.
  function digest(value) {
    const raw = JSON.stringify(canonical(value));
    let first = 0x811c9dc5, second = 0x9e3779b9;
    for (let i=0;i<raw.length;i++) {
      const code = raw.charCodeAt(i);
      first = Math.imul(first ^ code, 0x01000193);
      second = Math.imul(second ^ code, 0x85ebca77);
    }
    return (first>>>0).toString(16).padStart(8,'0') + (second>>>0).toString(16).padStart(8,'0');
  }
  function scan(items, kind = 'work', parent = '', nodes = new Map()) {
    for (const item of items) {
      const {versions,modifiedAt,conflictOf,conflictKey,...content} = item;
      if (children[kind]) delete content[children[kind]];
      if (kind === 'work') for (const key of ['last','lastWritten','edited','days']) delete content[key];
      nodes.set(item.id,{kind,item,parent,signature:digest(content)});
      if (children[kind]) scan(item[children[kind]],kinds[kinds.indexOf(kind)+1],item.id,nodes);
    }
    return nodes;
  }
  function trashNodes(data) {
    const nodes = new Map();
    for (const row of data.trash) {
      if (row.kind === 'memo') continue;
      for (const [id,node] of scan([row.item],row.kind,row.parent || '')) {
        if (!nodes.has(id) || Date.parse(row.date)>Date.parse(nodes.get(id).date)) nodes.set(id,{...node,date:row.date});
      }
    }
    return nodes;
  }
  const tag = node => node ? [node.parent,node.signature] : null;
  const memoTag = memo => digest([memo.title,memo.text,memo.createdAt,memo.workId || '',Boolean(memo.pinned)]);
  function deletedMemos(data) {
    return new Map(data.trash.filter(row => row.kind === 'memo')
      .sort((a,b) => Date.parse(a.date)-Date.parse(b.date)).map(row => [row.item.id,row.item]));
  }
  function manifest(data) {
    const nodes = scan(data.works);
    const deleted = [...trashNodes(data).keys()].filter(id => !nodes.has(id));
    return {revision:data.revision,
      nodes:Object.fromEntries([...nodes].map(([id,node]) => [id,tag(node)])),
      order:Object.fromEntries([...lists(nodes)].map(([id,rows]) => [id,rows.map(row => row.item.id)])),
      deleted,
      memos:Object.fromEntries(data.memos.map(row => [row.id,memoTag(row)])),
      memoDeleted:[...deletedMemos(data).keys()]};
  }
  const compare = (a,b) => a===b || same(a,b);
  const entry = (base,id) => base?.nodes && Object.hasOwn(base.nodes,id) ? base.nodes[id] : null;
  function versionDate(node, data) {
    for (const date of [node.item.modifiedAt,node.item.versions?.[0]?.date,data.savedAt]) {
      if (Number.isFinite(Date.parse(date))) return Date.parse(date);
    }
    return 0;
  }
  function history(a,b,chosen) {
    const rows = [...new Map([...a.versions,...b.versions].map(row => [row.id,row])).values()];
    rows.sort((x,y) => Date.parse(y.date)-Date.parse(x.date));
    const head = rows.find(row => row.text === chosen.text);
    chosen.versions = (head ? [head,...rows.filter(row => row !== head)] : rows).slice(0,30);
  }
  function orderIds(local, remote, base) {
    const shared = local.filter(id => remote.includes(id) && (!base || base.includes(id)));
    const localOrder = local.filter(id => shared.includes(id));
    const remoteOrder = remote.filter(id => shared.includes(id));
    const preferRemote = base && compare(localOrder,base.filter(id => shared.includes(id))) && !compare(localOrder,remoteOrder);
    const result = [...(preferRemote ? remote : local)];
    const other = preferRemote ? local : remote;
    for (const [index,id] of other.entries()) {
      if (result.includes(id)) continue;
      const next = other.slice(index+1).find(candidate => result.includes(candidate));
      result.splice(next === undefined ? result.length : result.indexOf(next),0,id);
    }
    return result;
  }
  function changedCount(data, base) {
    if (!base) return data.works.reduce((count,work) => count+M.ordered(work).length,0);
    const live = scan(data.works);
    const deleted = trashNodes(data);
    const changed = new Set([...live].filter(([id,node]) => node.kind === 'scene' &&
      !compare(tag(node),entry(base,id))).map(([id]) => id));
    for (const [id,node] of deleted) if (node.kind === 'scene' && !live.has(id) && entry(base,id)) changed.add(id);
    for (const [parent,rows] of lists(live)) {
      const before = base.order?.[parent];
      if (!Array.isArray(before)) continue;
      const after = rows.filter(row => row.kind === 'scene' && before.includes(row.item.id)).map(row => row.item.id);
      const comparable = before.filter(id => after.includes(id));
      after.forEach((id,index) => { if (id !== comparable[index]) changed.add(id); });
    }
    return changed.size;
  }
  function changedMemoCount(data, base) {
    const live = new Map(data.memos.map(row => [row.id,memoTag(row)]));
    const deleted = deletedMemos(data);
    const changed = [...live].filter(([id,tag]) => base?.memos?.[id] !== tag).length;
    return changed + Object.keys(base?.memos || {}).filter(id => !live.has(id) && deleted.has(id)).length;
  }
  function memoCopy(memo, title = M.memoTitle(memo)) {
    // 같은 충돌을 다시 합쳐도 사본 ID가 같도록 원래 ID와 보관할 판으로 UUID를 만듭니다.
    const source = [memo.id,memoTag(memo),memo.modifiedAt];
    const hex = digest(source) + digest([...source,'메모 충돌']);
    const id = `${hex.slice(0,8)}-${hex.slice(8,12)}-8${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20)}`;
    return {...memo,id,title:title + ' (충돌)'};
  }
  function mergeMemos(local,remote,base) {
    const left = new Map(local.memos.map(row => [row.id,row]));
    const right = new Map(remote.memos.map(row => [row.id,row]));
    const leftTrash = deletedMemos(local), rightTrash = deletedMemos(remote);
    const live = new Map();
    const copies = new Map();
    for (const id of new Set([...left.keys(),...right.keys()])) {
      const a = left.get(id), b = right.get(id);
      const origin = base?.memos && Object.hasOwn(base.memos,id) ? base.memos[id] : undefined;
      let winner = a || b;
      if (a && b) {
        const mine = memoTag(a), theirs = memoTag(b);
        const newer = Date.parse(b.modifiedAt) > Date.parse(a.modifiedAt) ? b : a;
        if (mine === theirs) winner = newer;
        else if (mine === origin) winner = b;
        else if (theirs !== origin) {
          winner = newer;
          const copy = memoCopy(winner === a ? b : a);
          if (!left.has(copy.id) && !right.has(copy.id) && !leftTrash.has(copy.id) && !rightTrash.has(copy.id)) copies.set(copy.id,copy);
        }
      } else {
        const removed = (a ? rightTrash : leftTrash).get(id);
        if (removed && !base?.memoDeleted?.includes(id)) {
          const signature = memoTag(winner);
          if (signature === origin || !origin && signature === memoTag(removed)) continue;
          const copy = memoCopy(winner);
          if (!left.has(copy.id) && !right.has(copy.id) && !leftTrash.has(copy.id) && !rightTrash.has(copy.id)) copies.set(copy.id,copy);
          continue;
        }
      }
      live.set(id,winner);
    }
    return {memos:structuredClone([...live.values(),...copies.values()]),conflicts:copies.size};
  }
  function merge(local, remote, base = remote.syncBase, {remoteRevisions = new Set(), keepLocal = ''} = {}) {
    const left = scan(local.works), right = scan(remote.works);
    const leftTrash = trashNodes(local), rightTrash = trashNodes(remote);
    const localLists = lists(left), remoteLists = lists(right);
    const chosen = new Map(), removed = new Map(), copies = [];
    const copyKeys = new Set([...left.values(),...right.values()].map(node => node.item.conflictKey).filter(Boolean));
    let conflicts = 0;
    for (const id of new Set([...left.keys(),...right.keys()])) {
      const a = left.get(id), b = right.get(id);
      const origin = entry(base,id);
      let winner = a || b;
      let other;
      if (a && b) {
        if (a.kind !== b.kind) throw Error('두 원고에서 같은 ID를 다른 항목에 사용하고 있어요.');
        if (compare(tag(a),tag(b))) {
          if (remoteRevisions.has(id) || versionDate(b,remote) > versionDate(a,local)) winner = b;
        } else if (compare(tag(a),origin)) winner = b;
        else if (!compare(tag(b),origin) || remoteRevisions.has(id)) {
          if (id !== keepLocal && versionDate(b,remote) > versionDate(a,local)) winner = b;
          if (a.kind === 'scene') {
            const alternate = winner === a ? b : a;
            const key = id + ':' + alternate.parent + ':' + alternate.signature;
            if (!copyKeys.has(key)) {
              copyKeys.add(key);
              copies.push({parent:alternate.parent, after:id,
                item:{...structuredClone(alternate.item),id:M.id(),conflictOf:id,conflictKey:key}});
              conflicts++;
            }
          }
        }
        other = winner === a ? b : a;
      } else {
        const deleted = (a ? rightTrash : leftTrash).get(id);
        const wasDeleted = Array.isArray(base?.deleted) && base.deleted.includes(id);
        if (deleted && !wasDeleted) {
          if (compare(tag(winner),origin) || !origin && compare(tag(winner),tag(deleted))) {
            removed.set(id,winner);
            continue;
          }
          if (winner.kind === 'scene') {
            if (!winner.item.conflictOf) conflicts++;
            winner = {...winner,item:{...winner.item,conflictOf:id}};
          }
        }
      }
      const item = structuredClone(winner.item);
      if (winner.kind === 'scene' && other && !(winner === b && remoteRevisions.has(id)) &&
          (compare(tag(a),tag(b)) || compare(tag(other),origin))) history(a.item,b.item,item);
      if (winner.kind === 'work' && other) {
        for (const [day,count] of Object.entries(other.item.days)) item.days[day] = Math.max(count,item.days[day] || 0);
        if (a.item.assistant || b.item.assistant) item.assistant = M.mergeAssistant(a.item.assistant,b.item.assistant);
      }
      if (children[winner.kind]) item[children[winner.kind]] = [];
      chosen.set(id,{...winner,item});
    }
    // 상위 항목이 휴지통에 있어도 반대편에서 고친 장면의 경로를 복구합니다.
    function ensurePath(parent) {
      if (!parent || chosen.has(parent)) return;
      const node = removed.get(parent) || left.get(parent) || right.get(parent);
      if (!node || !children[node.kind]) return;
      ensurePath(node.parent);
      chosen.set(parent,{...node,item:{...structuredClone(node.item),[children[node.kind]]:[]}});
    }
    for (const node of chosen.values()) ensurePath(node.parent);
    for (const copy of copies) ensurePath(copy.parent);
    function build(parent = '') {
      const ids = rows => (rows || []).filter(node => chosen.get(node.item.id)?.parent === parent).map(node => node.item.id);
      const before = base?.order?.[parent];
      const order = orderIds(ids(localLists.get(parent)),ids(remoteLists.get(parent)),Array.isArray(before) ? before : null);
      const result = order.map(id => {
        const {kind,item} = chosen.get(id);
        if (children[kind]) item[children[kind]] = build(id);
        return item;
      });
      for (const copy of copies.filter(row => row.parent === parent)) {
        const index = result.findIndex(item => item.id === copy.after);
        result.splice(index < 0 ? result.length : index+1,0,copy.item);
      }
      return result;
    }
    const previouslyDeleted = new Set(Array.isArray(base?.deleted) ? base.deleted : []);
    const memoMerge = mergeMemos(local,remote,base);
    const restoredMemos = new Set(memoMerge.memos.map(row => row.id));
    const trash = [...new Map([...remote.trash,...local.trash].map(row => [row.id,row])).values()]
      .filter(row => row.kind === 'memo' ? !base?.memoDeleted?.includes(row.item.id) || !restoredMemos.has(row.item.id) :
        !previouslyDeleted.has(row.item.id) || !chosen.has(row.item.id));
    const data = {...local,works:build(),memos:memoMerge.memos,trash:structuredClone(trash),workspaceTouched:true};
    data.syncBase = manifest(remote);
    return {data,conflicts,memoConflicts:memoMerge.conflicts};
  }
  root.NovelSync = {manifest,merge,mergeMemos,changedCount,changedMemoCount};
})(globalThis);
