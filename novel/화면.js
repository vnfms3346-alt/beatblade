(function (root) {
  'use strict';
  const M = root.NovelManuscript;
  const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => Number(n || 0).toLocaleString('ko-KR');
  const btn = (action, label, {id='', cls='', title='', attrs=''} = {}) =>
    '<button type="button" data-action="' + action + '"' + (id ? ' data-id="' + e(id) + '"' : '') +
    (cls ? ' class="' + cls + '"' : '') + (title ? ' title="' + e(title) + '"' : '') + (attrs ? ' ' + attrs : '') + '>' + e(label) + '</button>';
  const opt = (options, selected) => options.map(row => {
    const [value, label] = Array.isArray(row) ? row : [row,row];
    return '<option value="' + e(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + e(label) + '</option>';
  }).join('');
  const options = (options, selected, blank = '미정') => opt([['',blank],...options],selected);
  const textField = (name, value, attrs = '') => '<input ' + attrs + ' name="' + name + '" value="' + e(value) + '">';
  const area = (name, value, attrs = '') => '<textarea ' + attrs + ' name="' + name + '">' + e(value) + '</textarea>';
  const label = (name, control, tip = '', cls = '') => '<label' + (cls ? ' class="' + cls + '"' : '') +
    (tip ? ' title="' + e(tip) + '"' : '') + '>' + e(name) + control + '</label>';
  const select = (name, body, attrs = '') => '<select name="' + name + '" ' + attrs + '>' + body + '</select>';
  const head = (work, title, desc, actions = '') => '<header class="page-head"><div><div class="eyebrow">' +
    e(work?.title || '페르난 크로니클') + '</div><h1>' + e(title) + '</h1>' + (desc ? '<p>' + e(desc) + '</p>' : '') +
    '</div>' + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</header>';
  const chapterName = work => work?.kind === 'serial' ? '회차' : '장';
  const storyLink = () => document.documentElement.hasAttribute('data-package') ? '' :
    '<p class="padded desktop-only"><a href="../스토리보드_편집기/index.html" target="_blank" rel="noopener">스토리보드 편집기에서 열기</a></p>';
  const kindName = (kind, work) => ({work:'작품',part:'권',chapter:chapterName(work),scene:'장면',memo:'아이디어 메모'}[kind]);
  const longDate = date => new Date(date).toLocaleString('ko-KR', {dateStyle:'medium',timeStyle:'short'});
  const progress = (today, goal) => '<progress aria-label="하루 목표 진행률" value="' + Math.min(today,goal) + '" max="' + Number(goal) + '"></progress>';
  const castOf = (scene, world) => (scene ? [...new Set([scene.pov,...scene.cast].filter(Boolean))].map(id => world.byKey.get('person:' + id) ||
    world.people.find(p => p.aliases.includes(id)) || {id,name:id,label:id}) : []);
  function emptyHome() {
    return '<div class="stack empty-home"><p class="muted">아직 만든 작품이 없어요.</p><div class="actions">' +
      btn('new-work','새 작품 만들기',{cls:'primary'}) + btn('open-example','예시 원고 열기') +
      btn('import-manuscript','다른 곳에서 쓰던 원고 가져오기') + btn('cloud','연동 로그인') + '</div></div>';
  }
  function home(data, work) {
    const recent = data.works.filter(x => M.ordered(x).some(({scene}) => scene.text.trim()))
      .sort((a,b) => (b.edited || '').localeCompare(a.edited || ''))[0];
    const recentScene = recent && (M.ordered(recent).find(x => x.scene.id === (recent.lastWritten || recent.last) && x.scene.text.trim()) ||
      M.ordered(recent).find(x => x.scene.text.trim()));
    const cards = data.works.map(w => {
      const rows = M.ordered(w);
      return '<article class="work-card" data-current="' + (w === work) + '" data-drop-kind="work" data-key="' + e(w.id) + '" draggable="true">' +
        '<button type="button" class="work-open" data-action="open-work" data-id="' + e(w.id) + '"><strong>' + e(w.title) +
        '</strong><small>' + e(w.kind === 'serial' ? '웹소설 연재' : '장편 소설') + (w.example ? ' · 예시 작품' : '') +
        ' · ' + rows.length + '장면 · ' + fmt(rows.reduce((sum,r) => sum + M.count(r.scene.text),0)) + '자</small></button>' +
        btn('node-menu','⋯',{id:w.id,cls:'quiet',title:'작품 이름 바꾸기 또는 휴지통',attrs:'data-kind="work" aria-label="작품 메뉴"'}) + '</article>';
    }).join('');
    const today = work?.days[M.today()] || 0;
    const goal = work?.goal || 700;
    const heroActions = cards ? '<div class="actions">' +
      (recentScene ? btn('open-work','이어서 쓰기',{id:recent.id,cls:'primary',attrs:'data-recent="true" data-scene="' + e(recentScene.scene.id) + '"'}) : '') +
      btn('new-work','새 작품 만들기',{cls:recentScene ? '' : 'primary'}) + '</div>' : '';
    const storageHint = data.prefs.storageHintDismissed ? '' : '<div class="home-storage-note">' +
      '<p>이 주소(브라우저)마다 원고가 따로 저장돼요 — 연동하거나 원고를 가져오세요</p>' +
      btn('dismiss-storage-hint','×',{cls:'quiet',title:'저장 안내 닫기',attrs:'aria-label="저장 안내 닫기"'}) + '</div>';
    return '<div class="home-hero' + (cards ? '' : ' home-hero-empty') +
      '"><div class="eyebrow">페르난 크로니클</div><h1>나의 집필실</h1>' +
      (recentScene ? '<p>최근 장면 · ' + e(recentScene.scene.title) + '</p>' : '') + heroActions + '</div>' + storageHint +
      '<div class="home-grid"><section class="surface"><div class="section-title"><h2>내 작품</h2>' +
      btn('trash','휴지통' + (data.trash.length ? ' ' + data.trash.length : ''),{cls:'quiet'}) + '</div><div class="work-list">' +
      (cards || emptyHome()) + '</div></section>' +
      '<section class="surface"><div class="section-title"><h2>오늘 쓴 글</h2>' + btn('goals','집필 달력',{cls:'quiet',attrs:work ? '' : 'disabled'}) +
      '</div><p class="muted">' + e(work?.title || '작품을 만들면 목표를 정할 수 있어요.') + '</p><div class="goal-stat"><strong>' +
      fmt(today) + '자</strong><small>목표 ' + fmt(goal) + '자</small></div>' + progress(today,goal) +
      '<p class="subtle">' + (today >= goal ? '오늘 목표를 채웠어요.' : '목표까지 ' + fmt(goal-today) + '자') + '</p></section></div>';
  }
  function tree(work, active, selected, collapsed) {
    const noun = chapterName(work);
    const row = (kind, item, depth, children = []) => {
      const closed = collapsed.has(item.id);
      const isScene = kind === 'scene';
      const toggle = isScene ? '<span class="tree-dot" aria-hidden="true"></span>' :
        btn('collapse',closed ? '▸' : '▾',{id:item.id,cls:'tree-toggle',title:closed?'펼치기':'접기',attrs:'aria-expanded="' + !closed + '" aria-label="' + e(item.title + (closed?' 펼치기':' 접기')) + '"'});
      return '<div class="tree-row ' + (kind === 'work' ? 'tree-root ' : '') +
        (isScene && active === item.id || !isScene && selected === item.id ? ' selected' : '') +
        '" style="--depth:' + depth + '" data-drop-kind="' + kind + '" data-key="' + e(item.id) + '" draggable="true"' +
        (isScene ? ' data-status="' + e(item.status) + '"' : '') + '>' + toggle +
        btn(isScene ? 'open-scene' : 'select-node',item.title,{id:item.id,cls:'tree-label',title:item.title,
          attrs:'data-kind="' + kind + '"' + (isScene && active === item.id ? ' aria-current="true"' : '')}) +
        btn('node-menu','⋯',{id:item.id,cls:'tree-menu',title:'이름, 순서, 휴지통',attrs:'data-kind="' + kind + '" aria-label="' + e(item.title) + ' 메뉴"'}) +
        (isScene && item.conflictOf ? '<span class="conflict-label">충돌</span>' : '') +
        '</div>' + (closed ? '' : children.join(''));
    };
    const structure = work.parts.map(part => {
      const children = part.chapters.map(chapter => row('chapter',chapter,2,chapter.scenes.map(scene => row('scene',scene,3))));
      return row('part',part,1,children);
    });
    return '<div class="tree-title"><h2>원고 나무</h2><div class="actions">' + btn('trash','휴지통',{cls:'quiet'}) +
      btn('phone-close','닫기',{cls:'phone-only'}) + '</div></div><div class="tree-scroll">' +
      row('work',work,0,structure) +
      '</div><div class="tree-bottom"><div class="actions">' + btn('new-node','+ 권',{id:'part'}) +
      btn('new-node','+ ' + noun,{id:'chapter'}) + btn('new-node','+ 장면',{id:'scene'}) +
      '</div>' + (work.kind === 'serial' ? btn('serial-page','연재 내보내기',{cls:'primary'}) : '') + '</div>';
  }
  function memo(scene, world) {
    if (!scene) return '<p class="muted">장면을 고르면 요약과 설정을 적을 수 있어요.</p>';
    const people = world.people.map(p => [p.id,p.label]);
    const cast = scene.cast.map(id => world.byKey.get('person:' + id)?.label || id).join(', ');
    const places = [...world.byKey.values()].filter(x => x.kind === 'country' || x.kind === 'place');
    const day = (name,value) => textField(name,value,'type="number" min="1" max="366" step="1" data-meta');
    return '<div class="form">' +
      label('요약',area('summary',scene.summary,'data-meta rows="2" placeholder="이 장면에서 일어나는 일"'),'플롯 보드 카드에 표시됩니다.') +
      '<div class="pair">' + label('상태',select('status',opt(M.statuses,scene.status),'data-meta')) +
      label('시점 인물',select('pov',options(people,scene.pov),'data-meta'),'독자가 따라가는 인물입니다.') + '</div>' +
      label('등장인물',textField('cast',cast,'data-meta list="person-list" placeholder="가희, 레이나"'),'여러 인물은 쉼표로 나눠 적으세요.') +
      '<datalist id="person-list">' + people.map(([,name]) => '<option value="' + e(name) + '"></option>').join('') + '</datalist>' +
      label('장소',textField('place',scene.place,'data-meta list="place-list" placeholder="들꽃 마을"')) +
      '<datalist id="place-list">' + places.map(p => '<option value="' + e(p.name) + '"></option>').join('') + '</datalist>' +
      '<div class="pair">' + label('년 차',select('year',options([[1,'1년 차'],[2,'2년 차'],[3,'3년 차']],scene.time.year),'data-meta')) +
      label('계절',select('season',options(M.seasons,scene.time.season),'data-meta')) +
      label('일',day('day',scene.time.day),'계절이 시작한 뒤 며칠째인지 적으세요.') +
      label('시간대',select('slot',options(M.slots,scene.time.slot),'data-meta')) + '</div>' +
      (scene.time.dayEnd ? '<p class="form-hint">원본의 마지막 날 ' + e(scene.time.dayEnd) + '일</p>' : '') +
      label('태그',textField('tags',scene.tags.join(', '),'data-meta placeholder="전환, 첫 만남"'),'쉼표로 나눠 적으세요.') +
      '<fieldset class="ai-structure"><legend>장면 구조</legend><div class="pair">' +
      Object.entries(NovelChecks.structure).map(([key,title]) => label(title,area(key,scene[key] || '','data-meta rows="2"'))).join('') +
      '</div><div class="pair">' + label('긴장도',select('tension',options([1,2,3,4,5],scene.tension || ''),'data-meta')) +
      label('관계가 바뀐 인물',textField('relationChanges',scene.relationChanges || '','data-meta maxlength="250" placeholder="가희, 레이나"')) +
      '</div><details class="ai-memo-checks"><summary>이야기를 앞으로 미는지 확인</summary>' +
      Object.entries(NovelChecks.checklist).map(([key,title]) => '<label class="check"><input type="checkbox" data-meta name="' +
        key + '" ' + (scene[key] ? 'checked' : '') + '> ' + e(title) + '</label>').join('') + '</details></fieldset>' +
      label('메모',area('notes',scene.notes,'data-meta rows="3" placeholder="퇴고할 곳이나 기억할 점"')) +
      (scene.source ? '<div class="scene-info">스토리보드 · <span class="source-id">' + e(scene.source) + '</span></div>' : '') + '</div>';
  }
  const types = {person:'인물',place:'장소',country:'나라',cast:'이 장면 인물',term:'용어'};
  function worldResults(world, scene, type, query) {
    const haystack = type === 'cast' ? castOf(scene,world).filter(x => x.key) : [...world.byKey.values()].filter(x =>
      type === 'place' ? ['place','country'].includes(x.kind) : type === 'term' ? x.kind.startsWith('term:') : x.kind === type);
    const lower = query.trim().toLocaleLowerCase();
    return haystack.filter(x => [x.name,x.label,x.summary,...x.aliases].join(' ').toLocaleLowerCase().includes(lower));
  }
  function worldList(items) {
    return items.map(x => '<button type="button" class="world-row" data-action="world-card" data-id="' + e(x.key) +
      '"><strong>' + e(x.label) + '</strong><small>' + e(types[x.kind] || '용어') + '</small></button>').join('') ||
      '<p class="muted">표시할 설정이 없어요.</p>';
  }
  function worldPanel(world, scene, type, query) {
    const results = worldResults(world,scene,type,query);
    return '<div class="mini-tabs">' + ['person','place','term','cast'].map(key =>
      btn('world-tab',types[key],{id:key,attrs:'aria-pressed="' + (key===type) + '"'})).join('') +
      '</div><input id="world-query" class="world-query" type="search" aria-label="설정 검색" placeholder="이름, 별명, 소개 검색" value="' + e(query) +
      '"><div class="world-meta"><span id="world-count">' + results.length + '개</span>' +
      btn('reload-world','설정 다시 읽기',{cls:'quiet desktop-only'}) +
      btn('world-file','설정 파일 불러오기',{cls:'phone-only quiet'}) + '</div><div class="world-list" id="world-list">' +
      worldList(results) + '</div><div class="source-actions stack desktop-only">' + btn('settings','설정 폴더 연결') +
      storyLink() + '</div>';
  }
  function settingCard(item, choices, pinned, preview) {
    const picture = preview ?? (item.images.length ? root.NovelWorld.imageURL(item.images[0]) : '');
    const details = [
      ['외모',item.appearance],['성격',item.personality],['말투',item.speech],
      ['대사',item.voices?.slice(0,7).map(value => '「' + value + '」').join('\n')],
      ['관계',item.relations?.join('\n')],['설정',item.detail?.join('\n')]
    ];
    return '<header class="card-head"><div><h2>' + e(item.label) + '</h2><small>' + e(types[item.kind] || '용어') +
      (item.roles?.length ? ' · ' + e(item.roles.join(' · ')) : '') + '</small></div>' +
      '<div class="actions">' + btn('pin-card',pinned ? '고정 풀기' : '고정',{cls:'desktop-only',attrs:'aria-pressed="' + pinned + '"'}) +
      btn('close-card','닫기') + '</div></header>' +
      (choices.length > 1 ? '<div class="actions">' + choices.map(x => btn('card-choice',x.label,{id:x.key,
        attrs:'aria-pressed="' + (x.key === item.key) + '"'})).join('') + '</div>' : '') +
      '<div class="card-intro' + (picture ? '' : ' no-image') + '">' +
      (picture ? '<img alt="' + e(item.label + ' 대표 그림') + '" src="' + e(picture) + '">' : '') +
      '<p>' + e(item.summary || '아직 소개가 등록되지 않았어요.') + '</p></div>' +
      (details.some(([,value]) => value) ? '<dl>' + details.filter(([,value]) => value).map(([key,value]) =>
        '<dt>' + key + '</dt><dd>' + e(value) + '</dd>').join('') + '</dl>' : '') +
      storyLink();
  }
  function writeFooter(work, chapter, scene) {
    const today = work.days[M.today()] || 0;
    if (!scene) return '<div></div><div class="goal-mini">' + btn('goals','집필 달력',{cls:'quiet'}) + '</div>';
    const wordCount = list => list.reduce((sum,s) => [sum[0] + M.count(s.text), sum[1] + M.count(s.text,false)],[0,0]);
    const [s,c,w] = [wordCount([scene]),wordCount(chapter.scenes),wordCount(M.ordered(work).map(r => r.scene))];
    return '<div class="counts" title="공백 포함 / 제외. 줄바꿈은 세지 않습니다."><span>장면 <strong>' + fmt(s[0]) +
      '</strong> / ' + fmt(s[1]) + '자</span><span>' + chapterName(work) + ' ' + fmt(c[0]) + ' / ' + fmt(c[1]) +
      '자</span><span>전체 ' + fmt(w[0]) + ' / ' + fmt(w[1]) + '자</span><span title="전체 원고 · 200자 원고지">원고지 ' +
      (w[0]/200).toLocaleString('ko-KR',{maximumFractionDigits:1}) + '매</span></div><div class="goal-mini">' +
      progress(today,work.goal) + btn('goals','오늘 ' + fmt(today) + ' / ' + fmt(work.goal) + '자',{cls:'quiet',title:'하루 목표와 집필 달력'}) + '</div>';
  }
  function sceneCard(scene, world, draggable = false) {
    const p = world.byKey.get('person:' + scene.pov);
    const hue = scene.pov ? [...scene.pov].reduce((n,c) => (n * 31 + c.codePointAt(0)) % 360,0) : null;
    return '<button type="button" class="scene-card" data-action="open-scene" data-id="' + e(scene.id) + '" data-status="' + e(scene.status) + '"' +
      (draggable ? ' data-drop-kind="scene" data-key="' + e(scene.id) + '" draggable="true"' : '') +
      (hue === null ? '' : ' style="--pov-color:hsl(' + hue + ' 46% 56%)"') + '><span class="status-line"><i class="state-mark" aria-hidden="true"></i>' +
      e(scene.status) + (scene.pov ? ' · ' + e(p?.label || scene.pov) : '') +
      (scene.conflictOf ? '<span class="conflict-label">충돌</span>' : '') + '</span><strong>' + e(scene.title) + '</strong>' +
      '<span class="card-summary">' + e(scene.summary || scene.text.slice(0,110) || '요약을 적어 보세요.') + '</span>' +
      (scene.source ? '<span class="source-id">' + e(scene.source) + '</span>' : '') + '</button>';
  }
  function plot(work, world) {
    const noun = chapterName(work);
    const content = M.chapters(work).map(({part,chapter}) => '<section class="plot-lane" data-drop-kind="chapter" data-key="' + e(chapter.id) +
      '"><div class="lane-label"><small>' + e(part.title) + '</small><h2>' + e(chapter.title) + '</h2>' +
      btn('lane-add','+ 장면',{id:chapter.id,cls:'quiet'}) + '</div><div class="cards">' +
      (chapter.scenes.map(s => '<div class="plot-card">' + sceneCard(s,world,true) +
        btn('node-menu','이동',{id:s.id,cls:'phone-only plot-move',attrs:'data-kind="scene" aria-label="' +
          e(s.title + ' 이동 메뉴') + '"'}) + '</div>').join('') ||
        '<p class="muted">장면을 이 줄로 끌거나 새 장면을 만드세요.</p>') + '</div></section>').join('');
    return head(work,'플롯 보드','장면 카드를 끌어 같은 ' + noun + ' 안에서 정렬하거나 다른 ' + noun + '으로 옮기세요.',
      btn('event-import','스토리보드에서 가져오기',{cls:'primary'}) + btn('new-node','+ ' + noun,{id:'chapter'})) +
      '<div class="plot-board">' + (content || '<p class="surface muted">먼저 ' + noun + '을 만들거나 스토리보드 이벤트를 가져오세요.</p>') + '</div>';
  }
  function timeline(work, world) {
    const scenes = M.ordered(work).map(x => x.scene);
    const seasons = Array.from({length:12},() => []);
    const unplaced = [];
    for (const scene of scenes) {
      const time = M.timeValue(scene.time);
      if (time) seasons[time[0]].push({scene,time}); else unplaced.push(scene);
    }
    const boxes = seasons.map((list,i) => '<section class="season-box"><h3>' + M.seasons[i % 4] + '</h3>' +
      (list.sort((a,b) => (a.time[1] ?? 999) - (b.time[1] ?? 999) || (a.time[2] ?? 999) - (b.time[2] ?? 999))
        .map(({scene}) => '<p>' + e(M.timeLabel(scene.time)) + '</p>' + sceneCard(scene,world)).join('') ||
        '<p>장면 없음</p>') + '</section>');
    return head(work,'타임라인','장면 메모에 적은 시기를 1년 차 봄부터 3년 차 겨울까지 펼쳐 봅니다.') +
      [0,1,2].map(i => '<section class="timeline-year"><h2>' + (i+1) + '년 차</h2><div class="season-grid">' +
        boxes.slice(i*4,i*4+4).join('') + '</div></section>').join('') +
      '<section class="surface"><h2>시기 미정</h2><div class="cards padded">' + (unplaced.map(s => sceneCard(s,world)).join('') ||
        '<p class="muted">모든 장면의 계절이 정해졌어요.</p>') + '</div></section>';
  }
  function oneEdit(a,b) {
    if (a === b || Math.abs(a.length-b.length)>1) return false;
    if (a.length > b.length) [a,b] = [b,a];
    let i = 0;
    while (i<a.length && a[i]===b[i]) i++;
    return a.length===b.length ? a.slice(i+1)===b.slice(i+1) : a.slice(i)===b.slice(i+1);
  }
  function review(work, world) {
    const ordered = M.ordered(work);
    const reports = {empty:[], time:[], typo:[], repeat:[], long:[]};
    const appearances = new Map(world.people.map(p => [p.id,[]]));
    const personAliases = world.people.flatMap(p => p.aliases.map(name => ({name,p})))
      .filter(v => /^[가-힣]{3,}$/.test(v.name));
    const known = new Set([...world.byKey.values()].flatMap(x => x.aliases));
    const compare = (a,b) => {
      for (let i=0;i<a.length;i++) {
        if (a[i] === null || b[i] === null) return 0;
        if (a[i] !== b[i]) return a[i]-b[i];
      }
      return 0;
    };
    const issue = (key, scene, description, from = '') => reports[key].push({scene,description,from});
    const previous = [];
    const short = s => s.trim().slice(0,68) + (s.trim().length>68?'…':'');
    for (const {scene} of ordered) {
      const ids = new Set(castOf(scene,world).map(p => p.id));
      const matches = world.matches(scene.text);
      for (const hit of matches) {
        const options = hit.keys.map(key => world.byKey.get(key)).filter(item => item.kind === 'person');
        const chosen = options.find(item => ids.has(item.id)) || options[0];
        if (chosen) ids.add(chosen.id);
      }
      for (const id of ids) appearances.get(id)?.push(scene);
      if (!scene.text.trim()) issue('empty',scene,'본문이 비어 있어요.');
      const time = M.timeValue(scene.time);
      if (time) {
        const later = previous.find(row => compare(time,row.time)<0);
        if (later) issue('time',scene,M.timeLabel(scene.time) + ' 장면이 「' + later.scene.title + '」(' + M.timeLabel(later.scene.time) + ') 뒤에 있어요.');
        previous.unshift({scene,time});
      }
      const sentences = [...scene.text.matchAll(/[^.!?。！？…\n]+(?:[.!?。！？…]+|$)?/gu)];
      for (const item of sentences) if (M.count(item[0].trim()) >= 85) {
        issue('long',scene, M.count(item[0].trim()) + '자 · ' + short(item[0]),item.index);
      }
      const seen = new Set();
      for (const token of scene.text.matchAll(/[가-힣]{3,}/gu)) {
        if (matches.some(hit => token.index >= hit.from && token.index < hit.to)) continue;
        const word = token[0];
        const shorter = word.replace(/(?:에게|께서|에서|으로|이라|이랑|은|는|이|가|을|를|에|의|도|와|과)$/u,'');
        for (const candidate of new Set([word,shorter])) {
          if (known.has(candidate) || seen.has(candidate) || candidate.length < 3) continue;
          const found = personAliases.find(({name}) => candidate[0]===name[0] && oneEdit(candidate,name));
          if (found) {
            seen.add(candidate);
            issue('typo',scene,'「' + candidate + '」 → 「' + found.name + '」인지 확인해 보세요.',token.index);
            break;
          }
        }
      }
      const repeated = new Set();
      for (let i=0;i<sentences.length;i++) {
        const terms = (sentences[i][0] + ' ' + (sentences[i+1]?.[0] || '')).match(/[가-힣A-Za-z]{2,}/gu) || [];
        const counts = new Map();
        for (const token of terms) {
          let word = token.length>3 ? token.replace(/(?:에게|에서|으로|이랑|는|은|이|가|을|를|에|의|도)$/u,'') : token;
          counts.set(word,(counts.get(word)||0)+1);
        }
        for (const [word,n] of counts) if (n>=3 && !repeated.has(word)) {
          repeated.add(word);
          issue('repeat',scene,'「' + word + '」 ' + n + '회 · 같은 문장 또는 이웃한 두 문장',sentences[i].index);
        }
      }
    }
    const labels = {empty:'빈 장면',time:'시기 순서',typo:'이름 오타 의심',repeat:'가까운 단어 반복',long:'긴 문장'};
    const panels = Object.entries(reports).map(([key,rows]) => '<section class="surface" data-review="' + key + '"><h2>' + labels[key] + ' <small>' + rows.length + '</small></h2>' +
      (rows.length ? '<ul class="issue-list">' + rows.map(({scene,description,from}) =>
        '<li><button type="button" class="issue" data-action="open-scene" data-id="' + e(scene.id) + '" data-offset="' + e(from) +
        '"><small>' + e(scene.title) + '</small><strong>' + e(description) + '</strong></button></li>').join('') +
        '</ul>' : '<p>발견된 항목이 없어요.</p>') + '</section>');
    const people = world.people.map(p => {
      const scenes = appearances.get(p.id);
      const last = scenes.at(-1);
      const gone = last ? ordered.length - 1 - ordered.findIndex(x => x.scene === last) : ordered.length;
      const major = p.roles.some(role => ['주인공','동료','연인 후보'].includes(role));
      return {p,scenes,last,warn:major && gone >= 4,gone};
    }).sort((a,b) => Number(b.warn)-Number(a.warn) || b.scenes.length-a.scenes.length);
    const appearancesHTML = '<section class="surface full-span"><h2>인물별 등장</h2><p>시점과 등장인물 메모, 본문 이름을 기준으로 셉니다. 주요 인물이 네 장면 이상 나오지 않으면 표시합니다.</p>' +
      '<div class="table-scroll padded"><table><thead><tr><th scope="col">인물</th><th scope="col">등장 장면 수</th><th scope="col">마지막 등장</th><th scope="col">확인</th></tr></thead><tbody>' +
      people.map(({p,scenes,last,warn,gone}) => '<tr><td>' + e(p.label) + '</td><td>' + scenes.length + '</td><td>' +
        (last ? btn('open-scene',last.title,{id:last.id,cls:'quiet'}) : '—') + '</td><td>' + (warn ? e(gone + '장면째 미등장') : '—') + '</td></tr>').join('') +
      '</tbody></table></div></section>';
    return head(work,'원고 점검','이름, 문장, 등장 기록과 장면 순서를 살펴봅니다.') + '<div class="review-grid">' + panels.join('') + appearancesHTML + '</div>';
  }
  function exportPage(work, modes) {
    const noun = chapterName(work);
    const chapterOpts = options(M.chapters(work).map(({chapter}) => [chapter.id,chapter.title]),modes.chapter,'전체 원고');
    const formats = '<section class="surface"><h2>원고 파일</h2><p>텍스트와 마크다운은 전체 또는 ' + noun + '별로 받을 수 있어요.</p><div class="export-options">' +
      '<div class="export-row">' + label('범위',select('chapter',chapterOpts,'data-export'),'텍스트와 마크다운에 적용됩니다.','field') +
      btn('download','텍스트',{id:'txt'}) + btn('download','마크다운',{id:'md'}) + '</div><div class="actions">' +
      btn('download','워드 (.docx)',{id:'docx',cls:'primary'}) + btn('download','전자책 (.epub)',{id:'epub'}) + '</div></div></section>';
    const serial = '<section class="surface"><h2>웹소설 연재</h2><p>문단과 「대사」를 빈 줄로 구분해 회차별 텍스트를 만들어요.</p><div class="export-options">' +
      '<div class="export-row">' + label('회차 나누기',select('episode',opt([['scene','장면마다'],['chapter',noun+'마다'],['length','글자 수 기준']],modes.episode),'data-export'),'','field') +
      '<span id="number-limit"' + (modes.episode==='length' ? '' : ' hidden') + '>' + label('회차당 최대 글자 수',
        textField('limit',modes.limit,'data-export type="number" min="100" max="50000" step="1"'),'','field') + '</span></div>' +
      '<div id="episode-preview"></div><div class="actions">' + btn('download','회차별 ZIP 받기',{id:'serial',cls:'primary'}) + '</div></div></section>';
    const print = '<section class="surface"><h2>인쇄용 HTML</h2><p>받은 파일을 Edge에서 열고 인쇄하세요.</p><div class="export-row padded">' +
      label('종이 모양',select('print',opt([['book','책풍'],['grid','원고지풍']],modes.print),'data-export'),'','field') +
      btn('download','인쇄용 HTML 받기',{id:'html'}) + '</div></section>';
    return head(work,'내보내기','「' + work.title + '」 원고를 읽거나 공유할 파일로 만들어요.') +
      '<div class="export-grid">' + (work.kind === 'serial' ? serial + formats : formats + serial) + print + '</div>';
  }
  root.NovelUI = {e,fmt,btn,opt,options,textField,area,label,select,head,chapterName,kindName,longDate,
    progress,castOf,home,tree,memo,worldResults,worldList,worldPanel,settingCard,writeFooter,plot,timeline,review,exportPage,storyLink};
})(globalThis);
