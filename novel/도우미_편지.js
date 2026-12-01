(function (root) {
  'use strict';
  const M = root.NovelManuscript, C = root.NovelChecks, F = root.NovelFiles;
  const types = {feedback:'장면 피드백', ideas:'다음 장면 아이디어 3가지', polish:'문장 다듬기 제안',
    dialogue:'대사를 그 인물 말투로', consistency:'설정 충돌 검사', plot:'플롯 구멍·개연성',
    summary:'장 요약·정리', free:'자유 질문'};
  const scopes = {scene:'이 장면',chapter:'이 장',work:'작품'};
  const levels = {sent:0,processing:1,answered:2,done:3};
  const maxSize = 220000;
  const slug = /^[a-z0-9][a-z0-9_-]{0,59}$/u;
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
  const str = (value,max = 2000,min = 0) => typeof value === 'string' && value.length <= max && value.length >= min;
  const date = value => str(value,40,1) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) &&
    Number.isFinite(Date.parse(value));
  const name = request => request.createdAt.replace(/[:.]/gu,'-')+'_'+request.type+'_'+request.id+'.json';
  const encode = value => JSON.stringify(value,null,2)+'\n';
  function readRequest(value) {
    if (value?.version !== 1 || !str(value.id,36,36) || !uuid.test(value.id) || !date(value.createdAt) ||
        !Object.hasOwn(types,value.type) || !Object.hasOwn(scopes,value.scope) ||
        !Object.hasOwn(levels,value.status) || !str(value.workId,512,1) || !str(value.workTitle,250) ||
        !str(value.note,2000) || !Array.isArray(value.scenes) || value.scenes.length > 60 ||
        !value.scenes.every(row => str(row?.id,512,1) && str(row.chapterId,512,1) && str(row.title,250) &&
          Number.isSafeInteger(row.start) && row.start >= 0 && str(row.text,26000)) ||
        !Array.isArray(value.people) || JSON.stringify(value).length > maxSize) throw Error('AI 요청 JSON 형식을 확인해 주세요.');
    return value;
  }
  function locationFits(place, request, needOriginal) {
    if (!str(place?.sceneId,512,1) || !Number.isSafeInteger(place.start) || !str(place.original,6000,needOriginal ? 1 : 0)) return false;
    const excerpt = request.scenes.find(scene => scene.id === place.sceneId);
    const start = place.start - (excerpt?.start ?? 0);
    return Boolean(excerpt && start >= 0 && start+place.original.length <= excerpt.text.length &&
      excerpt.text.slice(start,start+place.original.length) === place.original);
  }
  function readAnswer(value,request) {
    if (value?.version !== 1 || value.requestId !== request.id || !date(value.createdAt) ||
        !Array.isArray(value.suggestions) || !value.suggestions.length || value.suggestions.length > 30 ||
        JSON.stringify(value).length > maxSize) throw Error('AI 답변 JSON 형식을 확인해 주세요.');
    const ids = new Set();
    for (const row of value.suggestions) {
      if (!str(row?.id,60,1) || !slug.test(row.id) || ids.has(row.id) ||
          !str(row.title,250,1) || !str(row.body,8000,1) || !['feedback','idea','replace'].includes(row.kind)) {
        throw Error('AI 답변의 제안 ID, 제목, 설명, 종류를 확인해 주세요.');
      }
      ids.add(row.id);
      if (row.kind === 'replace' && (!str(row.replacement,8000) || row.replacement === row.target?.original ||
          !locationFits(row.target,request,true)) || row.kind !== 'replace' && row.target != null && !locationFits(row.target,request,false)) {
        throw Error('AI 제안이 요청에 들어 있던 원문 위치와 일치하지 않아요.');
      }
      if (row.kind === 'idea' && row.chapterId != null && !request.scenes.some(scene => scene.chapterId === row.chapterId)) {
        throw Error('아이디어에 지정한 장을 요청에서 찾을 수 없어요.');
      }
    }
    return value;
  }
  function makeRequest(work, rows, world, {type,scope,note,cursor,sceneId}) {
    const max = 36000;
    const selected = rows.length <= 60 ? rows : Array.from({length:60},(_,i) => rows[Math.round(i*(rows.length-1)/59)]);
    const perScene = Math.min(26000,Math.floor(max/(selected.length || 1)));
    const seen = new Set();
    const limited = value => (value || '').slice(0,500);
    const scenes = selected.map(({scene,chapter}) => {
      let start = scope === 'scene' ? Math.min(Math.max(0,cursor-Math.floor(perScene/2)),Math.max(0,scene.text.length-perScene)) : 0;
      if (/[\uDC00-\uDFFF]/u.test(scene.text[start] || '')) start--;
      let end = start+perScene;
      if (/[\uDC00-\uDFFF]/u.test(scene.text[end] || '')) end--;
      const text = scene.text.slice(start,end);
      for (const id of [scene.pov,...scene.cast]) {
        const p = world.byKey.get('person:'+id) || world.people.find(row => row.aliases.includes(id));
        if (p) seen.add(p.id);
      }
      for (const hit of world.matches(text)) {
        const people = hit.keys.map(key => world.byKey.get(key)).filter(row => row.kind === 'person');
        const person = people.find(row => seen.has(row.id)) || people.find(row => row.roles.includes('주인공')) || people[0];
        if (person) seen.add(person.id);
      }
      return {id:scene.id,title:scene.title.slice(0,250),chapterId:chapter.id,chapterTitle:chapter.title.slice(0,250),
        start,text,totalLength:scene.text.length,
        memo:{summary:limited(scene.summary),pov:scene.pov,cast:scene.cast.slice(0,20),place:limited(scene.place),
          time:M.timeLabel(scene.time),notes:limited(scene.notes),
          ...Object.fromEntries(Object.keys(C.structure).map(key => [key,limited(scene[key])]))}};
    });
    const people = [...seen].slice(0,24).map(id => {
      const row = world.byKey.get('person:'+id);
      // 비밀이 있는 인물은 말투와 공개 사실만 사용합니다.
      const secret = row.secret?.text || row.secret?.keywords?.length;
      return {id,name:row.name,roles:row.roles.slice(0,6),speech:limited(row.speech),
        facts:row.facts || {},voices:(row.voices || []).slice(0,6).map(limited),
        summary:secret ? '' : limited(row.summary),
        relations:secret ? [] : (row.relations || []).filter(value => !/비밀|숨은 엔딩|진엔딩/u.test(value)).slice(0,6).map(limited)};
    });
    return readRequest({version:1,id:M.id(),createdAt:M.now(),type,scope,status:'sent',workId:work.id,
      workTitle:work.title.slice(0,250),sceneId,note,scenes,people,totalScenes:rows.length});
  }
  const stamp = value => levels[value?.status] ?? -1;
  function merge(records,request,answer = null,owner) {
    const row = records[request.id];
    if (row && row.request.workId !== request.workId || row?.owner && owner && row.owner !== owner) return;
    const next = row ? {...row.request,status:stamp(request)>stamp(row.request) ? request.status : row.request.status} : request;
    const validAnswer = row?.answer || (answer && decode(JSON.stringify(answer),value => readAnswer(value,next)));
    records[request.id] = {request:next,answer:validAnswer,owner:row?.owner || owner || ''};
  }
  function decode(value, reader) {
    try { return reader(F.parse(value)); } catch { return null; }
  }
  function cloudRows(raw) {
    const result = {};
    for (const [id,payload] of Object.entries(raw.requests || {})) {
      const request = decode(payload,readRequest);
      if (!request || request.id !== id) continue;
      const answer = decode(raw.answers?.[id],value => readAnswer(value,request));
      merge(result,request,answer);
    }
    return result;
  }
  async function diskRows(folder, records, workIds, getWork) {
    const out = await folder.getDirectoryHandle('AI_요청함',{create:true});
    const inbox = await folder.getDirectoryHandle('AI_답변함',{create:true});
    for await (const [filename,entry] of out.entries()) {
      if (entry.kind !== 'file' || !filename.endsWith('.json')) continue;
      const file = await entry.getFile();
      if (file.size > maxSize*4) continue;
      const request = decode(await file.text(),readRequest);
      if (request && workIds.has(request.workId) && filename === name(request)) merge(records,request);
    }
    let invalid = 0;
    for (const row of Object.values(records)) {
      const filename = name(row.request);
      const original = await F.fileText(out,filename);
      if (!original) await F.write(out,filename,encode(row.request));
      const submitted = await F.fileText(inbox,filename);
      if (submitted) {
        const answer = decode(submitted,value => readAnswer(value,row.request));
        if (answer) row.answer ||= answer;
        else invalid++;
      } else if (row.answer) await F.write(inbox,filename,encode(row.answer));
      const currentStatus = status(row,getWork(row.request.workId));
      if (stamp({status:currentStatus}) > stamp(row.request)) row.request = {...row.request,status:currentStatus};
      const saved = decode(original,readRequest);
      if (saved && stamp(row.request) > stamp(saved)) {
        // 처리 프로그램이 요청 상태를 함께 쓸 수 있으므로 새 진행 상태를 보존합니다.
        const latest = decode(await F.fileText(out,filename),readRequest);
        if (latest && stamp(row.request) > stamp(latest)) await F.write(out,filename,encode(row.request));
      }
    }
    return {records,invalid};
  }
  const requestKey = 'writing-assistant-mail';
  function update(mutator) {
    return F.exclusive(requestKey,async () => {
      const records = await F.store(requestKey) || {};
      await mutator(records);
      await F.store(requestKey,records);
      return records;
    });
  }
  function status(row,work) {
    const suggestions = row.answer?.suggestions;
    if (suggestions?.every(item => ['accepted','rejected'].includes(decision(work,row.request.id,item.id)?.status))) return 'done';
    if (row.answer) return 'answered';
    return row.request.status;
  }
  const decision = (work,id,card) => C.assistant(work).decisions?.[id+':'+card];
  function replacement(text,target) {
    const end = target.start + target.original.length;
    return text.slice(target.start,end) === target.original ? {start:target.start,end} : null;
  }
  root.NovelMail = {types,scopes,levels,maxSize,name,encode,readRequest,readAnswer,makeRequest,merge,
    cloudRows,diskRows,requestKey,update,status,decision,replacement,stamp};
})(globalThis);
