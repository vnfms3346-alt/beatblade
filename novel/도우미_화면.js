(function (root) {
  'use strict';
  const M = root.NovelManuscript, U = root.NovelUI, C = root.NovelChecks, A = root.NovelMail;
  const {e,btn,opt,fmt,longDate} = U;
  const tabs = {checks:'고칠 것',flow:'흐름',hooks:'떡밥',mail:'요청·답변',journal:'일지·목표'};
  const labels = {sent:'보냄',processing:'처리 중',answered:'답변 옴',done:'완료'};
  const states = {accepted:'수락',rejected:'거절',deferred:'보류'};
  const taskStates = {done:'완료',ignored:'무시',later:'나중에'};
  const hookStates = {planned:'구상',open:'미회수',resolved:'회수 완료'};
  const disabled = flag => flag ? 'disabled' : '';
  function issueList(issues, short = false) {
    return issues.length ? '<div class="ai-list">'+issues.map(row =>
      '<article class="ai-item" data-ai-group="'+e(row.group)+'"><div class="ai-item-head"><small>'+e(C.groups[row.group] || '고칠 것')+
      (row.scene ? ' · '+e(row.scene.title) : '')+'</small>'+(row.status ? '<b class="ai-badge">'+e(taskStates[row.status])+'</b>' : '')+
      '</div><p>'+e(row.message)+'</p><div class="actions">'+
      (row.scene ? btn('ai-jump','위치 보기',{id:row.scene.id,attrs:'data-offset="'+e(row.from)+'"'}) : '')+
      (short ? '' : Object.entries({...taskStates,open:'다시 열기'}).filter(([key]) => row.status ? key === 'open' : key !== 'open')
        .map(([key,label]) => btn('ai-task',label,{id:row.id,attrs:'data-value="'+key+'"'})).join(''))+'</div></article>').join('')+'</div>' :
      '<p class="muted">표시할 항목이 없어요.</p>';
  }
  function checks(report,work) {
    const current = new Set(report.issues.map(row => row.id));
    const saved = Object.entries(C.assistant(work).tasks || {}).flatMap(([id,row]) => !current.has(id) && row.status ?
      [{...row,id,scene:M.ordered(work).find(entry => entry.scene.id === row.sceneId)?.scene}] : []);
    const open = report.issues.filter(row => !row.status);
    const held = report.issues.filter(row => row.status);
    return '<header class="ai-section-head"><div><h2>고칠 것 <span>'+open.length+'</span></h2><p>규칙으로 발견한 후보예요. 의도한 표현은 무시해도 돼요.</p></div>'+
      btn('ai-habits','버릇 낱말')+'</header>'+issueList(open)+
      (held.length || saved.length ? '<details class="ai-disclosure" '+(!open.length ? 'open' : '')+'><summary>완료·무시·나중에 '+(held.length+saved.length)+
      '</summary>'+issueList([...held,...saved])+'</details>' : '')+
      '<details class="ai-disclosure"><summary>장면 구조 확인 목록</summary><ul>'+
      Object.values(C.checklist).map(title => '<li>'+e(title)+'</li>').join('')+'</ul>'+
      btn('ai-memo','장면 메모 열기')+'</details>';
  }
  function flow(report) {
    const max = Math.max(1,...report.metrics.map(row => row.size));
    const bar = (label,value,unit,limit,cls) => '<div class="ai-meter '+cls+'"><span>'+label+'</span>'+
      '<progress aria-label="'+label+'" max="'+limit+'" value="'+value+'"></progress><b>'+
      (unit === '/5' && !value ? '미정' : fmt(value)+unit)+'</b></div>';
    return '<header class="ai-section-head"><div><h2>장면 흐름</h2><p>분량, 대사 비율과 작가가 적은 긴장도를 비교해요.</p></div></header>'+
      (report.metrics.length ? '<div class="ai-list">'+report.metrics.map(({scene,size,ratio,tension}) =>
        '<article class="ai-item ai-flow-row">'+btn('ai-jump',scene.title,{id:scene.id,cls:'quiet ai-scene-title'})+
        bar('분량',size,'자',max,'length')+bar('대사',ratio,'%',100,'speech')+bar('긴장',tension,'/5',5,'tension')+
        report.issues.filter(issue => issue.group==='pace' && issue.scene.id===scene.id).map(row => '<p class="ai-flag">'+e(row.message)+'</p>').join('')+
        '</article>').join('')+'</div>' : '<p class="muted">이 범위에 장면이 없어요.</p>')+
      '<section class="ai-cast"><h2>주요 인물 비중</h2><p class="muted">장면 메모나 원고에 나온 인물, 화자를 확인할 수 있는 대사를 셉니다.</p>'+
      '<div class="ai-list">'+report.cast.map(row => '<article class="ai-item"><strong>'+e(row.person.label)+'</strong><p>'+
      row.shown.length+'장면 · 대사 '+row.lines+'줄 ('+fmt(row.speech)+'자) · 관계 변화 '+row.changes+'장면</p>'+
      (row.gap >= 4 ? '<small class="ai-flag">'+row.gap+'장면째 미등장</small>' : '')+
      (row.last ? btn('ai-jump','마지막 등장',{id:row.last.id,cls:'quiet'}) : '')+'</article>').join('')+'</div></section>';
  }
  function hooks(report,work,scope) {
    const rows = report.hooks.filter(row => scope === 'work' || row.inScope);
    const title = id => id ? M.ordered(work).find(row => row.scene.id === id)?.scene.title || '장면을 찾을 수 없어요' : '미정';
    return '<header class="ai-section-head"><div><h2>떡밥 목록</h2><p>심은 장면과 회수할 장면, 연결 낱말을 적어 두세요.</p></div>'+
      btn('ai-hook','떡밥 추가',{cls:'primary'})+'</header><div class="ai-list">'+(rows.length ? rows.map(row =>
      '<article class="ai-item"><div class="ai-item-head"><strong>'+e(row.title)+'</strong><b class="ai-badge">'+
      e(hookStates[row.status])+(row.secret ? ' · 비밀' : '')+'</b></div><dl class="ai-pair"><dt>심음</dt><dd>'+e(title(row.seed))+
      '</dd><dt>회수</dt><dd>'+e(title(row.payoff))+'</dd><dt>낱말</dt><dd>'+e(row.words.join(', ') || '미정')+'</dd></dl>'+
      '<div class="actions">'+row.linked.map(({scene,from}) => btn('ai-jump',scene.title,{id:scene.id,attrs:'data-offset="'+from+'"',cls:'quiet'})).join('')+
      btn('ai-hook','편집',{id:row.id})+'</div></article>').join('') : '<p class="muted">이 범위에 기록한 떡밥이 없어요.</p>')+
      '</div><div class="ai-hook-issues">'+issueList(report.issues.filter(row => ['hook','secret'].includes(row.group)),true)+'</div>';
  }
  function card(request,row,work) {
    const choice = A.decision(work,request.id,row.id);
    const final = ['accepted','rejected'].includes(choice?.status);
    const attrs = 'data-card="'+e(row.id)+'"';
    const go = row.target && btn('ai-jump','원문 위치 보기',{id:row.target.sceneId,attrs:'data-offset="'+row.target.start+'"'});
    const compare = row.kind === 'replace' ? '<div class="ai-compare"><section><h4>원문</h4><pre>'+e(row.target.original)+
      '</pre></section><section><h4>제안</h4><pre>'+e(row.replacement || '이 부분 삭제')+'</pre></section></div>' : '';
    return '<article class="ai-item ai-suggestion"><div class="ai-item-head"><strong>'+e(row.title)+'</strong>'+
      (choice?.status ? '<b class="ai-badge">'+e(states[choice.status])+'</b>' : '')+'</div><p>'+e(row.body)+'</p>'+compare+
      (choice?.note ? '<p class="ai-note">'+e(choice.note)+'</p>' : '')+'<div class="actions">'+(go || '')+
      (!final ? btn('ai-choose',row.kind === 'replace' ? '이 부분만 바꾸기' : row.kind === 'idea' ? '새 장면으로 만들기' : '수락',
        {id:request.id,cls:'primary',attrs:attrs+' data-value="accepted"'})+
      btn('ai-choose','거절',{id:request.id,attrs:attrs+' data-value="rejected"'})+
      btn('ai-choose','보류',{id:request.id,attrs:attrs+' data-value="deferred" '+disabled(choice?.status==='deferred')}) : '')+
      btn('ai-note','메모',{id:request.id,attrs})+'</div></article>';
  }
  function mail(records,work,selected,message,transport) {
    const items = records.filter(row => row.request.workId===work.id).sort((a,b) => b.request.createdAt.localeCompare(a.request.createdAt));
    const shown = items.find(row => row.request.id===selected) || items[0];
    return '<header class="ai-section-head"><div><h2>요청함과 답변함</h2><p>'+e(transport)+'</p></div>'+
      btn('ai-refresh','새로 확인')+'</header>'+(message ? '<p class="ai-flag" role="status">'+e(message)+'</p>' : '')+
      '<div class="actions">'+btn('ai-import','답변 JSON 열기')+
      (shown ? btn('ai-download','요청 JSON 받기',{id:shown.request.id}) : '')+'</div>'+
      (items.length ? '<label class="ai-field">요청 선택<select data-ai-request aria-label="요청 선택">'+
      opt(items.map(row => [row.request.id,A.types[row.request.type]+' · '+labels[A.status(row,work)]+' · '+longDate(row.request.createdAt)]),
        shown.request.id)+'</select></label><div class="ai-item-head ai-mail-title"><h3>'+e(A.types[shown.request.type])+'</h3>'+
      '<b class="ai-badge" data-ai-state="'+A.status(shown,work)+'">'+e(labels[A.status(shown,work)])+'</b></div>'+
      (shown.request.note ? '<p class="ai-note">'+e(shown.request.note)+'</p>' : '')+
      (shown.answer ? '<div class="ai-list">'+shown.answer.suggestions.map(row => card(shown.request,row,work)).join('')+'</div>' :
        '<p class="muted">PC에서 Claude나 Codex에게 “소설 요청 처리해 줘”라고 부탁하세요.</p>') :
      '<p class="muted">아직 보낸 요청이 없어요.</p>');
  }
  function days(work,records) {
    const result = new Map();
    const counted = new Set();
    const row = day => {
      if (!result.has(day)) result.set(day,{day,written:work.days[day] || 0,events:[],received:0});
      return result.get(day);
    };
    for (const day of Object.keys(work.days)) row(day);
    for (const [id,event] of Object.entries(C.assistant(work).journal || {})) {
      if (event.kind === 'received') {
        row(event.day).received += event.count;
        counted.add(id);
      } else row(event.day).events.push(event);
    }
    for (const mail of records) {
      if (mail.request.workId===work.id && mail.answer && !counted.has('received:'+mail.request.id)) {
        row(M.today(new Date(mail.answer.createdAt))).received += mail.answer.suggestions.length;
      }
    }
    return [...result.values()].sort((a,b) => b.day.localeCompare(a.day));
  }
  function log(row) {
    const fixed = row.events.filter(event => event.kind==='fix');
    const accepted = row.events.filter(event => event.kind==='accepted');
    return '<div class="ai-day"><strong>'+e(row.day)+'</strong><p>쓴 양 '+fmt(row.written)+'자 · 고친 것 '+fixed.length+
      '건 · 받은 제안 '+row.received+'건 · 수락한 제안 '+accepted.length+'건</p>'+
      (row.events.length ? '<ul>'+row.events.map(event => '<li>'+e(event.title)+'</li>').join('')+'</ul>' : '')+'</div>';
  }
  const progress = (written,goal) => goal ? '<progress aria-label="분량 목표 진행률" max="'+goal+'" value="'+Math.min(goal,written)+
    '"></progress><small>'+fmt(written)+' / '+fmt(goal)+'자 · '+Math.floor(written/goal*100)+'%</small>' : '<small>'+fmt(written)+'자 · 목표 미정</small>';
  function journal(report,work,records) {
    const sheet = C.assistant(work), goal = sheet.goal || {};
    const count = scenes => scenes.reduce((n,scene) => n+M.count(scene.text),0);
    const all = days(work,records);
    return '<header class="ai-section-head"><div><h2>집필 목표</h2><p>'+(goal.deadline ? '마감 '+e(goal.deadline) : '마감 미정')+
      '</p></div>'+btn('ai-goals','목표 설정')+'</header><div class="ai-item ai-goals"><strong>작품 전체</strong>'+
      progress(count(M.ordered(work).map(row => row.scene)),goal.target)+M.chapters(work).map(({chapter}) =>
      '<strong>'+e(chapter.title)+'</strong>'+progress(count(chapter.scenes),sheet.chapterGoals?.[chapter.id]?.target)).join('')+'</div>'+
      '<h2 class="ai-spaced">작업 일지</h2>'+(all.length ? all.map(log).join('') : '<p class="muted">첫 집필 기록을 기다리고 있어요.</p>')+
      '<h2 class="ai-spaced">오늘 할 만한 일</h2>'+issueList(C.todayTasks(report),true);
  }
  function home(report,work,records) {
    const logbook = days(work,records);
    const previous = logbook.find(row => row.day !== M.today()) || logbook[0];
    return '<section class="surface ai-home"><header class="ai-section-head"><div><h2>지난번에 어디까지 했나</h2><p>'+e(work.title)+
      '</p></div>'+btn('ai-open','작업 일지',{id:'journal'})+'</header>'+
      (previous ? log(previous) : '<p class="muted">쓴 양과 고친 항목, AI 제안 기록을 날짜별로 볼 수 있어요.</p>')+
      '<h3>오늘 할 만한 일</h3>'+issueList(C.todayTasks(report),true)+'</section>';
  }
  function panel({tab,scope,enabled,report,whole,work,records,selected,message,transport,full}) {
    const unread = records.filter(row => row.request.workId===work.id && A.status(row,work)==='answered').length;
    return '<div class="ai-panel" data-ai-panel="'+tab+'"><header class="ai-hero"><div><h1>AI 집필 도우미</h1>'+
      '<p>'+e(work.title)+'</p></div><div class="actions">'+btn('ai-ask','AI에게 부탁하기',{cls:'primary'})+
      (!full ? btn('ai-open','넓게 보기',{id:tab}) : '')+'</div></header>'+
      '<nav class="ai-tabs" aria-label="도우미 메뉴">'+Object.entries(tabs).map(([id,name]) =>
        btn('ai-tab',name+(id==='mail' && unread ? ' '+unread : ''),{id,attrs:'aria-pressed="'+(id===tab)+'"'})).join('')+
      '</nav>'+(['checks','flow','hooks'].includes(tab) ? '<label class="ai-field">점검 범위<select data-ai-scope aria-label="점검 범위">'+
        Object.entries(A.scopes).map(([id,name]) => '<option value="'+id+'" '+(id===scope ? 'selected ' : '')+
          disabled(!enabled[id])+'>'+e(name)+'</option>').join('')+'</select></label>' : '')+
      {checks:()=>checks(report,work),flow:()=>flow(report),hooks:()=>hooks(report,work,scope),
        mail:()=>mail(records,work,selected,message,transport),journal:()=>journal(whole,work,records)}[tab]()+'</div>';
  }
  root.NovelAssistantUI = {panel,home,tabs,hookStates,labels};
})(globalThis);
