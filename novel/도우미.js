(function (root) {
  'use strict';
  const M = root.NovelManuscript, F = root.NovelFiles, C = root.NovelChecks, A = root.NovelMail;
  const U = root.NovelUI, UI = root.NovelAssistantUI;
  const {e,btn,opt,label,textField,area,select} = U;
  const list = value => [...new Set(value.split(/[,，\n]/u).map(term => term.trim()).filter(Boolean))];
  const write = (work,map,key,row) => {
    const target = work.assistant ||= {};
    const value = {...row,updated:M.now()};
    if (map) (target[map] ||= {})[key] = value;
    else target[key] = value;
    return value;
  };
  const log = (work,key,kind,title) => write(work,'journal',M.today()+':'+key,{day:M.today(),kind,title});
  function start(ctx) {
    let tab = 'checks', scope = 'scene', selected = '', message = '', records = {}, running, pending = false;
    let cache = [], sending = false;
    const work = ctx.work;
    const visible = () => Object.values(records).filter(row => !row.owner || row.owner === ctx.cloud()?.view.session?.uid);
    const chapter = () => ctx.current()?.chapter || M.chapters(work())[0]?.chapter;
    const enabled = () => ({scene:Boolean(ctx.current()),chapter:Boolean(chapter()),work:true});
    const effective = () => enabled()[scope] ? scope : enabled().chapter ? 'chapter' : 'work';
    const rows = mode => C.scoped(work(),mode,ctx.current()?.item.id,chapter()?.id);
    function report(mode) {
      const keys = [work(),ctx.world(),ctx.revision(),mode,ctx.current()?.item.id];
      const prior = cache.find(row => row.keys.every((key,i) => key===keys[i]));
      if (prior) return prior.value;
      const value = C.analyze(work(),rows(mode),ctx.world());
      cache = [{keys,value},...cache].slice(0,3);
      return value;
    }
    const transport = () => {
      if (ctx.folder() && ctx.cloud()?.view.session) return '원고 폴더와 Firebase 요청함을 확인해요.';
      if (ctx.folder()) return '연결한 원고 폴더의 요청함과 답변함을 확인해요.';
      if (ctx.cloud()?.view.session) return 'Firebase 요청함에 보관해요. PC에서 원고 폴더를 연결하면 파일로 처리할 수 있어요.';
      return '이 기기의 요청함에 저장해요. 요청을 JSON으로 받은 뒤 답변을 열 수 있어요.';
    };
    const forWork = row => row.request.workId === work()?.id;
    function panel(full) {
      const mode = effective();
      return UI.panel({tab,scope:mode,enabled:enabled(),work:work(),report:['checks','flow','hooks'].includes(tab) ? report(mode) : null,
        whole:tab === 'journal' ? report('work') : null,records:visible(),selected,message,transport:transport(),full});
    }
    const home = () => work() ? UI.home(report('work'),work(),visible()) : '';
    function setTab(id) { if (Object.hasOwn(UI.tabs,id)) tab = id; }
    function setScope(value) { scope = value; ctx.refresh(); }
    function setRequest(value) { selected = value; ctx.refresh(); }
    const renderAffected = () => ctx.refresh();
    function recordReplies() {
      let changed = false;
      for (const row of visible()) {
        const owner = ctx.workById(row.request.workId);
        const key = 'received:'+row.request.id;
        if (!row.answer || !owner || C.assistant(owner).journal?.[key]) continue;
        write(owner,'journal',key,{kind:'received',day:M.today(new Date(row.answer.createdAt)),
          count:row.answer.suggestions.length});
        changed = true;
      }
      if (changed) ctx.save(false);
    }
    async function refresh() {
      if (running) { pending = true; return running; }
      const cloud = ctx.cloud();
      const uid = cloud?.view.session?.uid || '';
      const folder = ctx.folder();
      const allowed = new Set(ctx.workIds());
      let folderError = '', cloudError = '';
      const same = () => uid === (ctx.cloud()?.view.session?.uid || '') && folder === ctx.folder();
      const allowedRecord = row => allowed.has(row.request.workId) && (!row.owner || row.owner===uid);
      const folderSync = async () => {
        if (!folder || !same()) return;
        const found = Object.fromEntries(Object.entries(records).filter(([,row]) => allowedRecord(row)));
        try {
          const result = await F.exclusive('도우미 폴더',() => A.diskRows(folder,structuredClone(found),allowed,ctx.workById));
          if (!same()) return;
          records = await A.update(stored => Object.values(result.records).forEach(row => A.merge(stored,row.request,row.answer,row.owner)));
          if (result.invalid) folderError = '원문 위치나 JSON 형식이 맞지 않는 답변 파일 '+result.invalid+'개가 있어요.';
        } catch (error) { folderError = 'AI 폴더를 확인해 주세요. '+error.message; }
      };
      const start = JSON.stringify(records);
      const previous = message;
      running = (async () => {
        records = await F.store(A.requestKey) || {};
        await folderSync();
        if (uid && navigator.onLine && same()) {
          try {
            const remote = await cloud.exchangeAI(uid,(raw,account) => {
              const known = A.cloudRows(raw);
              const excluded = new Set(account?.excluded || []);
              const patch = {};
              for (const row of Object.values(records)) {
                if (row.owner !== uid || excluded.has(row.request.workId)) continue;
                const {request,answer} = row;
                const original = known[request.id];
                if (original && original.request.workId !== request.workId) continue;
                const owner = ctx.workById(request.workId);
                const status = owner ? A.status(row,owner) : request.status;
                const next = {...request,status};
                if (!original || A.stamp(next) > A.stamp(original.request)) patch['ai/requests/'+request.id] = JSON.stringify(next);
                if (answer && !original?.answer) patch['ai/answers/'+request.id] = JSON.stringify(answer);
              }
              return patch;
            });
            if (remote && same()) {
              const incoming = A.cloudRows(remote);
              records = await A.update(stored => Object.values(incoming).forEach(row => A.merge(stored,row.request,row.answer,uid)));
              await folderSync();
            }
          } catch (error) { cloudError = 'AI 연동 대기 · '+error.message; }
        } else if (uid && !navigator.onLine) cloudError = '오프라인 · 연결되면 요청과 답변을 확인해요.';
        message = [folderError,cloudError].filter(Boolean).join(' ');
        recordReplies();
        if (previous !== message || start !== JSON.stringify(records)) renderAffected();
      })().catch(error => {
        message = '요청함을 열지 못했어요. '+error.message;
        renderAffected();
      }).finally(() => {
        running = null;
        if (pending) { pending = false; void refresh(); }
      });
      return running;
    }
    function ask() {
      ctx.dialog('AI에게 부탁하기','ai-ask-form',
        label('부탁 종류',select('type',opt(Object.entries(A.types),'feedback')))+
        label('원고 범위',select('scope',Object.entries(A.scopes).map(([id,text]) => '<option value="'+id+'" '+
          (enabled()[id] ? '' : 'disabled ')+(effective()===id ? 'selected' : '')+'>'+e(text)+'</option>').join('')))+
        label('덧붙일 말',area('note','','rows="4" maxlength="2000" placeholder="어떤 점을 함께 살펴보고 싶은가요?"'))+
        '<p class="form-hint">'+e(transport())+' 선택 범위의 본문 발췌, 장면 메모, 관련 인물 설정이 담겨요.</p>'+
        '<p class="form-hint">장면 하나는 최대 26,000자까지 담고, 긴 장이나 작품은 여러 장면에서 발췌해요.</p>','요청 보내기');
    }
    async function send(values) {
      if (sending) return;
      const w = work(), use = values.get('scope'), type = values.get('type'), note = values.get('note').trim();
      if (!enabled()[use]) throw Error('요청 범위에 해당하는 장면이나 장을 골라 주세요.');
      if (type === 'free' && !note) throw Error('자유 질문을 덧붙일 말에 적어 주세요.');
      const request = A.makeRequest(w,rows(use),ctx.world(),{type,scope:use,note,cursor:ctx.cursor(),sceneId:ctx.current()?.item.id || ''});
      const cloud = ctx.cloud();
      const owner = cloud?.view.account?.excluded?.includes(w.id) ? '' : cloud?.view.session?.uid;
      sending = true;
      try { records = await A.update(stored => A.merge(stored,request,null,owner)); }
      finally { sending = false; }
      selected = request.id;
      tab = 'mail';
      ctx.close();
      ctx.open('mail',true);
      ctx.toast('요청함에 저장했어요.');
      void refresh();
    }
    function habits() {
      ctx.dialog('버릇 낱말','ai-habits-form',label('점검할 낱말',area('words',
        (C.assistant(work()).habits?.value || C.habits).join(', '),'rows="4" maxlength="1000"'),'쉼표나 줄바꿈으로 나눠 적으세요. 칸을 비우면 버릇 낱말 점검을 쉬어요.'),'저장');
    }
    function hook(id) {
      const row = C.assistant(work()).hooks?.[id] || {title:'',seed:ctx.current()?.item.id || '',payoff:'',status:'open',words:[]};
      const choices = [['','미정'],...M.ordered(work()).map(({scene,chapter}) => [scene.id,chapter.title+' · '+scene.title])];
      ctx.dialog(id ? '떡밥 편집' : '떡밥 추가','ai-hook-form',
        '<input type="hidden" name="key" value="'+e(id)+'">'+
        label('떡밥 이름',textField('title',row.title,'required maxlength="200"'))+
        label('심은 장면',select('seed',opt(choices,row.seed)))+
        label('회수할 장면',select('payoff',opt(choices,row.payoff)))+
        label('상태',select('status',opt(Object.entries(UI.hookStates),row.status)))+
        label('연결 낱말',textField('words',row.words.join(', '),'maxlength="300"'),'본문에 있는 표현을 쉼표로 나눠 적으세요.')+
        '<label class="check"><input type="checkbox" name="secret" '+(row.secret ? 'checked' : '')+'>비밀 · 회수 장면 이전의 노출 점검</label>',
        '떡밥 저장',id ? btn('ai-hook-remove','목록에서 빼기',{id}) : '');
    }
    function goals() {
      const sheet = C.assistant(work()), goal = sheet.goal || {};
      const number = 'type="number" min="0" max="99999999" step="1"';
      ctx.dialog('작품과 장 목표','ai-goals-form',
        label('작품 목표 (글자 수)',textField('target',goal.target || '',number))+
        label('마감',textField('deadline',goal.deadline || '','type="date"'))+
        M.chapters(work()).map(({chapter}) => label(chapter.title+' 목표 (글자 수)',
          textField('chapter-'+e(chapter.id),sheet.chapterGoals?.[chapter.id]?.target || '',number))).join(''),'목표 저장');
    }
    const getRow = id => visible().find(row => row.request.id===id && forWork(row));
    const getCard = (id,card) => getRow(id)?.answer?.suggestions.find(row => row.id===card);
    function note(id,card) {
      ctx.dialog('제안 메모','ai-note-form','<input type="hidden" name="request" value="'+e(id)+'">'+
        '<input type="hidden" name="card" value="'+e(card)+'">'+
        label('내 메모',area('note',A.decision(work(),id,card)?.note || '','rows="4" maxlength="1200"')),'메모 저장');
    }
    function choose(id,button) {
      const card = button.dataset.card, status = button.dataset.value;
      const w = work(), item = getCard(id,card), old = A.decision(w,id,card);
      if (!item || ['accepted','rejected'].includes(old?.status)) return;
      if (status === 'accepted') {
        const request = getRow(id).request;
        if (item.kind === 'replace') {
          const earlier = getRow(id).answer.suggestions.filter(row => row.kind==='replace' &&
            row.target.sceneId===item.target.sceneId && A.decision(w,id,row.id)?.status==='accepted');
          const start = item.target.start, end = start+item.target.original.length;
          let offset = 0;
          for (const {target,replacement} of earlier) {
            const priorEnd = target.start+target.original.length;
            if (target.start < end && priorEnd > start) throw Error('이미 수락한 제안과 원문 범위가 겹쳐요. 현재 원고를 확인해 주세요.');
            if (priorEnd <= start) offset += replacement.length-target.original.length;
          }
          ctx.replace({...item.target,start:start+offset},item.replacement,w);
        }
        if (item.kind === 'idea') {
          const source = request.scenes.find(row => row.id===request.sceneId);
          const chapterId = item.chapterId || source?.chapterId || request.scenes.at(-1)?.chapterId || chapter()?.id;
          const parent = ctx.ensureChapter(chapterId);
          const sceneId = 'ai-'+id+'-'+card;
          if (!M.ordered(w).some(row => row.scene.id === sceneId)) {
            const scene = {...M.makeScene(item.title),id:sceneId,summary:item.body};
            M.checkpoint(scene,'AI 제안 수락');
            parent.scenes.push(scene);
          }
        }
        if (item.kind === 'feedback') {
          const target = M.ordered(w).find(({scene}) =>
            scene.id === (item.target?.sceneId || request.sceneId || request.scenes[0]?.id));
          if (target) M.checkpoint(target.scene,'AI 제안 수락');
        }
        log(w,id+':'+card,'accepted','AI 제안 수락 · '+item.title);
      }
      write(w,'decisions',id+':'+card,{...old,status});
      ctx.save(true);
      if (status === 'accepted') ctx.toast(item.kind==='replace' ? '해당 부분을 바꾸고 판 기록에 남겼어요.' :
        item.kind==='idea' ? '아이디어를 새 장면의 요약에 담았어요.' : '제안 수락을 기록했어요.');
      void refresh();
    }
    function task(id,button) {
      const w = work(), status = button.dataset.value;
      const issue = report(effective()).issues.find(row => row.id===id);
      const before = C.assistant(w).tasks?.[id];
      if (!issue && !before) return;
      const row = issue ? {message:issue.message,group:issue.group,sceneId:issue.scene?.id || '',from:issue.from} : before;
      write(w,'tasks',id,{...row,status:status==='open' ? '' : status});
      if (status === 'done') log(w,'check:'+id,'fix',row.message);
      ctx.save(false);
    }
    function submit(form,values) {
      if (form === 'ai-ask-form') return send(values);
      const w = work();
      if (form === 'ai-habits-form') write(w,null,'habits',{value:list(values.get('words')).slice(0,40)});
      if (form === 'ai-hook-form') {
        const title = values.get('title').trim();
        if (!title) throw Error('떡밥 이름을 적어 주세요.');
        const id = values.get('key') || M.id();
        const seed = values.get('seed'), payoff = values.get('payoff');
        if (seed && payoff && rows('work').findIndex(row => row.scene.id===seed) > rows('work').findIndex(row => row.scene.id===payoff)) {
          throw Error('회수 장면은 심은 장면 뒤에서 골라 주세요.');
        }
        write(w,'hooks',id,{id,title,seed,payoff,status:values.get('status'),words:list(values.get('words')),secret:values.has('secret')});
      }
      if (form === 'ai-goals-form') {
        write(w,null,'goal',{target:+values.get('target'),deadline:values.get('deadline')});
        for (const {chapter} of M.chapters(w)) {
          const target = +(values.get('chapter-'+chapter.id) || 0);
          if (target !== (C.assistant(w).chapterGoals?.[chapter.id]?.target || 0)) write(w,'chapterGoals',chapter.id,{target});
        }
      }
      if (form === 'ai-note-form') {
        const id = values.get('request'), card = values.get('card');
        if (!getCard(id,card)) throw Error('이 작품에서 제안 카드를 찾을 수 없어요.');
        write(w,'decisions',id+':'+card,{...A.decision(w,id,card),note:values.get('note').trim()});
      }
      ctx.close();
      ctx.save(false);
    }
    async function openAnswer(file) {
      if (file.size > A.maxSize*4) throw Error('답변 파일의 크기를 확인해 주세요.');
      const value = F.parse(await file.text());
      const row = getRow(value?.requestId);
      if (!row) throw Error('이 작품의 요청함에서 해당 요청을 찾을 수 없어요.');
      const answer = A.readAnswer(value,row.request);
      records = await A.update(stored => A.merge(stored,row.request,answer,row.owner));
      selected = row.request.id;
      recordReplies();
      ctx.refresh();
      void refresh();
    }
    const actions = {
      'ai-open':id => ctx.open(id),
      'ai-tab':id => {setTab(id);ctx.refresh();},
      'ai-ask':ask,'ai-habits':habits,'ai-hook':hook,'ai-goals':goals,
      'ai-hook-remove':id => {write(work(),'hooks',id,{id,deleted:true});ctx.close();ctx.save(false);},
      'ai-task':task,'ai-choose':choose,'ai-note':(id,button) => note(id,button.dataset.card),
      'ai-refresh':refresh,'ai-import':ctx.importFile,
      'ai-download':id => {const row = getRow(id);if (row) F.download(A.name(row.request),A.encode(row.request));}
    };
    return {panel,home,actions,submit,openAnswer,refresh,setScope,setRequest,setTab};
  }
  root.NovelAssistant = {start,log};
})(globalThis);
