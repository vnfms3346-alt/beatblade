(function () {
  'use strict';
  const M = NovelManuscript, W = NovelWorld, F = NovelFiles, X = NovelExport, U = NovelUI, S = NovelSync;
  const {e, btn, opt, options, label, select, textField, longDate} = U;
  const $ = selector => document.querySelector(selector);
  const get = id => document.getElementById(id);
  const editor = get('manuscript'), mirror = get('mirror'), paper = get('paper');
  const card = get('setting-card'), dialog = get('dialog'), page = get('page'), workspace = get('workspace');
  const ideaPanel = get('idea-panel');
  const mobile = matchMedia('(max-width:900px)');
  const start = globalThis.NovelWorldStart || {entries:[],events:[]};
  const packageMode = document.documentElement.hasAttribute('data-package');
  const startEvent = start.events.find(row => row.id === 'basel_after_work');
  const initialWorldSource = start.entries.length ? '시작 사본' : '설정 연결 안 됨';
  const state = {data:M.makeData(), worldData:start, world:W.index(start), source:initialWorldSource,
    view:'home', workId:'', sceneId:'', selected:'', loadedScene:'', collapsed:new Set(), mobileOverlay:'',
    side:!matchMedia('(max-width:960px)').matches, tree:false, panel:'memo', tab:'person',
    query:'', focus:false, modes:{chapter:'', episode:'chapter', limit:3000, print:'book'},
    card:null, undo:new Map(), positions:new Map()};
  const prefs = () => state.data.prefs;
  const work = () => state.data.works.find(w => w.id === state.workId);
  const current = () => M.locate(state.data,'scene',state.sceneId);
  const scene = () => current()?.item;
  const timeFields = new Set(['year','season','day','slot']);
  const viewNames = new Set(['home','write','plot','timeline','review','export','more','assistant']);
  const formatFonts = {batang:'"고운바탕","함초롬바탕",Batang,serif', myeongjo:'"나눔명조",Batang,serif',
    clean:'"맑은 고딕","Malgun Gothic",sans-serif'};
  const setShown = (element, visible) => { element.hidden = !visible; };
  const join = values => [...new Set(values.map(v => v.trim()).filter(Boolean))];
  let toastTimer, footerFrame, mirrorFrame, saveTimer, flashTimer, cardTimer;
  let composing = false, suppressCompletion = false, suggestions = [], suggestionIndex = 0, completionRange;
  let voiceAt = -1, pointerMention = null, drag = null;
  let baseline = null, dirty = false, pendingJournal = null, committing = null, localError = '', journalError = '';
  let diskLink = null, settingsLink = null, disk = null, expectedDisk = null, completedDiskRevision = '';
  let diskError = '', diskWanted = null, diskRunning = null, textCache = new Map();
  let migrationRaw = null;
  let recoveries = [], emergencyRecords = [];
  let changeSequence = 0, journalSequence = 0;
  let externalDisk = null, checkingDisk = false, syncing = false;
  let syncStatus = {}, pendingSend = null;
  let cloud, cloudDialogMode, assistantOwner = '', assistantTimer, localWorld = {data:start,source:initialWorldSource};
  const hasRecovery = () => recoveries.length + emergencyRecords.length > 0;
  const hasManuscript = () => state.data.workspaceTouched || state.data.memos.length || state.data.trash.length || state.data.works.some(w => !w.example);
  const syncCount = () => hasManuscript() ? S.changedCount(state.data,syncStatus.baseline) : 0;
  const memoSyncCount = () => S.changedMemoCount(state.data,syncStatus.baseline);
  const syncSummary = (count,memos) => count || memos ? '보내지 않은 변경 있음 · ' +
    [count ? '장면 ' + count + '개' : '',memos ? '메모 ' + memos + '개' : ''].filter(Boolean).join(' · ') :
    pendingSend ? 'OneDrive 덮어쓰기 확인 대기' : 'OneDrive에서 불러오거나 보내기';
  const ideas = {open:false,id:'',editing:false,opener:null};
  let clearingPhoneHistory = false;
  const phoneLayer = () => dialog.open || !card.hidden || state.mobileOverlay;
  function phoneHistory() {
    queueMicrotask(() => {
      if (clearingPhoneHistory) return;
      if (mobile.matches && phoneLayer() && !history.state?.novelPhone) {
        history.pushState({...history.state,novelPhone:true},'');
      } else if ((!mobile.matches || !phoneLayer()) && history.state?.novelPhone) {
        clearingPhoneHistory = true;
        history.back();
      }
    });
  }
  function updatePhoneOverlay() {
    const layer = state.mobileOverlay;
    const phone = mobile.matches;
    document.body.dataset.phoneOverlay = phone ? layer : '';
    const covered = phone && Boolean(layer || !card.hidden);
    setShown(get('phone-scrim'),covered);
    workspace.inert = page.inert = get('top').inert = covered;
    get('phone-nav').inert = phone && layer==='ideas';
    for (const name of ['tree','world']) {
      $('[data-action="phone-' + name + '"]').setAttribute('aria-expanded',String(layer===name));
    }
    for (const button of get('phone-nav').querySelectorAll('button')) {
      const name = button.dataset.action.slice(6);
      const selected = layer ? name===layer : name==='write' && ['home','write'].includes(state.view) ||
        name==='plot' && ['plot','timeline'].includes(state.view) ||
        name==='more' && ['more','review','export','assistant'].includes(state.view);
      if (selected) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    phoneHistory();
  }
  function phoneOverlay(layer) {
    const closingIdeas = state.mobileOverlay==='ideas' && layer!=='ideas';
    state.mobileOverlay = layer;
    if (layer) {
      editor.blur();
      if (layer==='tree') renderTree();
      else if (layer!=='ideas') {
        state.panel = layer==='memo' ? 'memo' : 'world';
        get('phone-panel-title').textContent = layer==='memo' ? '장면 메모' : '세계 설정';
        renderSide();
      }
    }
    updatePhoneOverlay();
    if (layer==='ideas' || closingIdeas) renderIdeas();
    if (closingIdeas) (ideas.opener?.isConnected ? ideas.opener : $('[data-action="phone-more"]')).focus();
  }
  window.addEventListener('popstate',() => {
    if (clearingPhoneHistory) clearingPhoneHistory = false;
    else if (mobile.matches) {
      if (dialog.open) closeDialog();
      else if (!card.hidden) closeCard();
      else if (state.mobileOverlay) phoneOverlay('');
    }
    phoneHistory();
  });
  function phoneViewport() {
    const vv = window.visualViewport, height = document.documentElement.clientHeight;
    const focused = document.activeElement?.matches('textarea,input:not([type=checkbox]):not([type=file]):not([type=button])');
    const phone = mobile.matches;
    const reduced = phone && vv && Math.abs(vv.scale-1)<0.05;
    const top = reduced ? Math.round(vv.offsetTop) : 0;
    const visible = reduced ? Math.round(vv.height) : height;
    const keyboard = Boolean(reduced && focused && height-visible > 90);
    document.documentElement.style.setProperty('--phone-height',visible+'px');
    document.documentElement.style.setProperty('--phone-top',top+'px');
    document.documentElement.style.setProperty('--phone-bottom',Math.max(0,height-top-visible)+'px');
    document.body.classList.toggle('phone-keyboard',keyboard);
    if (phone && document.activeElement===editor) requestAnimationFrame(() => paintMirror(keyboard));
  }
  function phoneLayout() {
    if (mobile.matches) document.body.append(get('tree'),get('side'));
    else {
      workspace.prepend(get('tree'));
      workspace.append(get('side'));
    }
    if (!mobile.matches) state.mobileOverlay = '';
    updatePhoneOverlay();
    sizeIdeas();
    renderIdeas();
    phoneViewport();
  }
  mobile.addEventListener('change',phoneLayout);
  window.addEventListener('resize',() => { phoneViewport(); sizeIdeas(); });
  window.visualViewport?.addEventListener('resize',phoneViewport);
  window.visualViewport?.addEventListener('scroll',phoneViewport);
  document.addEventListener('focusin',phoneViewport);
  document.addEventListener('focusout',() => requestAnimationFrame(phoneViewport));

  function toast(message) {
    const element = dialog.open ? dialog.querySelector('.dialog-message') : get('toast');
    element.textContent = message;
    setShown(element,true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setShown(element,false),3000);
  }
  function localMessage(error) {
    if (error?.name === 'QuotaExceededError') return '브라우저 저장 공간이 꽉 찼습니다. 지금 보이는 원고를 파일로 받아 주세요.';
    if (error?.name === 'SecurityError') return '브라우저가 파일 페이지의 저장을 막았습니다. 지금 보이는 원고를 파일로 받아 주세요.';
    return error?.message || '브라우저 저장에 실패했습니다. 원고를 파일로 받아 주세요.';
  }
  function status() {
    const warning = localError || journalError || (externalDisk ? '폰에서 바뀐 원고가 있어요.' : diskError) ||
      (hasRecovery() ? '이전 창에서 저장을 마치지 못한 원고가 있습니다. 임시 원고를 확인해 주세요.' : '');
    get('warning-text').textContent = warning;
    setShown(get('warning'),Boolean(warning));
    setShown(get('recovery-shortcut'),hasRecovery());
    setShown(get('merge-shortcut'),Boolean(externalDisk));
    const button = get('save-status');
    button.dataset.state = warning ? 'error' : dirty || diskRunning ? 'wait' : 'ok';
    button.textContent = warning ? '저장 확인 필요' : dirty || diskRunning ? '저장 중…' :
      disk ? '브라우저 · 원고 폴더 저장됨' : diskLink ? '브라우저 저장됨 · 폴더 다시 연결' : '브라우저 자동 저장';
    get('world-status').textContent = state.source + ' · 인물 ' + state.world.people.length + '명';
    if (mobile.matches && !dirty) {
      const count = syncCount(), memos = memoSyncCount();
      setShown(get('phone-unsent'),Boolean(pendingSend || count || memos));
      const summary = get('more-sync-status');
      if (summary) summary.textContent = syncSummary(count,memos);
    }
  }
  function journalDraft(found) {
    pendingJournal ||= {key:F.journalKey,base:baseline === null ? null : (() => {
      try { return F.parse(baseline).revision; } catch { return null; }
    })(), patches:{}, draft:baseline === null ? JSON.stringify(state.data) : null};
    pendingJournal.updated = M.now();
    pendingJournal.sequence = ++journalSequence;
    if (found) {
      const {item,work} = found;
      pendingJournal.patches[item.id] = {text:item.text, work:work.id, title:item.title,
        days:{...work.days}, last:work.last, lastWritten:work.lastWritten, edited:work.edited,modifiedAt:item.modifiedAt};
      const key = M.today()+':edit:'+item.id;
      const edit = work.assistant?.journal?.[key];
      if (edit) pendingJournal.patches[item.id].assistantJournal = {[key]:edit};
    } else {
      pendingJournal.draft = JSON.stringify(state.data);
      pendingJournal.patches = {};
    }
    const value = structuredClone(pendingJournal);
    void F.writeJournal(value).then(() => {
      journalError = '';
    }).catch(error => {
      journalError = '입력 임시 보관에 실패했습니다. ' + localMessage(error);
      if (disk) void queueDisk(JSON.stringify(snapshot()));
      status();
    });
  }
  function mark({found = null, content = false, quick = false, temporary = true} = {}) {
    if (content) state.data.workspaceTouched = true;
    changeSequence++;
    dirty = true;
    if (temporary) journalDraft(found);
    status();
    clearTimeout(saveTimer);
    if (quick) void commit(); else saveTimer = setTimeout(() => void commit(),1000);
  }
  function snapshot() {
    const data = structuredClone(state.data);
    for (const work of data.works) for (const {scene} of M.ordered(work)) M.checkpoint(scene);
    data.savedAt = M.now();
    data.revision = M.id();
    return data;
  }
  function acceptVersions(saved) {
    const versions = new Map(saved.works.flatMap(work => M.ordered(work).map(({scene}) => [scene.id,scene.versions])));
    for (const w of state.data.works) for (const {scene} of M.ordered(w)) {
      if (versions.has(scene.id)) scene.versions = versions.get(scene.id);
    }
    state.data.savedAt = saved.savedAt;
    state.data.revision = saved.revision;
  }
  async function commit() {
    clearTimeout(saveTimer);
    if (committing) return committing.then(ok => ok && dirty ? commit() : ok);
    if (!dirty) return true;
    const task = F.exclusive('브라우저',async () => {
      if (!dirty) return true;
      const sequence = changeSequence;
      const journal = pendingJournal;
      const saved = snapshot();
      const raw = JSON.stringify(saved);
      try {
        if (migrationRaw !== null) throw Error('이전 브라우저 원고를 읽지 못했습니다. 저장과 복구에서 원본을 받은 뒤 확인해 주세요.');
        await F.putLocal(raw,baseline,journal && {updated:journal.updated,sequence:journal.sequence});
      } catch (error) {
        localError = localMessage(error);
        void F.store('emergency:' + F.tab, raw).catch(() => {});
        if (disk) void queueDisk(raw,false);
        return false;
      }
      baseline = raw;
      acceptVersions(saved);
      dirty = sequence !== changeSequence;
      pendingJournal = null;
      localError = '';
      journalError = '';
      if (dirty) journalDraft();
      if (disk) void queueDisk(raw,true);
      cloud?.touch(saved);
      return true;
    });
    committing = Promise.resolve(task).catch(error => {
      localError = localMessage(error);
      return false;
    }).finally(() => {
      committing = null;
      status();
      if (dirty && !localError) saveTimer = setTimeout(() => void commit(),1000);
    });
    return committing;
  }
  function applyJournal(saved, journal) {
    if (!journal?.patches || typeof journal.patches !== 'object') return false;
    if (journal.base !== (baseline === null ? null : saved.revision)) {
      // 저장이 끝난 뒤 임시 보관만 남았으면 같은 원고를 한 번 더 만들지 않습니다.
      const same = !journal.draft && Object.entries(journal.patches).every(([id,row]) =>
        M.locate(saved,'scene',id)?.item.text === row?.text);
      if (!same) {
        localError = '이 창의 임시 원고와 다른 창의 저장 기록이 겹칩니다. 저장과 복구에서 임시 원고를 받을 수 있어요.';
        return false;
      }
      return false;
    }
    if (journal.draft) state.data = M.read(journal.draft);
    for (const [id,row] of Object.entries(journal.patches)) {
      const found = M.locate(state.data,'scene',id);
      if (!found || typeof row?.text !== 'string') continue;
      found.item.text = row.text;
      if (row.modifiedAt) found.item.modifiedAt = row.modifiedAt;
      Object.assign(found.work,{days:row.days || found.work.days,last:row.last,
        lastWritten:row.lastWritten || found.work.lastWritten,edited:row.edited});
      if (row.assistantJournal) found.work.assistant = M.mergeAssistant(found.work.assistant,{journal:row.assistantJournal});
    }
    state.data.workspaceTouched = true;
    pendingJournal = journal;
    return true;
  }
  function queueDisk(raw, inBrowser = raw === baseline) {
    diskWanted = {raw,inBrowser};
    if (diskRunning) return diskRunning;
    const active = disk;
    if (!active || externalDisk) return Promise.resolve();
    diskRunning = (async () => {
      while (diskWanted && disk === active) {
        const next = diskWanted;
        diskWanted = null;
        const data = M.read(next.raw);
        if (data.revision === completedDiskRevision && !diskError) continue;
        try {
          textCache = await F.writeDisk(active,data,next.raw,expectedDisk,textCache,raw => { expectedDisk = raw; });
          completedDiskRevision = data.revision;
          diskError = '';
          diskLink = {handle:active, revision:data.revision, modified:(await F.diskFile(active))?.lastModified,
            browserRevision:next.inBrowser ? data.revision : null, fingerprint:await F.fingerprint(next.raw),
            manifest:S.manifest(data)};
          await F.store('manuscript',diskLink).catch(() => {});
        } catch (error) {
          diskWanted ||= next;
          diskError = '원고 폴더 저장 안내 · ' + (error.message || error.name || '폴더를 다시 연결해 주세요.');
          if (error.message?.includes('소설.json')) void checkDisk();
          break;
        }
      }
    })().finally(() => { diskRunning = null; status(); });
    status();
    return diskRunning;
  }
  const pickerAvailable = () => typeof showDirectoryPicker === 'function';
  async function chooseFolder(mode) {
    if (!pickerAvailable()) throw Error('이 브라우저는 폴더 연결을 지원하지 않습니다. Edge에서 열어 주세요.');
    return showDirectoryPicker({id: mode === 'read' ? 'fernan-world' : 'fernan-manuscript', mode});
  }
  async function permission(handle, mode) {
    return await handle.requestPermission({mode}) === 'granted';
  }
  function adoptData(data) {
    rememberPosition();
    state.data = data;
    state.loadedScene = '';
    state.undo.clear();
    if (!work()) state.workId = data.works[0]?.id || '';
    const active = work();
    if (!active || current()?.work !== active) state.sceneId = M.ordered(active || {parts:[]})[0]?.scene.id || '';
    state.selected = state.sceneId || active?.id || '';
    state.collapsed.clear();
    state.modes.chapter = '';
    render();
  }
  function reId(work) {
    const result = structuredClone(work);
    result.id = M.id();
    for (const part of result.parts) {
      part.id = M.id();
      for (const chapter of part.chapters) {
        chapter.id = M.id();
        for (const s of chapter.scenes) {
          const old = s.id;
          s.id = M.id();
          if (result.last === old) result.last = s.id;
          if (result.lastWritten === old) result.lastWritten = s.id;
        }
      }
    }
    return result;
  }
  function mergeWorkspaces(remote, local) {
    const result = structuredClone(remote);
    for (const row of local.works) {
      const sameId = result.works.find(w => w.id === row.id);
      if (!sameId) result.works.push(row);
      else if (JSON.stringify(sameId) !== JSON.stringify(row)) {
        const copy = reId(row);
        copy.title += ' (이 브라우저 원고)';
        result.works.push(copy);
      }
    }
    const known = new Set(result.trash.map(t => t.id));
    result.trash.push(...local.trash.filter(t => !known.has(t.id)));
    result.memos = S.mergeMemos(local,remote).memos;
    result.prefs = {...local.prefs};
    result.workspaceTouched = true;
    return result;
  }
  async function saveSyncStatus() {
    await F.store('sync-status',syncStatus);
  }
  async function mergeIncoming(remote, base) {
    if (syncing) throw Error('원고를 합치는 중이에요.');
    if (migrationRaw !== null) throw Error('저장과 복구에서 이전 원본을 먼저 받아 주세요.');
    syncing = true;
    try {
      if (!await commit()) throw Error('현재 원고를 저장한 뒤 다시 시도해 주세요.');
      const before = state.data.revision;
      const copy = JSON.stringify(state.data);
      await F.store('sync-backup',copy);
      if (state.data.revision !== before || dirty) throw Error('원고가 바뀌었어요. 저장을 마치고 다시 합쳐 주세요.');
      const source = hasManuscript() ? state.data : {...state.data,works:[],trash:[]};
      const {data,conflicts,memoConflicts} = S.merge(source,remote,base || remote.syncBase || state.data.syncBase);
      if (!source.works.length) data.prefs = {...data.prefs,tour:true};
      const checked = S.manifest(remote);
      adoptData(data);
      mark({content:true,quick:true});
      if (!await commit()) throw Error('합친 원고를 아직 저장하지 못했어요. 저장과 복구를 확인해 주세요.');
      syncStatus = {baseline:checked, received:M.now(), sent:syncStatus.sent};
      pendingSend = null;
      await F.store('sync-pending',null);
      await saveSyncStatus();
      status();
      closeDialog();
      toast('원고를 합쳤어요.' + (conflicts ? ' 충돌 장면 ' + conflicts + '개를 보관했어요.' : '') +
        (memoConflicts ? ' 충돌 메모 ' + memoConflicts + '개를 보관했어요.' : ''));
    } finally { syncing = false; }
  }
  async function startDisk(handle, raw, remote, merge, useRemote = false, common = null) {
    if (diskRunning) await diskRunning;
    if (await F.diskText(handle) !== raw) {
      if (disk === handle) await checkDisk();
      throw Error('소설.json이 다시 바뀌었어요. 최신 파일을 확인한 뒤 합쳐 주세요.');
    }
    // 합치기 직전에는 자동 폴더 저장을 잠시 멈춥니다.
    disk = null;
    if (remote && (merge || useRemote)) await mergeIncoming(remote,common);
    expectedDisk = raw;
    diskWanted = null;
    textCache = new Map();
    completedDiskRevision = '';
    diskError = '';
    externalDisk = null;
    disk = handle;
    diskLink = {handle, revision:remote?.revision || ''};
    await F.store('manuscript',diskLink).catch(() => {});
    closeDialog();
    const saved = await commit();
    if (saved && !diskRunning && baseline) await queueDisk(baseline);
    if (!diskError && !merge) toast('원고 폴더를 연결했어요.');
    status();
    void assistant.refresh();
  }
  function diskMergeDialog(folder = externalDisk) {
    if (!folder) return;
    showDialog('폰에서 바뀐 원고가 있어요',
      '<p>폴더의 소설.json과 이 브라우저의 원고를 장면별로 합칩니다. 양쪽에서 바꾼 장면은 두 판을 보관해요.</p>' +
      '<p class="muted">폴더 · ' + e(folder.handle.name) + ' · ' + folder.remote.works.length + '작품</p>',
      btn('close-dialog','취소') + btn('merge-disk','합치기',{cls:'primary'}),'disk-conflict');
    dialog._folder = folder;
  }
  async function checkDisk() {
    const handle = disk;
    if (!handle || checkingDisk || document.hidden) return;
    checkingDisk = true;
    try {
      if (diskRunning) await diskRunning;
      const file = await F.diskFile(handle);
      const raw = file ? await file.text() : null;
      if (disk !== handle) return;
      if (raw === expectedDisk) {
        if (externalDisk) { externalDisk = null; diskError = ''; }
        return;
      }
      if (raw === null) throw Error('원고 폴더에 소설.json이 없어요. 폴더를 다시 연결해 주세요.');
      const hash = await F.fingerprint(raw);
      if (disk !== handle || raw === expectedDisk) return;
      if (file.lastModified === externalDisk?.modified && hash === externalDisk.hash) return;
      const remote = M.read(raw);
      externalDisk = {handle,raw,remote,modified:file.lastModified,hash,
        common:remote.syncBase || diskLink?.manifest};
      if (dialog.open && dialog.dataset.mode === 'storage') storageDialog();
    } catch (error) {
      if (disk === handle) diskError = '원고 폴더 확인 안내 · ' + localMessage(error);
    } finally { checkingDisk = false; status(); }
  }
  async function connectManuscript(reuse) {
    try {
      const handle = reuse && diskLink?.handle ? diskLink.handle : await chooseFolder('readwrite');
      if (reuse && !(await permission(handle,'readwrite'))) throw Error('원고 폴더의 쓰기 권한을 허용해 주세요.');
      await F.manuscriptFolder(handle);
      if (diskRunning) await diskRunning;
      const file = await F.diskFile(handle);
      const raw = file ? await file.text() : null;
      const remote = raw === null ? null : M.read(raw);
      const different = remote && JSON.stringify(remote) !== JSON.stringify(state.data);
      const previous = diskLink?.handle && await diskLink.handle.isSameEntry(handle) ? diskLink : null;
      const knownOlder = different && previous?.revision === remote.revision && previous.browserRevision === remote.revision &&
        previous.fingerprint === await F.fingerprint(raw);
      if (different && hasManuscript() && !knownOlder) {
        diskMergeDialog({handle,raw,remote,common:remote.syncBase || previous?.manifest});
        return;
      }
      await startDisk(handle,raw,remote,false,Boolean(different && !hasManuscript()));
    } catch (error) {
      if (error.name === 'AbortError') return;
      diskError = '원고 폴더 연결 안내 · ' + (error.message || error.name);
      status();
      toast(diskError);
    }
  }
  function useWorld(data, source) {
    if (source !== '연동한 세계 설정') localWorld = {data,source};
    state.worldData = data;
    state.world = W.index(data);
    state.source = source;
    render();
    status();
  }
  async function tryDirectWorld() {
    // 파일 페이지에서는 Edge의 직접 JSON 읽기가 차단됩니다. 같은 소스에서 뽑은 스크립트 사본으로 시작합니다.
    if (location.protocol === 'file:' || packageMode || mobile.matches) return false;
    const url = W.base + '스토리보드/';
    const source = await fetch(url + 'storyboard.json');
    if (!source.ok) return false;
    const assets = await fetch(url + '자원_목록.json').catch(() => null);
    useWorld(W.normalize(F.parse(await source.text()),assets?.ok ? F.parse(await assets.text()) : null),'원본 설정');
    return true;
  }
  async function loadSettings(mode) {
    try {
      let folder;
      if (mode === 'pick') folder = await chooseFolder('read');
      else if (settingsLink?.handle) {
        folder = settingsLink.handle;
        if (!(await permission(folder,'read'))) throw Error('설정 폴더의 읽기 권한을 허용해 주세요.');
      } else {
        if (await tryDirectWorld()) { toast('설정을 다시 읽었어요.'); return; }
        settingsDialog();
        return;
      }
      const data = await F.settings(folder);
      settingsLink = {handle:folder};
      await F.store('world',settingsLink).catch(() => {});
      await F.store('world-cache',data).catch(() => {});
      closeDialog();
      useWorld(data,'연결한 세계 설정');
      toast('스토리보드 설정을 다시 읽었어요.');
    } catch (error) {
      if (error.name !== 'AbortError') toast(error.message || '설정 폴더를 읽지 못했어요.');
    }
  }
  function restoreSession() {
    try {
      const last = F.parse(sessionStorage.getItem(F.key + ':화면') || 'null');
      if (!last || !viewNames.has(last.view)) return;
      if (!state.data.works.some(w => w.id === last.workId)) return;
      Object.assign(state,{workId:last.workId,sceneId:last.sceneId,view:last.view,selected:last.sceneId || last.workId});
    } catch {}
  }
  function rememberSession() {
    const {workId,sceneId,view} = state;
    try { sessionStorage.setItem(F.key + ':화면',JSON.stringify({workId,sceneId,view})); } catch {}
  }
  function saveWarningCopy() {
    F.download('페르난 소설 원고 — ' + M.today() + '.json', JSON.stringify(snapshot(),null,2));
  }
  async function refreshRecoveries(records) {
    records ||= await F.listJournals().catch(() => []);
    recoveries = records.filter(record => {
      const {own,row} = record;
      if (own && (row === pendingJournal || JSON.stringify(row) === JSON.stringify(pendingJournal))) return false;
      if (row.draft && row.draft !== baseline) return true;
      return Object.entries(row.patches).some(([id,change]) =>
        typeof change?.text === 'string' && M.locate(state.data,'scene',id)?.item.text !== change.text);
    }).sort((a,b) => (b.row.updated || '').localeCompare(a.row.updated || ''));
  }
  async function refreshEmergencyCopies() {
    const copies = await F.emergencyCopies().catch(() => []);
    emergencyRecords = copies.flatMap(copy => {
      if (typeof copy.raw !== 'string' || copy.raw === baseline) return [];
      try {
        const data = M.read(copy.raw);
        const original = data.works.every(w => state.data.works.some(x => JSON.stringify(x) === JSON.stringify(w)));
        return original && JSON.stringify(data.trash) === JSON.stringify(state.data.trash) ? [] : [{...copy,data}];
      } catch { return []; }
    });
    status();
  }
  async function initialize() {
    try {
      await F.migrateLocal();
      baseline = await F.readLocal();
      if (baseline !== null) {
        try { state.data = M.read(baseline); }
        catch (error) { migrationRaw = baseline; localError = localMessage(error); }
      } else if (startEvent) {
        // 기존 PC 파일 판처럼 예시를 미리 준비합니다. 파일을 읽지 못하면 열기 버튼에서 안내합니다.
        try { state.data.works.push(M.makeExample(startEvent)); } catch {}
      }
      const records = await F.listJournals();
      const own = records.find(row => row.own);
      if (migrationRaw === null && own && applyJournal(state.data,own.row)) {
        mark({temporary:false});
        if (await commit()) await F.clearRecovered(own).catch(() => {});
        toast('마지막으로 입력한 임시 원고를 복구했어요.');
      }
      await refreshRecoveries(records.filter(record => record !== own || pendingJournal || localError));
    } catch (error) { localError = localMessage(error); }
    state.workId = state.data.works[0]?.id || '';
    restoreSession();
    render();
    status();
    void refreshEmergencyCopies();
    if (baseline === null && !localError) mark({quick:true,temporary:false});
    const [savedDisk,savedSettings,cached,savedSync,savedPending] = await Promise.all([
      F.store('manuscript').catch(() => null), F.store('world').catch(() => null), F.store('world-cache').catch(() => null),
      F.store('sync-status').catch(() => null), F.store('sync-pending').catch(() => null)
    ]);
    diskLink ||= savedDisk;
    settingsLink ||= savedSettings;
    syncStatus = savedSync || {};
    pendingSend = savedPending;
    if (dialog.open && dialog.dataset.mode === 'storage') storageDialog();
    if (dialog.open && dialog.dataset.mode === 'settings') settingsDialog();
    if (state.source === initialWorldSource && cached?.entries && cached?.events) useWorld(cached,'최근 읽은 설정');
    if (settingsLink?.handle && await settingsLink.handle.queryPermission({mode:'read'}).catch(()=>'prompt') === 'granted') {
      const data = await F.settings(settingsLink.handle).catch(() => null);
      if (data) useWorld(data,'연결한 세계 설정');
    } else if (!cached) await tryDirectWorld().catch(() => {});
    status();
    if (!prefs().tour && !dialog.open && !mobile.matches) tourDialog(0);
    cloud = NovelCloud.start({status:cloudStatus,peek:() => state.data,saved:cloudSaved,apply:applyCloud,
      activeScene:() => state.view === 'write' ? state.sceneId : '',
      isEditing:() => composing || document.activeElement === editor ||
        side.contains(document.activeElement) && document.activeElement.matches('input,textarea,select'),
      world:data => {
        if (!data) {
          if (state.source === '연동한 세계 설정') useWorld(localWorld.data,localWorld.source);
        } else if (mobile.matches || !settingsLink && !localWorld.data.entries.length) {
          useWorld(W.cloudSettings(data),'연동한 세계 설정');
        }
      }});
    void assistant.refresh();
  }

  function rememberPosition() {
    if (!state.loadedScene || get('sheet').hidden || state.view !== 'write') return;
    state.positions.set(state.loadedScene,{start:editor.selectionStart,end:editor.selectionEnd,top:editor.scrollTop});
  }
  function formatPaper() {
    const p = prefs();
    workspace.style.setProperty('--writing-font',formatFonts[p.font] || formatFonts.batang);
    workspace.style.setProperty('--writing-size',p.size + 'px');
    workspace.style.setProperty('--phone-writing-size',(p.size === M.defaultPrefs.size ? 17 : Math.max(17,p.size)) + 'px');
    workspace.style.setProperty('--writing-leading',p.leading);
    workspace.style.setProperty('--writing-width',p.width + 'px');
    const size = parseFloat(getComputedStyle(editor).fontSize) || p.size;
    paper.style.setProperty('--writer-pad',Math.max(12,Math.floor((editor.clientHeight - size*p.leading)/2)) + 'px');
    paper.classList.toggle('typewriter',p.typewriter);
    paper.classList.toggle('paragraph-on',p.paragraph);
    paper.classList.toggle('composing',composing);
    queueMirror();
  }
  function renderFooter() {
    if (state.view !== 'write' || !work()) return;
    const picked = current();
    get('write-foot').innerHTML = U.writeFooter(work(),picked?.chapter,picked?.item);
    updateUndoButtons();
  }
  function updateUndoButtons() {
    const record = state.undo.get(state.sceneId);
    for (const button of document.querySelectorAll('[data-action="undo"]')) button.disabled = !record?.past.length;
    for (const button of document.querySelectorAll('[data-action="redo"]')) button.disabled = !record?.future.length;
  }
  function queueFooter() {
    if (!footerFrame) footerFrame = requestAnimationFrame(() => {footerFrame=0;renderFooter();});
  }
  function renderTree() {
    if (!work()) return;
    const tree = get('tree');
    const top = tree.querySelector('.tree-scroll')?.scrollTop || 0;
    tree.innerHTML = U.tree(work(),state.sceneId,state.selected,state.collapsed);
    tree.querySelector('.tree-scroll').scrollTop = top;
  }
  function renderSide() {
    for (const tab of get('side-tabs').querySelectorAll('button')) tab.setAttribute('aria-selected',String(tab.dataset.id === state.panel));
    const content = get('side-content');
    const top = content.scrollTop;
    content.innerHTML = state.panel === 'memo' ? U.memo(scene(),state.world) :
      state.panel === 'assistant' ? assistant.panel(false) : U.worldPanel(state.world,scene(),state.tab,state.query);
    if (state.panel === 'assistant') content.scrollTop = top;
  }
  function renderWriter() {
    const location = current(), selected = location?.item;
    workspace.classList.toggle('side-off',!state.side);
    workspace.classList.toggle('tree-open',state.tree);
    const sideToggle = $('[data-action="side"]');
    sideToggle.textContent = state.side ? '오른쪽 접기' : '오른쪽 열기';
    sideToggle.setAttribute('aria-expanded',String(state.side));
    const treeToggle = $('[data-action="tree"]');
    treeToggle.setAttribute('aria-expanded',String(state.tree));
    setShown(get('sheet'),Boolean(selected));
    setShown(get('phone-tools'),Boolean(selected));
    setShown(get('write-empty'),!selected);
    for (const action of ['find','history','focus']) {
      $('[data-action="' + action + '"]').disabled = action === 'find' ? !M.ordered(work()).length : !selected;
    }
    if (selected) {
      get('crumb').textContent = [work().title, location.part.title, location.chapter.title].join('  /  ');
      get('scene-title').textContent = selected.title;
      if (selected.conflictOf) {
        const flag = document.createElement('span');
        flag.className = 'conflict-label';
        flag.textContent = '충돌';
        get('scene-title').append(' ',flag);
      }
      editor.setAttribute('aria-label',selected.title + ' 원고');
      if (state.loadedScene !== selected.id || editor.value !== selected.text && !composing) {
        editor.value = selected.text;
        const pos = state.positions.get(selected.id);
        editor.setSelectionRange(pos?.start || 0,pos?.end || 0);
        editor.scrollTop = pos?.top || 0;
        state.loadedScene = selected.id;
        voiceAt = -1;
        hideSuggestions();
        hideVoice();
      }
    } else {
      state.loadedScene = '';
      get('write-empty').innerHTML = '<h1>원고를 시작해 보세요</h1><p>' +
        (M.chapters(work()).length ? '이 ' + U.chapterName(work()) + '에 새 장면을 만들 수 있어요.' :
          '새 장면을 만들면 필요한 ' + U.chapterName(work()) + '도 함께 생겨요.') + '</p>' +
        btn('new-node','새 장면 만들기',{id:'scene',cls:'primary'}) + ' ' + btn('event-import','스토리보드에서 가져오기');
    }
    renderTree();
    renderSide();
    renderFooter();
    formatPaper();
  }
  function renderEpisodePreview() {
    const panel = get('episode-preview');
    if (!panel) return;
    setShown(get('number-limit'),state.modes.episode === 'length');
    const rows = X.episodes(work(),state.modes.episode,state.modes.limit);
    const download = page.querySelector('[data-id="serial"]');
    if (download) download.disabled = !rows.length;
    panel.innerHTML = rows.length ? '<div class="table-scroll"><table><caption>' + rows.length +
      '회차 · 제목을 뺀 본문 기준</caption><thead><tr><th scope="col">회차</th><th scope="col">공백 포함</th><th scope="col">공백 제외</th></tr></thead><tbody>' +
      rows.map((r,i) => '<tr><td>' + (i+1) + ' · ' + e(r.title) + '</td><td>' + U.fmt(M.count(r.text)) + '자</td><td>' +
        U.fmt(M.count(r.text,false)) + '자</td></tr>').join('') + '</tbody></table></div>' :
      '<p class="form-hint">먼저 장면과 본문을 만들어 주세요.</p>';
  }
  function render() {
    if (!work() && !['home','more'].includes(state.view)) state.view = 'home';
    document.documentElement.dataset.theme = prefs().theme === 'light' ? 'light' : 'dark';
    get('theme').textContent = prefs().theme === 'light' ? '어두운 테마' : '밝은 테마';
    document.body.classList.toggle('focus-mode',state.focus && state.view === 'write');
    for (const nav of get('navigation').querySelectorAll('button')) {
      if (nav.dataset.view === state.view) nav.setAttribute('aria-current','page');
      else nav.removeAttribute('aria-current');
      nav.disabled = nav.dataset.view !== 'home' && !work();
    }
    setShown(workspace,state.view === 'write');
    setShown(page,state.view !== 'write');
    if (state.view === 'write') renderWriter();
    else {
      const views = {
        home:() => U.home(state.data,work()) + assistant.home(), plot:() => U.plot(work(),state.world),
        timeline:() => U.timeline(work(),state.world), review:() => U.review(work(),state.world),
        export:() => U.exportPage(work(),state.modes), more:morePage, assistant:() => assistant.panel(true)
      };
      page.innerHTML = '<div class="page-inner">' + views[state.view]() + '</div>';
      renderEpisodePreview();
      if (state.mobileOverlay==='world' || state.mobileOverlay==='memo') renderSide();
    }
    updatePhoneOverlay();
    renderIdeas();
    rememberSession();
  }
  const ideaFields = {'idea-title':'title','idea-text':'text','idea-work':'workId'};
  const ideaMemo = () => M.locate(state.data,'memo',ideas.id)?.item;
  function sizeIdeas() {
    if (mobile.matches) return;
    const width = get('idea-width');
    width.max = Math.min(570,Math.floor(innerWidth*.042)*10);
    document.body.style.setProperty('--idea-width',width.value+'px');
  }
  function renderIdeas() {
    const opened = mobile.matches ? state.mobileOverlay==='ideas' : ideas.open;
    setShown(ideaPanel,opened);
    document.body.classList.toggle('idea-open',opened && !mobile.matches);
    $('[data-action="idea-open"]').setAttribute('aria-expanded',String(opened));
    if (!opened) return;
    const memo = ideaMemo();
    const edit = Boolean(memo) && (!mobile.matches || ideas.editing);
    setShown(get('idea-browse'),!mobile.matches || !edit);
    setShown(get('idea-edit'),edit);
    const scope = get('idea-scope');
    scope.options[1].disabled = !work();
    if (!work()) scope.value = 'all';
    const query = get('idea-query').value.trim().toLocaleLowerCase('ko');
    const works = new Map(state.data.works.map(row => [row.id,row.title]));
    const owner = id => id ? works.get(id) || '원래 작품 없음' : '공통';
    const memos = state.data.memos.filter(row => (scope.value==='all' || row.workId===state.workId) &&
      (!query || [row.title,row.text].some(value => value.toLocaleLowerCase('ko').includes(query))));
    memos.sort((a,b) => Number(Boolean(b.pinned))-Number(Boolean(a.pinned)) ||
      Date.parse(b.modifiedAt)-Date.parse(a.modifiedAt) || a.id.localeCompare(b.id));
    const list = memos.map(row => '<button type="button" data-action="idea-select" data-id="' + e(row.id) +
      '" aria-pressed="' + (row.id===ideas.id) + '"><strong>' + e(M.memoTitle(row)) + '</strong><small>' +
      e((row.pinned ? '고정 · ' : '') + owner(row.workId)) + '</small></button>').join('') ||
      '<p class="muted">' + (query ? '검색에 맞는 메모가 없어요.' : '이 목록에 메모가 없어요.') + '</p>';
    if (ideas.listHtml !== list) {
      const focused = document.activeElement?.matches('#idea-list button') ? document.activeElement.dataset.id : '';
      get('idea-list').innerHTML = list;
      ideas.listHtml = list;
      if (focused) $(`#idea-list [data-id="${focused}"]`)?.focus({preventScroll:true});
    }
    if (!edit) return;
    if (memo.workId && !works.has(memo.workId)) works.set(memo.workId,owner(memo.workId));
    const workOptions = opt([['','공통'],...works],memo.workId || '');
    if (ideas.workOptions !== workOptions) {
      get('idea-work').innerHTML = workOptions;
      ideas.workOptions = workOptions;
    }
    for (const [id,field] of Object.entries(ideaFields)) {
      const input = get(id), value = memo[field] || '';
      if (input.value !== value) input.value = value;
    }
    const pin = ideaPanel.querySelector('[data-action="idea-pin"]');
    pin.setAttribute('aria-pressed',String(Boolean(memo.pinned)));
    pin.textContent = memo.pinned ? '고정 풀기' : '고정';
    setShown(ideaPanel.querySelector('[data-action="idea-send"]'),Boolean(state.view==='write' && scene()));
  }
  function openIdeas(_,trigger) {
    if (mobile.matches ? state.mobileOverlay==='ideas' : ideas.open) return closeIdeas();
    ideas.opener = trigger || document.activeElement;
    ideas.editing = false;
    closeCard();
    if (mobile.matches) phoneOverlay('ideas');
    else { ideas.open = true; renderIdeas(); }
    if (mobile.matches) ideaPanel.querySelector('[data-action="idea-close"]').focus();
    else get('idea-query').focus();
  }
  function closeIdeas() {
    if (mobile.matches) return phoneOverlay('');
    ideas.open = false;
    renderIdeas();
    if (ideas.opener?.checkVisibility()) ideas.opener.focus({preventScroll:true});
  }
  function selectIdea(id) {
    if (!M.locate(state.data,'memo',id)) return;
    ideas.id = id;
    ideas.editing = true;
    renderIdeas();
    if (mobile.matches) ideaPanel.querySelector('[data-action="idea-list"]').focus();
  }
  function newIdea() {
    const time = M.now();
    const row = {id:M.id(),title:'',text:'',createdAt:time,modifiedAt:time};
    if (work() && get('idea-scope').value==='work') row.workId = work().id;
    get('idea-query').value = '';
    state.data.memos.push(row);
    mark();
    selectIdea(row.id);
    get('idea-title').focus();
  }
  function updateIdea(field,value) {
    const memo = ideaMemo();
    if (!memo || (memo[field] ?? (field==='pinned' ? false : '')) === value) return;
    if (!value && ['pinned','workId'].includes(field)) delete memo[field];
    else memo[field] = value;
    memo.modifiedAt = M.now();
    mark();
    renderIdeas();
  }
  function morePage() {
    const count = syncCount();
    const entries = [
      ['cloud','연동','PC와 폰에서 같은 원고 쓰기'],
      ['storage','저장과 복구',syncSummary(count,memoSyncCount())],
      ['phone-ideas','메모장','집필 중 떠오른 생각 적기'],
      ['ai-open','도우미','점검, AI 요청과 작업 일지'],
      ['more-review','점검','등장인물, 오타 의심, 장면 순서'],
      ['more-export','내보내기','텍스트, 워드, 전자책, 연재용'],
      ['more-timeline','타임라인','이야기 속 시기별 장면'],
      ['theme',prefs().theme==='light'?'어두운 테마':'밝은 테마',''],
      ['phone-install','홈 화면에 추가','오프라인에서 여는 방법'],
      ['help','도움말','집필 단축키와 사용 방법']
    ];
    return '<header class="page-head"><h1>더보기</h1></header><div class="more-menu">' +
      entries.map(([action,title,detail]) => '<button type="button" data-action="' + action + '"' +
        (!work() && ['ai-open','more-review','more-export','more-timeline'].includes(action) ? ' disabled' : '') +
        '><strong>' + e(title) + '</strong>' + (detail ? '<small' + (action==='storage' ? ' id="more-sync-status"' : '') +
          '>' + e(detail) + '</small>' : '') + '</button>').join('') + '</div>';
  }
  function go(view) {
    if (!viewNames.has(view)) return;
    rememberPosition();
    if (state.mobileOverlay) phoneOverlay('');
    closeCard();
    hideSuggestions();
    hideVoice();
    state.view = view;
    state.focus = false;
    $('[data-action="phone-focus"]').textContent = '집중';
    render();
    page.scrollTop = 0;
    if (cloud?.view.notice) cloud.wake();
  }
  function openWork(id, view = 'write', wantedScene = '') {
    const w = state.data.works.find(row => row.id === id);
    if (!w) return;
    rememberPosition();
    state.workId = w.id;
    const rows = M.ordered(w);
    state.sceneId = (rows.find(row => row.scene.id === (wantedScene || w.last)) || rows[0])?.scene.id || '';
    state.selected = state.sceneId || w.id;
    state.modes.chapter = '';
    state.modes.episode = w.kind === 'serial' ? 'chapter' : 'scene';
    state.collapsed.clear();
    go(view);
  }
  function openScene(id, offset) {
    const found = M.locate(state.data,'scene',id);
    if (!found) return;
    const changed = state.sceneId !== id;
    rememberPosition();
    state.workId = found.work.id;
    state.sceneId = id;
    state.selected = id;
    [found.work,found.part,found.chapter].forEach(item => state.collapsed.delete(item.id));
    if (found.work.last !== id) {
      found.work.last = id;
      mark({found,temporary:false});
    }
    go('write');
    if (offset !== '' && offset !== undefined) {
      editor.focus();
      editor.setSelectionRange(+offset,Math.min(editor.value.length,+offset+1));
      paintMirror(true);
    } else if (changed) queueMirror();
  }
  function setFocus(value) {
    if (!scene() || state.view !== 'write') return;
    state.focus = value;
    document.body.classList.toggle('focus-mode',value);
    $('[data-action="phone-focus"]').textContent = value ? '나가기' : '집중';
    closeCard();
    hideVoice();
    hideSuggestions();
    formatPaper();
    editor.focus({preventScroll:true});
  }
  let caretRect, previousPaint;
  function queueMirror() {
    if (!mirrorFrame) mirrorFrame = requestAnimationFrame(() => {mirrorFrame=0;paintMirror();});
  }
  function paintMirror(forceScroll = false) {
    if (state.view !== 'write' || !scene() || get('sheet').hidden) return;
    const value = editor.value;
    const at = editor.selectionEnd;
    const p = prefs();
    if (previousPaint?.text !== value || previousPaint.world !== state.world) {
      previousPaint = {text:value,world:state.world,matches:state.world.matches(value)};
    }
    const present = previousPaint.matches;
    const paragraphStart = at > 0 ? value.lastIndexOf('\n',at-1)+1 : 0;
    const next = value.indexOf('\n',at);
    const paragraphEnd = next < 0 ? value.length : next;
    const boundaries = new Set([0,value.length,at]);
    if (p.paragraph) { boundaries.add(paragraphStart); boundaries.add(paragraphEnd); }
    if (p.underline) present.forEach(hit => { boundaries.add(hit.from); boundaries.add(hit.to); });
    const points = [...boundaries].sort((a,b) => a-b);
    const root = document.createDocumentFragment();
    const probe = document.createElement('span');
    probe.className = 'probe';
    let i = 0;
    for (let n=0;n<points.length;n++) {
      const from = points[n], end = points[n+1];
      if (from === at) root.append(probe);
      if (end === undefined) continue;
      while (present[i] && present[i].to <= from) i++;
      const hit = present[i];
      const mention = p.underline && hit && from >= hit.from && end <= hit.to;
      const active = p.paragraph && from >= paragraphStart && end <= paragraphEnd;
      const text = value.slice(from,end);
      if (!mention && !active) { root.append(document.createTextNode(text)); continue; }
      const span = document.createElement('span');
      if (active) span.classList.add('current');
      if (mention) {
        span.classList.add('mention');
        span.dataset.keys = hit.keys.join('|');
        span.dataset.start = hit.from;
      }
      span.textContent = text;
      root.append(span);
    }
    if (value.endsWith('\n')) root.append(document.createTextNode('\u200b'));
    mirror.replaceChildren(root);
    mirror.style.right = (editor.offsetWidth-editor.clientWidth) + 'px';
    mirror.scrollTop = editor.scrollTop;
    mirror.scrollLeft = editor.scrollLeft;
    const keyboard = document.body.classList.contains('phone-keyboard') && document.activeElement === editor;
    if ((p.typewriter && document.activeElement === editor || forceScroll || keyboard) && (!composing || keyboard)) {
      const area = paper.getBoundingClientRect();
      const cursor = probe.getBoundingClientRect();
      if (p.typewriter) editor.scrollTop += cursor.top + cursor.height/2 - (area.top + area.height/2);
      else if (cursor.top < area.top+8) editor.scrollTop += cursor.top-area.top-8;
      else if (cursor.bottom > area.bottom-8) editor.scrollTop += cursor.bottom-area.bottom+8;
      mirror.scrollTop = editor.scrollTop;
    }
    caretRect = probe.getBoundingClientRect();
    if (!get('suggestions').hidden) placePopup(get('suggestions'));
    if (!get('voice').hidden) placePopup(get('voice'),true);
  }
  function placePopup(popup, right = false) {
    if (!caretRect) return;
    const area = paper.getBoundingClientRect();
    const nearX = caretRect.right - area.left;
    const maxX = Math.max(0,area.width-popup.offsetWidth-3);
    popup.style.left = Math.max(0,Math.min(maxX,nearX + (right ? 23 : 1))) + 'px';
    const below = caretRect.bottom-area.top+7;
    const usesAbove = below + popup.offsetHeight > area.height-4;
    popup.style.top = Math.max(0,Math.min(area.height-popup.offsetHeight,usesAbove ?
      caretRect.top-area.top-popup.offsetHeight-7 : below)) + 'px';
  }
  function closeCard() {
    clearTimeout(cardTimer);
    state.card = null;
    pointerMention = null;
    if (!card.hidden) {
      card.hidden = true;
      updatePhoneOverlay();
    }
  }
  function showCard(keys, anchor, pinned, selectedKey) {
    const known = keys.map(key => state.world.byKey.get(key)).filter(Boolean);
    if (!known.length) return;
    const cast = U.castOf(scene(),state.world).map(row => row.key);
    const item = known.find(row => row.key === selectedKey) || known.find(row => cast.includes(row.key)) ||
      known.find(row => row.kind === 'person') || known[0];
    state.card = {keys,anchor,pinned,key:item.key};
    card.dataset.key = item.key;
    card.dataset.pinned = String(pinned);
    const preview = state.source !== '연동한 세계 설정' && (mobile.matches || packageMode) ?
      globalThis.NovelWorldPreviews?.[item.key] || '' : undefined;
    card.innerHTML = U.settingCard(item,known,pinned,preview);
    card.hidden = false;
    const picture = card.querySelector('img');
    if (picture) picture.addEventListener('error',() => {
      picture.remove();
      card.querySelector('.card-intro')?.classList.add('no-image');
    },{once:true});
    if (mobile.matches) {
      editor.blur();
      updatePhoneOverlay();
      card.querySelector('[data-action="close-card"]').focus({preventScroll:true});
      return;
    }
    const width = card.offsetWidth, height = card.offsetHeight, gutter = 12;
    const right = anchor.right+gutter, left = anchor.left-width-gutter;
    const x = right+width < innerWidth-gutter ? right : left >= gutter ? left : Math.max(gutter,innerWidth-width-gutter);
    const y = Math.min(innerHeight-height-gutter,Math.max(gutter,anchor.top+4));
    card.style.left = x + 'px';
    card.style.top = Math.max(gutter,y) + 'px';
  }
  function hitAt(x,y) {
    const box = editor.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    return [...mirror.querySelectorAll('.mention')].find(span =>
      [...span.getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom));
  }
  const showMention = (hit, pinned) => showCard(hit.dataset.keys.split('|'),hit.getBoundingClientRect(),pinned);
  function hoverMention(event) {
    if (mobile.matches || state.card?.pinned || event.buttons || composing) return;
    const hit = hitAt(event.clientX,event.clientY);
    if (!hit) {
      if (pointerMention) {
        pointerMention = null;
        clearTimeout(cardTimer);
        cardTimer = setTimeout(() => { if (!state.card?.pinned && !card.matches(':hover')) closeCard(); },230);
      }
      return;
    }
    const token = hit.dataset.start + ':' + hit.dataset.keys;
    if (pointerMention === token) return;
    clearTimeout(cardTimer);
    pointerMention = token;
    const {clientX,clientY} = event;
    cardTimer = setTimeout(() => {
      const current = hitAt(clientX,clientY);
      if (current && !state.card?.pinned) showMention(current,false);
    },230);
  }
  function hideSuggestions() {
    get('suggestions').hidden = true;
    editor.removeAttribute('aria-activedescendant');
    suggestions = [];
    completionRange = null;
  }
  function updateSuggestions() {
    if (composing || suppressCompletion || editor.selectionStart !== editor.selectionEnd || document.activeElement !== editor) return hideSuggestions();
    const tail = editor.value.slice(Math.max(0,editor.selectionStart-90),editor.selectionStart);
    const phrase = tail.match(/[가-힣A-Za-z0-9_]+(?: [가-힣A-Za-z0-9_]+){0,2}$/u)?.[0] || '';
    const words = phrase ? phrase.split(' ') : [];
    while (words.length && !suggestions.length) {
      const prefix = words.join(' ');
      suggestions = state.world.complete(prefix).slice(0,7);
      if (suggestions.length) completionRange = [editor.selectionStart-prefix.length,editor.selectionStart];
      else words.shift();
    }
    if (!suggestions.length) return hideSuggestions();
    suggestionIndex = 0;
    renderSuggestions();
  }
  function renderSuggestions() {
    const list = get('suggestions');
    list.innerHTML = suggestions.map(({item,alias},i) => '<button type="button" tabindex="-1" role="option" id="suggestion-' + i +
      '" data-action="complete" data-id="' + i + '" data-key="' + e(item.key) + '" aria-selected="' + (suggestionIndex===i) +
      '"><strong>' + e(alias) + '</strong>' + (alias === item.label ? '' : ' · ' + e(item.label)) + '</button>').join('');
    list.hidden = false;
    editor.setAttribute('aria-activedescendant','suggestion-' + suggestionIndex);
    placePopup(list);
  }
  function insertSuggestion(i) {
    if (!suggestions[i] || !completionRange) return;
    const picked = suggestions[i].alias;
    const [from,to] = completionRange;
    hideSuggestions();
    setTextRange(picked,from,to,'end');
  }
  function hideVoice() {
    get('voice').hidden = true;
    voiceAt = -1;
  }
  function updateVoice() {
    const cursor = editor.selectionStart;
    if (editor.value[cursor-1] === '「') voiceAt = cursor-1;
    if (voiceAt < 0 || editor.value[voiceAt] !== '「' || cursor <= voiceAt ||
      /[\n」]/.test(editor.value.slice(voiceAt+1,cursor))) return hideVoice();
    const cast = U.castOf(scene(),state.world);
    const voice = get('voice');
    voice.innerHTML = '<div class="voice-head"><strong>대사 도우미</strong>' + btn('close-voice','닫기',{cls:'quiet'}) + '</div>' +
      (cast.length ? cast.map(p => '<div><small>' + e(p.label) + (p.speech ? ' · ' + e(p.speech) : '') + '</small>' +
        (p.voices?.slice(0,3).map(value => btn('voice-insert','「' + value + '」',{id:value,cls:'example'})).join('') ||
          '<small>등록된 대사 예시가 없어요.</small>') + '</div>').join('') :
        '<small>장면 메모에서 등장인물이나 시점 인물을 정해 주세요.</small>');
    voice.hidden = false;
    placePopup(voice,true);
  }
  let before;
  function undoRecord() {
    if (!state.undo.has(state.sceneId)) state.undo.set(state.sceneId,{past:[],future:[],last:0});
    return state.undo.get(state.sceneId);
  }
  const inputPosition = () => ({text:editor.value,start:editor.selectionStart,end:editor.selectionEnd});
  function rememberUndo(value, grouped) {
    const record = undoRecord();
    const time = Date.now();
    if (!grouped || time-record.last > 800 || !record.past.length) {
      record.past.push(value);
      if (record.past.length > 80) record.past.shift();
    }
    record.last = grouped ? time : 0;
    record.future.length = 0;
  }
  function syncText({grouped = false, undo = true, daily = true, quiet = false} = {}) {
    const found = current();
    if (!found || found.item.text === editor.value) return;
    const {item,work} = found;
    const previous = item.text;
    if (undo) rememberUndo({...before,text:previous},grouped);
    if (daily) {
      const added = Math.max(0,M.count(editor.value)-M.count(previous));
      const date = M.today();
      if (added) work.days[date] = (work.days[date] || 0) + added;
      if (previous.trim() && !editor.value.includes(previous)) {
        NovelAssistant.log(work,'edit:'+item.id,'fix','본문 수정 · '+item.title);
      }
    }
    item.text = editor.value;
    item.modifiedAt = M.now();
    work.last = item.id;
    work.lastWritten = item.id;
    work.edited = M.now();
    mark({found,content:true});
    if (!quiet) {
      hideSuggestions();
      if (!suppressCompletion && editor.value[editor.selectionStart-1] !== '「') updateSuggestions();
      updateVoice();
    }
    before = null;
    queueFooter();
    queueMirror();
    if (state.side && state.panel === 'assistant') {
      clearTimeout(assistantTimer);
      assistantTimer = setTimeout(refreshAssistant,300);
    }
  }
  function setTextRange(value, from, to, mode = 'end') {
    before = inputPosition();
    editor.focus({preventScroll:true});
    editor.setRangeText(value,from,to,mode);
    suppressCompletion = true;
    syncText();
    suppressCompletion = false;
    queueMirror();
  }
  function timeTravel(redo) {
    if (!scene()) return;
    const record = undoRecord();
    const source = redo ? record.future : record.past, target = redo ? record.past : record.future;
    if (!source.length) return;
    const value = source.pop();
    target.push(inputPosition());
    editor.value = value.text;
    editor.setSelectionRange(value.start ?? value.text.length,value.end ?? value.text.length);
    editor.focus();
    record.last = 0;
    hideSuggestions();
    hideVoice();
    syncText({undo:false,daily:false,quiet:true});
    updateUndoButtons();
  }
  function typeSymbol(symbol) {
    if (!scene()) return;
    const at = editor.selectionStart, end = editor.selectionEnd;
    if (symbol.length === 2) {
      const opening = symbol[0], closing = symbol[1];
      setTextRange(opening + editor.value.slice(at,end) + closing,at,end);
      editor.setSelectionRange(at+1,at+1+(end-at));
      if (opening === '「') {voiceAt=at;updateVoice();}
    } else setTextRange(symbol,at,end);
    queueMirror();
  }
  const cancel = () => btn('close-dialog','닫기');
  const formButton = (text, id) => '<button type="submit" form="' + id + '" class="primary">' + e(text) + '</button>';
  function showDialog(title, content, footer = cancel(), mode = '', wide = false) {
    closeCard();
    hideSuggestions();
    hideVoice();
    dialog.dataset.mode = mode;
    dialog.classList.toggle('wide',wide);
    dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + e(title) +
      '</h2>' + btn('close-dialog','×',{cls:'quiet',title:'닫기',attrs:'aria-label="닫기"'}) +
      '</header><div class="dialog-body">' + content + '</div><footer class="dialog-foot"><span class="dialog-message" role="status" hidden></span>' +
      footer + '</footer>';
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[autofocus]')?.focus();
    phoneHistory();
  }
  function closeDialog() { if (dialog.open) { dialog.close(); phoneHistory(); } }
  function newWorkDialog() {
    showDialog('새 작품 만들기','<form class="form" id="new-work-form">' +
     label('작품 제목',textField('title','','required maxlength="100" autofocus placeholder="예: 균열 너머의 여정"')) +
     label('작품 종류',select('kind',opt([['novel','장편 소설'],['serial','웹소설 연재']],'novel')),
       '웹소설은 장 대신 회차를 표시하고 연재 내보내기가 먼저 나옵니다.') +
      '</form>',cancel() + formButton('작품 만들기','new-work-form'),'new-work');
  }
  function selectedPart() {
    const w = work(), id = state.selected;
    return w.parts.find(p => p.id === id) || M.locate(state.data,'chapter',id)?.part ||
      M.locate(state.data,'scene',id)?.part || current()?.part || w.parts[0];
  }
  function selectedChapter() {
    const id = state.selected;
    return M.locate(state.data,'chapter',id)?.chapter || M.locate(state.data,'scene',id)?.chapter ||
      selectedPart()?.chapters[0] || current()?.chapter || M.chapters(work())[0]?.chapter;
  }
  function newNodeDialog(kind, chapterId) {
    const w = work();
    if (!w) return newWorkDialog();
    const noun = U.kindName(kind,w);
    const part = selectedPart();
    const chapter = chapterId ? M.locate(state.data,'chapter',chapterId)?.chapter : selectedChapter();
    const parent = kind === 'chapter' ? part?.id : kind === 'scene' ? chapter?.id : w.id;
    const next = kind === 'part' ? w.parts.length+1 : kind === 'chapter' ? (part?.chapters.length || 0)+1 : (chapter?.scenes.length || 0)+1;
    const parentOptions = kind === 'chapter' ? w.parts.map(p => [p.id,p.title]) : kind === 'scene' ?
      M.chapters(w).map(row => [row.chapter.id,row.part.title + ' / ' + row.chapter.title]) : [];
    const placeholder = kind === 'scene' ? '장면 ' + next : '제' + next + noun;
    showDialog('새 ' + noun + ' 만들기','<form id="new-node-form" class="form"><input type="hidden" name="kind" value="' + kind + '">' +
      label(noun + ' 이름',textField('title',placeholder,'required maxlength="100" autofocus onfocus="this.select()"')) +
      (parentOptions.length ? label('넣을 곳',select('parent',opt(parentOptions,parent))) : '') + '</form>',
      cancel() + formButton(noun + ' 만들기','new-node-form'),'new-node');
  }
  function ensurePart(folder) {
    const w = work();
    return w.parts.find(p => p.id === folder) || selectedPart() || w.parts[w.parts.push(M.makePart('제1권'))-1];
  }
  function ensureChapter(parent) {
    const chosen = parent ? M.locate(state.data,'chapter',parent)?.chapter : selectedChapter();
    if (chosen) return chosen;
    const p = ensurePart();
    const c = M.makeChapter('제' + (p.chapters.length+1) + U.chapterName(work()));
    p.chapters.push(c);
    return c;
  }
  function createNode(kind, title, parent) {
    const w = work();
    closeDialog();
    if (kind === 'part') {
      const item = M.makePart(title);
      w.parts.push(item);
      state.selected = item.id;
      state.collapsed.delete(w.id);
    } else if (kind === 'chapter') {
      const part = ensurePart(parent);
      const item = M.makeChapter(title);
      part.chapters.push(item);
      state.selected = item.id;
      [w,part].forEach(row => state.collapsed.delete(row.id));
    } else {
      const chapter = ensureChapter(parent);
      const item = M.makeScene(title);
      chapter.scenes.push(item);
      openScene(item.id);
      editor.focus();
    }
    mark({content:true,quick:true});
    render();
  }
  function nodeMenu(kind,id) {
    const found = M.locate(state.data,kind,id);
    if (!found) return;
    const {item,list,work} = found;
    const title = U.kindName(kind,work);
    const index = list.indexOf(item);
    const targets = kind === 'scene' ? M.chapters(work).map(({part,chapter}) => [chapter.id,part.title + ' / ' + chapter.title]) :
      kind === 'chapter' ? work.parts.map(part => [part.id,part.title]) : [];
    dialog._node = {kind,id};
    showDialog(title + ' 메뉴','<form class="form" id="rename-form">' +
      label(title + ' 이름',textField('title',item.title,'required maxlength="100" autofocus onfocus="this.select()"')) + '</form>' +
      '<div class="actions padded">' + btn('nudge','위로 옮기기',{id:'up',attrs:index ? '' : 'disabled'}) +
      btn('nudge','아래로 옮기기',{id:'down',attrs:index<list.length-1 ? '' : 'disabled'}) +
      btn('discard','휴지통으로') + '</div>' +
      (targets.length > 1 ? '<form id="move-form" class="export-row padded">' +
        label('다른 곳으로 이동',select('parent',opt(targets,found.parent)),'','field') +
        '<button type="submit">옮기기</button></form>' : ''),
      cancel() + formButton('이름 저장','rename-form'),'node');
  }
  function changeOrder(kind,id,targetKind,targetId,side) {
    if (!M.move(state.data,kind,id,targetKind,targetId,side)) return false;
    if (kind === 'scene') M.locate(state.data,kind,id).item.modifiedAt = M.now();
    state.collapsed.delete(targetId);
    mark({content:true,quick:true});
    render();
    return true;
  }
  function trashDialog() {
    const rows = state.data.trash;
    showDialog('휴지통',rows.length ? '<p>복구할 항목을 고르세요. 원래 넣었던 곳이 없으면 현재 작품에서 복구합니다.</p><div class="stack">' +
      rows.map(row => '<div class="surface actions"><span><strong>' + e(row.kind==='memo' ? M.memoTitle(row.item) : row.item.title) + '</strong><br><small>' +
        U.kindName(row.kind,work()) + ' · ' + e(longDate(row.date)) + '</small></span>' +
        btn('recover','복구',{id:row.id}) + '</div>').join('') + '</div>' : '<p class="muted">휴지통이 비어 있어요.</p>',cancel(),'trash');
  }
  function formatDialog() {
    const p = prefs();
    const number = (key,min,max,step) => textField(key,p[key],'data-pref type="number" min="' + min + '" max="' + max + '" step="' + step + '"');
    const check = (key,text,tip) => label(text,'<input type="checkbox" data-pref name="' + key + '"' + (p[key] ? ' checked' : '') + '>',tip,'check');
    showDialog('글 보기','<div class="form">' + label('본문 글꼴',select('font',opt([['batang','고운바탕'],['myeongjo','나눔명조'],['clean','맑은 고딕']],p.font),'data-pref')) +
      '<div class="pair">' + label('글자 크기 (픽셀)',number('size',14,44,1)) +
      label('줄 간격 (배)',number('leading',1.25,3.2,.05)) + '</div>' +
      label('최대 원고 폭 (픽셀)',number('width',400,1000,10)) +
      check('indent','문단을 시작할 때 자동 들여쓰기','Enter를 누르면 새 줄에 전각 공백을 넣습니다. Shift+Enter는 줄만 바꿉니다.') +
      check('typewriter','타자기 모드','글을 쓰는 줄을 가운데에 둡니다.') +
      check('paragraph','지금 문단만 밝게','커서가 있는 문단은 밝게 보이고 나머지는 흐려집니다.') +
      check('underline','설정 이름에 밑줄 표시','밑줄 위에 마우스를 올리거나 눌러 설정 카드를 볼 수 있습니다.') + '</div>',
      btn('close-dialog','완료',{cls:'primary'}),'format');
  }
  function findRows() {
    return dialog.querySelector('[name="scope"]')?.value === 'all' ? M.ordered(work()) : current() ? [{scene:scene()}] : [];
  }
  let findCursor;
  function hits(text, needle) {
    const result = [];
    if (!needle) return result;
    let at = text.indexOf(needle);
    while (at >= 0) {
      result.push(at);
      at = text.indexOf(needle,at+needle.length);
    }
    return result;
  }
  function findResults() {
    const needle = dialog.querySelector('[name="needle"]')?.value || '';
    return findRows().flatMap(({scene}) => hits(scene.text,needle).map(pos => ({scene,pos})));
  }
  function findCount() {
    const report = get('find-count');
    if (report) report.textContent = findResults().length + '곳에서 찾았어요.';
  }
  function findDialog() {
    showDialog('찾기 · 바꾸기','<div class="form">' +
      label('찾을 글',textField('needle',editor.selectionEnd>editor.selectionStart ? editor.value.slice(editor.selectionStart,editor.selectionEnd) : '','autofocus autocomplete="off"')) +
      label('바꿀 글',textField('replacement','','autocomplete="off"'),'빈 칸이면 찾은 글만 지웁니다.') +
      label('범위',select('scope',opt([['scene','지금 장면'],['all','이 작품 전체']],scene()?'scene':'all'))) +
      '<p class="form-hint" id="find-count" role="status"></p></div>',
      cancel() + btn('replace-all','모두 바꾸기') + btn('replace-one','이 항목 바꾸기') + btn('find-next','다음 찾기',{cls:'primary'}),'find');
    findCount();
  }
  function inspectFind() {
    const needle = dialog.querySelector('[name="needle"]').value;
    const results = findResults();
    if (!results.length) return findCount();
    let index = findCursor?.needle === needle ? results.findIndex(row => row.scene.id === findCursor.id && row.pos === findCursor.pos)+1 : 0;
    if (index >= results.length) index = 0;
    const hit = results[index];
    findCursor = {needle,id:hit.scene.id,pos:hit.pos};
    closeDialog();
    openScene(hit.scene.id,hit.pos);
    editor.setSelectionRange(hit.pos,hit.pos+needle.length);
    paintMirror(true);
    toast((index+1) + ' / ' + results.length + ' · Ctrl+F로 계속 찾기');
  }
  function replaceText(all) {
    const needle = dialog.querySelector('[name="needle"]').value, replacement = dialog.querySelector('[name="replacement"]').value;
    if (!needle) return findCount();
    const results = findResults();
    if (!results.length) return findCount();
    if (all) {
      for (const {scene} of findRows()) {
        if (!scene.text.includes(needle)) continue;
        const record = state.undo.get(scene.id) || {past:[],future:[],last:0};
        record.past.push({text:scene.text,start:0,end:0});
        record.future.length = 0;
        record.last = 0;
        state.undo.set(scene.id,record);
        const changed = scene.text.split(needle).join(replacement);
        if (scene.text !== changed) scene.modifiedAt = M.now();
        scene.text = changed;
      }
      work().edited = M.now();
      mark({content:true,quick:true});
      render();
      toast(results.length + '곳을 바꿨어요.');
    } else {
      const hit = results.find(row => row.scene.id===findCursor?.id && row.pos===findCursor?.pos && findCursor.needle===needle) || results[0];
      closeDialog();
      openScene(hit.scene.id,hit.pos);
      setTextRange(replacement,hit.pos,hit.pos+needle.length);
      toast('1곳을 바꿨어요.');
    }
    findCursor = null;
    findCount();
  }
  function showHistory(versionId) {
    const item = scene();
    if (!item) return;
    const versions = item.versions;
    const currentVersion = versions.find(v => v.id === versionId) || versions[0];
    const story = value => e(value || '빈 장면');
    showDialog('판 기록',versions.length ? '<div class="form">' +
      label('비교할 판',select('version',opt(versions.map((v,i) => [v.id,longDate(v.date) + ' · ' + U.fmt(M.count(v.text)) + '자' +
        (i===0 ? ' · 최신 저장' : '') + (v.reason ? ' · '+v.reason : '')]),currentVersion.id),'id="version"')) + '</div><div class="history-grid"><section><strong>지금 원고</strong><pre>' +
      story(item.text) + '</pre></section><section><strong>고른 판</strong><pre>' + story(currentVersion.text) +
      '</pre></section></div><p class="form-hint padded">고른 판을 복원하면 지금 원고도 판 기록에 남겨요.</p>' :
      '<p class="muted">본문을 쓰고 자동 저장되면 여기에 첫 판이 생겨요.</p>',
      cancel() + (currentVersion && currentVersion.text!==item.text ? btn('restore-version','고른 판 복원',{id:currentVersion.id,cls:'primary'}) : ''),'history',true);
  }
  function calendarDialog(offset = 0) {
    const w = work();
    if (!w) return;
    const now = new Date(), date = new Date(now.getFullYear(),now.getMonth()+offset,1);
    const end = new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
    const calendar = ['일','월','화','수','목','금','토'].map(day => '<div class="subtle">' + day + '</div>');
    for (let n=0;n<date.getDay();n++) calendar.push('<div></div>');
    for (let i=1;i<=end;i++) {
      const day = M.today(new Date(date.getFullYear(),date.getMonth(),i));
      const count = w.days[day] || 0;
      calendar.push('<div class="calendar-cell" data-written="' + Boolean(count) + '" title="' + e(day+' · '+count+'자') +
        '"><span>' + i + '</span><b>' + (count ? U.fmt(count) + '자' : '') + '</b></div>');
    }
    showDialog('하루 목표와 집필 달력','<form class="form" id="goal-form">' +
      label('하루 목표 (글자 수)',textField('goal',w.goal,'type="number" min="1" max="999999" step="1" required')) + '</form>' +
      '<p class="form-hint padded">직접 입력해 늘어난 글자 수를 날짜별로 기록해요. 이벤트 가져오기와 판 복원은 집계에서 뺍니다.</p>' +
      '<div class="section-title padded"><h3>' + date.getFullYear() + '년 ' + (date.getMonth()+1) + '월</h3><div class="actions">' +
      btn('calendar-month','이전 달',{id:String(offset-1)}) + btn('calendar-month','다음 달',{id:String(offset+1)}) +
      '</div></div><div class="calendar">' + calendar.join('') + '</div>',cancel() + formButton('목표 저장','goal-form'),'goals');
  }
  function eventList(query = '') {
    const box = get('event-list');
    if (!box) return;
    const chosen = dialog._events;
    const found = state.worldData.events.filter(row => [row.id,row.title,row.summary,row.place].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
    box.innerHTML = found.map(row => '<label><input type="checkbox" name="event" value="' + e(row.id) + '"' +
      (chosen.has(row.id) ? ' checked' : '') + '><span><strong>' + e(row.title) + '</strong><small>' + e(row.id) +
      (row.place ? ' · ' + e(row.place) : '') + '</small></span></label>').join('') || '<p>검색 결과가 없어요.</p>';
    get('event-count').textContent = chosen.size + '개 선택';
    dialog.querySelector('button[form="event-form"]').disabled = !chosen.size;
  }
  function eventDialog() {
    const chapters = M.chapters(work());
    dialog._events = new Set();
    showDialog('스토리보드 이벤트 가져오기','<form class="form" id="event-form"><p>제목, 요약, 인물, 장소, 시기와 이야기 줄을 장면 초안으로 가져와요.</p>' +
      label('넣을 곳',select('parent',chapters.length ? opt(chapters.map(row => [row.chapter.id,row.part.title + ' / ' + row.chapter.title]),selectedChapter()?.id) :
        opt([['','새 ' + U.chapterName(work()) + ' 만들기']],''))) +
      label('이벤트 찾기',textField('event-query','','type="search" autofocus placeholder="예: 퇴근길"')) +
      '<p id="event-count" class="form-hint" role="status"></p><div id="event-list" class="events"></div></form>',
      cancel() + formButton('장면으로 가져오기','event-form'),'events');
    eventList();
  }
  async function cloudSaved() {
    if (composing || localError || migrationRaw !== null || !await commit()) return null;
    return structuredClone(state.data);
  }
  async function applyCloud(incoming, expected, key, account) {
    return F.exclusive('브라우저',async () => {
      if (dirty || composing || state.data.revision !== expected.revision) return null;
      const content = data => ({works:data.works,memos:data.memos,trash:data.trash});
      const changed = !NovelCloudData.same(content(incoming),content(expected));
      const manuscript = data => ({works:data.works,trash:data.trash.filter(row => row.kind!=='memo')});
      const next = changed ? {...state.data,...content(incoming),savedAt:M.now(),revision:M.id(),
        workspaceTouched:state.data.workspaceTouched || !NovelCloudData.same(manuscript(incoming),manuscript(expected))} : state.data;
      const raw = changed ? JSON.stringify(next) : baseline;
      if (raw === null) return null;
      const sequence = changeSequence;
      try { await F.putLocal(raw,baseline,null,[[key,account]]); }
      catch (error) {
        if (await F.readLocal() !== baseline) return null;
        throw error;
      }
      baseline = raw;
      if (changed) {
        const previous = scene();
        const conflicts = next.works.flatMap(M.ordered).filter(({scene}) =>
          scene.conflictOf && !M.locate(expected,'scene',scene.id)?.item.conflictOf).length;
        if (changeSequence !== sequence) {
          state.data = {...state.data,...content(S.merge(state.data,next,S.manifest(expected),{keepLocal:state.sceneId}).data)};
          journalDraft();
        } else state.data = next;
        if (!work() || current()?.work !== work()) {
          adoptData(state.data);
        } else if (state.view === 'write' && NovelCloudData.same(previous,scene())) {
          const location = current();
          get('crumb').textContent = [work().title,location.part.title,location.chapter.title].join('  /  ');
          renderTree();
          renderFooter();
          refreshAssistant();
          renderIdeas();
        } else {
          rememberPosition();
          render();
        }
        if (disk) void queueDisk(raw,true);
        if (conflicts) toast('충돌한 장면 ' + conflicts + '개의 두 판을 보관했어요.');
        status();
      }
      return next;
    });
  }
  function cloudMode(view) {
    return !view.session ? 'login' : !view.account?.ready ? 'first' : 'account';
  }
  function cloudStatus(view) {
    const chip = get('cloud-status');
    const label = cloud.label();
    if (chip.textContent !== label) chip.textContent = label;
    chip.dataset.state = view.last && !view.offline && !view.error && !view.pending && !view.notice ? 'ok' : 'wait';
    const visible = view.notice?.id === state.sceneId && state.view === 'write';
    setShown(get('cloud-notice'),visible);
    const uid = view.session?.uid || '';
    if (uid !== assistantOwner) {
      assistantOwner = uid;
      refreshAssistant();
      void assistant.refresh();
    }
    if (!dialog.open || dialog.dataset.mode !== 'cloud') return;
    if (cloudDialogMode !== cloudMode(view)) cloudDialog();
    const status = dialog.querySelector('#cloud-detail');
    if (status) status.textContent = view.error || label;
    for (const button of dialog.querySelectorAll('[data-cloud-auth]')) button.disabled = view.busy;
  }
  function cloudDialog() {
    if (!cloud) { toast('원고를 여는 중이에요.'); return; }
    const view = cloud.view;
    cloudDialogMode = cloudMode(view);
    const statusLine = '<p id="cloud-detail" class="muted" role="status">' + e(view.error || cloud.label()) + '</p>';
    if (!view.session) {
      showDialog('연동','<div class="stack"><p>이메일로 가입하고 PC와 폰에서 같은 계정으로 로그인하세요. 리듬 브레이커즈의 닉네임 계정과 별개예요. 비밀번호 재설정을 위해 실제 이메일을 권장해요.</p>' +
        '<form class="form" id="cloud-auth">' +
        label('이메일','<input name="email" type="email" autocomplete="username" required maxlength="254">') +
        label('비밀번호','<input name="password" type="password" autocomplete="current-password" required>') +
        '</form>' + statusLine + '</div>',
        btn('cloud-reset','비밀번호 재설정',{attrs:'data-cloud-auth'}) +
        '<button data-cloud-auth type="submit" form="cloud-auth" name="action" value="signUp">가입</button>' +
        '<button data-cloud-auth type="submit" form="cloud-auth" name="action" value="signInWithPassword" class="primary">로그인</button>','cloud');
      return;
    }
    const email = '<p class="cloud-account"><strong>' + e(view.session.email) + '</strong></p>';
    if (cloudDialogMode === 'first') {
      const choices = [
        ['merge','두 곳 원고 합치기','양쪽에 있는 작품을 모으고, 다르게 고친 장면은 두 판을 보관해요.'],
        ['upload','이 기기 원고 올리기','같은 작품은 이 기기 원고를 쓰고, 클라우드에만 있는 작품도 남겨요.'],
        ['receive','클라우드 원고 받기','이 기기에 클라우드 원고를 열어요. 지금 원고는 저장과 복구에서 받을 수 있어요.']
      ];
      showDialog('처음 연동 · 원고 선택',email + '<p>처음에는 어느 원고를 쓸지 골라 주세요.</p>' +
        '<div class="stack">' + choices.map(([id,title,detail]) => '<section class="surface"><p>' + e(detail) + '</p>' +
          btn('cloud-choice',title,{id,cls:id === 'merge' ? 'primary' : '',attrs:view.account?.choice ? 'disabled' : ''}) +
          '</section>').join('') + statusLine + '</div>',btn('cloud-logout','로그아웃') + cancel(),'cloud');
      return;
    }
    const works = state.data.works.filter(work => !work.example || state.data.workspaceTouched).map(work => {
      const off = view.account.excluded.includes(work.id);
      return '<div class="surface actions cloud-work"><strong>' + e(work.title) + '</strong>' +
        btn('cloud-toggle',off ? '연동 켜기' : '연동 끄기',{id:work.id,attrs:'aria-pressed="'+!off+'"'}) + '</div>';
    }).join('');
    showDialog('연동',email + statusLine + '<div class="stack">' +
      '<form id="cloud-device" class="form">' + label('이 기기 이름',textField('device',view.account.name,'required maxlength="60"')) +
      '<div>' + formButton('기기 이름 저장','cloud-device') + '</div></form>' +
      (works ? '<section class="stack"><h3>이 기기의 작품별 연동</h3>' + works + '</section>' : '') +
      (!mobile.matches ? '<section class="surface"><h3>세계 설정</h3><p>이 기기에서 읽은 설정의 글을 올려요.</p>' +
        '<label class="actions"><input type="checkbox" id="cloud-thumbnails">인물 대표 초상 썸네일 포함</label>' +
        btn('cloud-world','설정 올리기') + '</section>' : '') + '</div>',
      btn('cloud-logout','로그아웃') + btn('cloud-retry','지금 확인') + cancel(),'cloud');
  }
  function refreshCloudDialog() {
    if (dialog.open && dialog.dataset.mode === 'cloud') cloudDialog();
  }
  function cloudCompare() {
    const notice = cloud?.view.notice;
    if (!notice) return cloudDialog();
    const memo = scene => [['요약',scene.summary],['시점',scene.pov],['등장인물',scene.cast.join(', ')],
      ['장소',scene.place],['시기',Object.values(scene.time).filter(Boolean).join(' ')],
      ['상태',scene.status],['태그',scene.tags.join(', ')],['메모',scene.notes]].filter(([,value]) => value)
      .map(([label,value]) => '<p><strong>' + label + '</strong> ' + e(value) + '</p>').join('');
    const panel = (heading,scene) => '<section class="surface"><h3>' + heading + '</h3>' +
      (scene ? '<p>' + e(scene.title) + '</p><pre>' + e(scene.text || '(빈 원고)') + '</pre>' +
        '<div class="cloud-memo">' + memo(scene) + '</div>' :
        '<p>다른 기기에서 휴지통으로 옮겼어요.</p>') + '</section>';
    showDialog('다른 기기에서 바뀐 판이 있어요', '<p>양쪽에서 고친 장면이면 두 판을 보관해요.</p><div class="cloud-compare">' +
      panel('이 기기의 판',notice.mine) + panel('다른 기기의 판',notice.other) + '</div>',
      cancel() + btn('cloud-accept','가져오기',{cls:'primary'}),'cloud-compare',true);
  }
  async function uploadCloudWorld() {
    const original = localWorld.data;
    if (!original.entries.length && !original.events.length) throw Error('설정 화면에서 storyboard.json을 먼저 불러와 주세요.');
    const data = W.cloudSettings(original);
    const include = get('cloud-thumbnails')?.checked;
    let thumbnails = 0;
    if (include) {
      const source = new Map(original.entries.map(row => [row.key,row]));
      // 원본 파일에서 대표 초상만 작게 줄여 사용합니다.
      for (const item of data.entries.filter(row => row.kind === 'person')) {
        const path = source.get(item.key).images[0];
        const preview = globalThis.NovelWorldPreviews?.[item.key];
        if (!path && !preview) continue;
        const image = await W.thumbnail(path,preview).catch(() => null);
        if (image) { item.images = [image]; thumbnails++; }
      }
    }
    const payload = JSON.stringify(data);
    if (new TextEncoder().encode(payload).length > 1800000) throw Error('설정이 너무 커요. 썸네일 선택을 끄고 다시 올려 주세요.');
    await cloud.world(payload);
    toast(include ? '세계 설정과 읽어 온 썸네일 ' + thumbnails + '개를 대기열에 넣었어요.' : '세계 설정을 연동 대기열에 넣었어요.');
  }
  async function resetCloudPassword() {
    const email = $('#cloud-auth [name=email]');
    if (!email.reportValidity()) return;
    await cloud.auth('sendOobCode',email.value.trim());
    toast('가입한 이메일이라면 비밀번호 재설정 메일을 받을 수 있어요.');
  }
  function storageDialog() {
    void refreshRecoveries().then(status);
    status();
    const hasConflicts = Boolean(localError || migrationRaw !== null);
    const count = syncCount(), memos = memoSyncCount();
    const date = syncStatus.received || syncStatus.sent;
    const sync = '<section class="surface sync-box"><h3>OneDrive 백업</h3><p>마지막으로 맞춘 시각 · ' +
      (date ? e(longDate(date)) : '기록 없음') + '</p><p>그 뒤 바뀐 장면 <strong>' + count + '개</strong>' +
      (memos ? ' · 메모 <strong>' + memos + '개</strong>' : '') +
      (count || memos || pendingSend ? ' <span class="conflict-label">보내지 않은 변경 있음</span>' : '') +
      '</p><div class="actions">' + btn('sync-open','OneDrive에서 불러오기',{cls:'primary'}) +
      btn('sync-send','OneDrive로 보내기') + (externalDisk ? btn('disk-merge-notice','폰에서 바뀐 원고 합치기') : '') +
      '</div>' + (pendingSend ? '<p>OneDrive의 원고 폴더에 소설.json을 덮어쓴 뒤 완료를 눌러 주세요.</p>' +
        btn('sync-sent','OneDrive에 덮어썼어요') : '') + '</section>';
    const folder = !mobile.matches && pickerAvailable() ? '<section class="surface"><h3>원고 폴더</h3><p>' +
      (disk ? e(disk.name) + '에 연결되어 있어요.' : diskLink ? e(diskLink.handle.name) + '를 기억하고 있어요. 계속 연결을 누르세요.' :
        '원고 전용 폴더를 한 번 골라 주세요. 소설.json과 텍스트 사본, 최근 백업 50개를 함께 보관해요.') +
      '</p><div class="actions">' + (diskLink && !disk ? btn('disk-continue','계속 연결',{cls:'primary'}) : '') +
      btn('disk-pick',disk || diskLink ? '원고 폴더 다시 고르기' : '원고 폴더 연결',{cls:diskLink ? '' : 'primary'}) +
      (disk ? btn('disk-detach','이 창에서 연결 끊기') : '') + '</div></section>' : '';
    showDialog('저장과 복구','<div class="stack">' + sync + folder +
      '<section class="surface"><h3>원고 JSON</h3><p>다른 PC나 브라우저에서 이어 쓰거나 백업을 복구할 때 쓸 수 있어요.</p><div class="actions">' +
      btn('emergency','지금 원고 받기') + btn('restore-file','원고 JSON 열기') +
      btn('sync-backup','합치기 전 자동 백업 받기') + btn('cloud-backup','첫 연동 전 자동 백업 받기') +
      (hasRecovery() ? btn('recovery-list','임시 원고 보기') : '') +
      (hasConflicts ? btn('recover-temp','이 창의 보조 원고 받기') : '') +
      (migrationRaw !== null ? btn('raw-backup','이전 원본 받기') : '') + '</div></section></div>',cancel(),'storage');
  }
  function importManuscriptDialog() {
    const folder = !mobile.matches && pickerAvailable() ?
      '<p>원고 폴더가 있다면 그 폴더를 연결해서 불러올 수 있어요.</p>' +
      '<div class="actions">' + btn('disk-pick','원고 폴더 연결') + '</div>' : '';
    showDialog('다른 곳에서 쓰던 원고 가져오기','<div class="stack">' +
      '<p>PC 파일 판이나 다른 브라우저에서 쓰던 원고는 그쪽의 <strong>저장과 복구 → 지금 원고 받기</strong>로 JSON 파일을 받으세요. 이곳에서 <strong>원고 JSON 열기</strong>를 눌러 받은 파일을 고르세요.</p>' +
      '<div class="actions">' + btn('restore-file','원고 JSON 열기',{cls:'primary'}) + '</div>' + folder +
      '<p>연동에 저장한 원고는 같은 계정으로 로그인해서 가져올 수 있어요.</p>' +
      '<div class="actions">' + btn('cloud','연동 로그인') + '</div></div>',cancel(),'import-manuscript');
  }
  function settingsDialog() {
    const file = btn('world-file','설정 파일 불러오기',{cls:'primary'});
    const folder = !mobile.matches && pickerAvailable() ? btn('world-pick','설정 폴더 연결') +
      (settingsLink ? btn('reload-world','연결한 설정 다시 읽기') : '') : '';
    showDialog('세계 설정 연결','<p>현재 · ' + e(state.source) + ' · 인물 ' + state.world.people.length +
      '명</p><p>스토리보드의 storyboard.json 파일을 고르면 최신 설정을 읽을 수 있어요.</p><div class="actions">' +
      file + folder + '</div><section class="ai-direct"><h3>AI 직접 연결</h3><p class="muted">준비 중 · 현재는 요청함을 사용해요.</p></section>' + U.storyLink(),
      cancel(),'settings');
  }
  async function sendManuscript() {
    const data = snapshot();
    const raw = JSON.stringify(data,null,2);
    const file = new File([raw],F.mainFile,{type:'application/json'});
    const candidate = S.manifest(data);
    const previous = pendingSend;
    let shared = false;
    if (navigator.canShare?.({files:[file]})) {
      try {
        const sharing = navigator.share({files:[file]});
        void F.store('sync-pending',candidate).catch(() => {});
        await sharing;
        shared = true;
      } catch (error) {
        if (error.name === 'AbortError') {
          await F.store('sync-pending',previous || null);
          return;
        }
      }
    }
    if (!shared) F.download(F.mainFile,file);
    pendingSend = candidate;
    await F.store('sync-pending',candidate);
    status();
    if (dialog.open && dialog.dataset.mode==='storage') storageDialog();
  }
  async function sentManuscript() {
    if (!pendingSend) return;
    syncStatus = {baseline:pendingSend, sent:M.now()};
    pendingSend = null;
    await saveSyncStatus();
    await F.store('sync-pending',null);
    status();
    if (dialog.open && dialog.dataset.mode==='storage') storageDialog();
  }
  let installPrompt;
  window.addEventListener('beforeinstallprompt',event => { event.preventDefault(); installPrompt = event; });
  function installGuide() {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null;
      return prompt.prompt();
    }
    showDialog('홈 화면에 추가',
      '<div class="stack"><p><strong>안드로이드</strong> · Chrome 또는 Edge 메뉴에서 「홈 화면에 추가」나 「앱 설치」를 고르세요.</p>' +
      '<p><strong>아이폰</strong> · Safari 공유 메뉴에서 「홈 화면에 추가」를 고르세요.</p>' +
      '<p>처음에는 인터넷에 연결한 채로 열어 주세요. 준비가 끝나면 연결 없이도 홈 화면에서 쓰고 저장할 수 있어요.</p></div>');
  }
  function helpDialog() {
    const descriptions = [
      ['Ctrl+S','지금 저장'],['Ctrl+F','지금 장면이나 이 작품 전체에서 찾기'],
      ['Ctrl+Z / Ctrl+Y','본문 되돌리기 / 다시 하기'],['Ctrl+Shift+F 또는 F11','집중 모드'],['Esc','집중 모드, 카드, 도움말 닫기'],
      ['Alt+Shift+M','아이디어 메모장 열기 / 닫기'],
      ['Alt+1 / Alt+2','「」 / 『』 넣기'],['Alt+3 / Alt+4','… / — 넣기'],
      ['Alt+Enter','커서에 닿은 이름의 설정 카드 열기'],
      ['위·아래 화살표, Tab','자동 완성 후보 고르기와 넣기'],['Shift+Enter','자동 들여쓰기 없이 줄바꿈'],
      ['?','본문 밖에서 단축키 안내 열기']
    ];
    showDialog('단축키와 도움말','<div class="key-table">' + descriptions.map(([key,desc]) => '<kbd>' + e(key) + '</kbd><span>' +
      e(desc) + '</span>').join('') + '</div><p class="form-hint padded">원고 나무에는 끌어서 놓기와 ⋯ 메뉴가 있어요. 각 칸에 마우스를 올리면 도움말을 볼 수 있어요.</p>',
      cancel(),'help');
  }
  const tourSteps = [
    ['1 / 3 · 내 작품','홈에서 예시 작품을 열거나 새 작품을 만들어요. 왼쪽 원고 나무에서 권, 장, 장면을 차례로 만들 수 있어요.'],
    ['2 / 3 · 쓰면서 설정 보기','가운데에 원고를 써요. 세계 설정이 연결되어 있으면 밑줄 친 이름에 마우스를 올려 설정 카드를 볼 수 있어요.'],
    ['3 / 3 · 저장하고 이어 쓰기','브라우저가 자동 저장해요. 아래 저장과 복구에서 원고 전용 폴더도 연결하면 원고 JSON과 텍스트 사본, 백업이 함께 쌓여요.']
  ];
  function tourDialog(index) {
    const [step,text] = tourSteps[index];
    showDialog('30초 둘러보기','<div class="eyebrow">' + step + '</div><p class="padded">' + text + '</p>',
      btn('tour-finish',index===2 ? '나중에 이어 쓰기' : '건너뛰기') +
      (index===2 ? btn('tour-example','예시 원고 열기',{cls:'primary'}) : btn('tour-step','다음',{id:String(index+1),cls:'primary'})),'tour');
  }
  function finishTour() {
    if (!prefs().tour) {
      prefs().tour = true;
      mark({quick:true});
    }
    closeDialog();
  }
  async function openExample() {
    const existing = state.data.works.find(w => w.example);
    const demo = existing || M.makeExample(startEvent);
    const rows = M.ordered(demo).filter(({scene}) => scene.text.trim());
    const target = rows.find(({scene}) => scene.id === demo.last) || rows[0];
    if (!target) throw Error('예시 작품에 읽을 원고가 없어요. 홈의 휴지통에서 지운 장면을 찾아볼 수 있어요.');
    if (!existing) state.data.works.push(demo);
    const changed = !existing || !prefs().tour;
    if (changed) prefs().tour = true;
    closeDialog();
    openWork(demo.id,'write',target.scene.id);
    if (changed) {
      mark();
      if (!await commit()) toast('예시 원고를 브라우저에 저장하지 못했어요. ' + localError);
    }
  }
  function download(kind) {
    const w = work(), name = F.safe(w.title);
    if (kind === 'docx') F.download(name + '.docx',X.docx(w));
    else if (kind === 'epub') F.download(name + '.epub',X.epub(w));
    else if (kind === 'serial') {
      const rows = X.episodes(w,state.modes.episode,state.modes.limit);
      if (!rows.length) return;
      F.download(name + ' — 연재.zip',X.serialZip(rows));
    } else if (kind === 'html') F.download(name + ' — 인쇄용.html',X.printable(w,state.modes.print),'text/html;charset=utf-8');
    else {
      const chapter = state.modes.chapter && M.locate(state.data,'chapter',state.modes.chapter)?.chapter;
      const body = X.text(w,chapter?.id,kind === 'md');
      F.download(name + (chapter ? ' — ' + F.safe(chapter.title) : '') + '.' + kind,
        kind === 'txt' ? '\uFEFF' + body.replace(/\n/g,'\r\n') : body,'text/plain;charset=utf-8');
    }
    toast('다운로드를 시작했어요.');
  }
  function fromJournal(journal) {
      const draft = journal.draft ? M.read(journal.draft) : structuredClone(state.data);
      for (const [key,row] of Object.entries(journal.patches)) {
        if (typeof row?.text !== 'string') continue;
        const found = M.locate(draft,'scene',key);
        if (found) {
          found.item.text = row.text;
          found.item.modifiedAt = row.modifiedAt || journal.updated || M.now();
          if (row.days && typeof row.days === 'object') found.work.days = row.days;
          found.work.last = key;
          found.work.lastWritten = key;
          if (typeof row.edited === 'string') found.work.edited = row.edited;
        }
        else {
          let w = draft.works.find(w => w.id === row.work) || draft.works.find(w => w.title === '복구한 임시 원고');
          if (!w) { w = M.makeWork('복구한 임시 원고'); draft.works.push(w); }
          const part = w.parts[0] || w.parts[w.parts.push(M.makePart())-1];
          const chapter = part.chapters.find(c => c.title === '복구한 장면') ||
            part.chapters[part.chapters.push(M.makeChapter('복구한 장면'))-1];
          chapter.scenes.push({...M.makeScene(typeof row.title === 'string' ? row.title : '복구 장면'),text:row.text});
        }
      }
      return draft;
  }
  async function recoverTemp() {
    const value = await F.store('emergency:' + F.tab).catch(() => null);
    const journal = (await F.listJournals().catch(() => [])).find(record => record.own)?.row;
    if (journal) F.download('임시 원고 복구 — ' + M.today() + '.json',JSON.stringify(fromJournal(journal),null,2));
    else if (value) F.download('브라우저 보조 원고 — ' + M.today() + '.json',value);
    else toast('따로 남은 임시 원고가 없어요.');
  }
  async function recoveryDialog() {
    await refreshRecoveries();
    const choices = [...recoveries,...emergencyRecords];
    dialog._recoveries = choices;
    showDialog('임시 원고 보기',choices.length ?
      '<p>저장을 마치기 전에 닫힌 창의 원고입니다. 함께 열면 지금 작품도 보관해요.</p><div class="stack">' +
      choices.map(({row,data},i) => {
        const names = (row ? Object.values(row.patches).map(x => x?.title) : data.works.map(w=>w.title)).filter(Boolean).slice(0,4).join(' · ');
        const time = row?.updated || data?.savedAt;
        const date = time && Number.isFinite(Date.parse(time)) ? longDate(time) : '시간 기록 없음';
        return '<div class="surface stack"><span><strong>' + e(names || '저장 대기 중이던 원고') + '</strong><br><small>' +
          e(date) + '</small></span><div class="actions">' + btn('open-temp','함께 열기',{id:String(i),cls:'primary'}) +
          btn('download-temp','JSON 받기',{id:String(i)}) + '</div></div>';
      }).join('') + '</div>' : '<p>따로 남은 임시 원고가 없어요.</p>',cancel(),'recovery');
  }
  async function openTemporary(index) {
    const record = dialog._recoveries[index];
    if (!record) return;
    if (migrationRaw !== null) throw Error('이전 원본을 먼저 파일로 받아 원고 JSON으로 열어 주세요.');
    const restored = record.data || fromJournal(record.row);
    const latest = await F.readLocal();
    if (latest !== baseline && latest !== null) state.data = mergeWorkspaces(M.read(latest),state.data);
    baseline = latest;
    const incoming = mergeWorkspaces(state.data,restored);
    for (const item of incoming.works) item.title = item.title.replace(/ \(이 브라우저 원고\)$/,' (복구한 원고)');
    adoptData(incoming);
    closeDialog();
    mark({content:true,quick:true});
    if (await commit()) {
      if (record.row) await F.clearRecovered(record);
      else await F.clearEmergency(record);
      await refreshRecoveries();
      void refreshEmergencyCopies();
      status();
      toast('임시 원고를 함께 열었어요.');
    }
  }
  async function retry() {
    const ok = await commit();
    if (disk && diskWanted && !diskRunning) await queueDisk(diskWanted.raw,diskWanted.inBrowser);
    if (ok && !diskError && !localError) toast('지금 원고를 저장했어요.');
    status();
  }
  function discardNode() {
    const {kind,id} = dialog._node;
    M.discard(state.data,kind,id);
    closeDialog();
    const active = work();
    if (!active) {
      state.workId = state.data.works[0]?.id || '';
      state.sceneId = '';
      state.view = 'home';
    } else if (!current()) {
      state.sceneId = M.ordered(active)[0]?.scene.id || '';
      active.last = state.sceneId;
    }
    if (state.selected === id) state.selected = state.sceneId || work()?.id || '';
    mark({content:true,quick:true});
    render();
    toast('휴지통으로 옮겼어요.');
  }
  function refreshAssistant() {
    if (!work()) return;
    if (state.view === 'assistant' || state.view === 'home') render();
    else if (state.view === 'write' && state.side && state.panel === 'assistant' && !state.mobileOverlay) renderSide();
  }
  function openAssistant(tab, keep = false) {
    if (!work()) return;
    assistant.setTab(tab);
    if (keep && state.view === 'write' && !mobile.matches && state.panel === 'assistant') refreshAssistant();
    else if (state.view === 'assistant') refreshAssistant();
    else go('assistant');
    void assistant.refresh();
  }
  function applySuggestion(target, replacement, owner) {
    const found = M.locate(state.data,'scene',target.sceneId);
    const item = found?.item;
    const range = found?.work === owner && NovelMail.replacement(item.text,target);
    if (!range || composing) throw Error('요청을 보낸 뒤 원문이 바뀌었거나 입력 중이에요. 원문을 확인하고 다시 부탁해 주세요.');
    if (state.view === 'write' && scene() === item) rememberUndo(inputPosition(),false);
    M.checkpoint(item);
    item.text = item.text.slice(0,range.start)+replacement+item.text.slice(range.end);
    M.checkpoint(item,'AI 제안 수락');
    item.modifiedAt = owner.edited = M.now();
    owner.lastWritten = item.id;
  }
  const assistant = NovelAssistant.start({
    work,current,world:() => state.world, revision:() => changeSequence,
    workIds:() => state.data.works.map(w => w.id), workById:id => state.data.works.find(w => w.id===id),
    folder:() => disk, cloud:() => cloud, cursor:() => editor.selectionStart,
    toast, close:closeDialog, refresh:refreshAssistant,
    open:openAssistant, replace:applySuggestion, ensureChapter,
    save:full => { mark({content:true,quick:true}); if (full) render(); else refreshAssistant(); },
    dialog:(title,id,body,submit,extra = '') => showDialog(title,
      '<form id="'+id+'" class="form">'+body+'</form>',cancel()+extra+formButton(submit,id),'assistant'),
    importFile:() => get('ai-answer-file').click()
  });
  const actions = {
    'idea-open':openIdeas, 'phone-ideas':openIdeas, 'idea-close':closeIdeas, 'idea-select':selectIdea, 'idea-new':newIdea,
    'idea-list':() => {
      ideas.editing = false;
      renderIdeas();
      const selected = $(`#idea-list [data-id="${ideas.id}"]`);
      (selected || get('idea-query')).focus();
    },
    'idea-pin':() => updateIdea('pinned',!ideaMemo()?.pinned),
    'idea-delete':() => {
      if (!ideaMemo()) return;
      M.discard(state.data,'memo',ideas.id);
      ideas.id = '';
      mark({quick:true});
      renderIdeas();
      $('[data-action="idea-new"]').focus();
      toast('메모를 휴지통으로 옮겼어요.');
    },
    'idea-trash':trashDialog,
    'idea-send':() => {
      const target = state.view==='write' && scene(), memo = ideaMemo();
      if (!target || !memo?.text.trim()) return toast('붙일 메모 본문을 먼저 적어 주세요.');
      updateMetadata({name:'notes',value:[target.notes,memo.text].filter(Boolean).join('\n\n')});
      renderSide();
      toast('현재 장면 메모에 붙였어요.');
    },
    ...assistant.actions,
    'ai-jump':(id,b) => openScene(id,b.dataset.offset),
    'ai-memo':() => {
      const item = scene();
      if (!item) return toast('먼저 원고에서 장면을 골라 주세요.');
      openScene(item.id);
      if (mobile.matches) phoneOverlay('memo');
      else {state.panel = 'memo';state.side = true;renderWriter();}
    },
    cloud:cloudDialog, 'cloud-compare':cloudCompare, 'cloud-reset':resetCloudPassword,
    'cloud-choice':async id => { await cloud.choose(id); refreshCloudDialog(); },
    'cloud-toggle':async id => { await cloud.toggle(id); refreshCloudDialog(); },
    'cloud-logout':async () => { await cloud.logout(); refreshCloudDialog(); },
    'cloud-retry':() => cloud.wake(),
    'cloud-accept':async () => { await cloud.review(); if (cloud.view.error) throw Error(cloud.view.error); closeDialog(); },
    'cloud-world':uploadCloudWorld,
    'cloud-backup':async () => {
      const raw = await F.store('cloud-backup');
      if (!raw) throw Error('첫 연동 전 백업이 아직 없어요.');
      F.download('첫 연동 전 원고.json',raw);
    },
    'phone-write':() => {
      if (state.view === 'home' && work()) openWork(work().id);
      else if (work() && !current()) openWork(work().id);
      else go('write');
    },
    'phone-tree':() => {
      if (!work()) { go('home'); return; }
      if (state.mobileOverlay==='tree') return phoneOverlay('');
      closeCard();
      phoneOverlay('tree');
    },
    'phone-world':() => {
      closeCard();
      phoneOverlay(state.mobileOverlay==='world' ? '' : 'world');
    },
    'phone-memo':() => phoneOverlay('memo'),
    'phone-close':() => { if (!card.hidden) closeCard(); else phoneOverlay(''); },
    'phone-plot':() => { if (work()) go('plot'); else go('home'); },
    'phone-more':() => go('more'), 'more-review':() => go('review'),
    'more-export':() => go('export'), 'more-timeline':() => go('timeline'),
    'phone-focus':() => setFocus(!state.focus), 'phone-install':installGuide,
    'phone-voice':() => {
      if (!get('voice').hidden) return hideVoice();
      const at = editor.selectionStart;
      const open = editor.value.lastIndexOf('「',at-1);
      if (open < 0 || /[\n」]/.test(editor.value.slice(open+1,at))) return typeSymbol('「」');
      voiceAt=open;
      updateVoice();
    },
    symbol:typeSymbol,
    'new-work':newWorkDialog, 'open-work':(id,b) => openWork(id,'write',b.dataset.scene), 'open-scene':(id,b) => openScene(id,b.dataset.offset),
    'open-example':openExample, 'import-manuscript':importManuscriptDialog,
    'dismiss-storage-hint':() => {prefs().storageHintDismissed = true;mark({quick:true,temporary:false});render();},
    'new-node':id => newNodeDialog(id), 'lane-add':id => newNodeDialog('scene',id),
    'select-node':(id,b) => {state.selected=id;state.collapsed.delete(id);renderTree();},
    collapse:id => { if (state.collapsed.has(id)) state.collapsed.delete(id); else state.collapsed.add(id); renderTree(); },
    'node-menu':(id,b) => nodeMenu(b.dataset.kind,id),
    nudge:id => {
      const {kind,id:key} = dialog._node;
      const found = M.locate(state.data,kind,key), index = found.list.indexOf(found.item);
      const target = found.list[index+(id==='up'?-1:1)];
      if (target) changeOrder(kind,key,kind,target.id,id==='up'?'before':'after');
      nodeMenu(kind,key);
    },
    discard:discardNode, trash:trashDialog,
    recover:id => {
      const row = state.data.trash.find(row => row.id===id);
      if (!row) return;
      const item = M.recover(state.data,row,work());
      const found = M.locate(state.data,row.kind,item.id);
      for (const parent of [found?.work,found?.part,found?.chapter]) if (parent) state.collapsed.delete(parent.id);
      if (!work()) state.workId = state.data.works[0]?.id || '';
      if (row.kind==='memo') ideas.id = item.id;
      mark({content:row.kind!=='memo',quick:true});render();trashDialog();toast('휴지통에서 복구했어요.');
    },
    theme:() => {prefs().theme = prefs().theme==='light'?'dark':'light';mark();render();},
    tree:() => {state.tree=!state.tree;if(state.tree)state.side=false;renderWriter();},
    side:() => {state.side=!state.side;if(state.side && matchMedia('(max-width:960px)').matches)state.tree=false;renderWriter();},
    panel:id => {state.panel=id;renderSide();if (id==='assistant') void assistant.refresh();},
    'world-tab':id => {state.tab=id;state.query='';renderSide();},
    'world-card':(id,b) => showCard([id],b.getBoundingClientRect(),true),
    'card-choice':id => {const c = state.card;showCard(c.keys,c.anchor,c.pinned,id);},
    'pin-card':() => {const c = state.card;showCard(c.keys,c.anchor,!c.pinned,c.key);},
    'close-card':closeCard, 'close-voice':hideVoice,
    complete:id => insertSuggestion(+id),
    'voice-insert':id => {
      if (voiceAt<0) return;
      const from = voiceAt+1, to = editor.selectionStart, closing = editor.value[to]==='」'?'':'」';
      setTextRange(id+closing,from,to);
      hideVoice();
    },
    focus:() => setFocus(true), undo:() => timeTravel(false), redo:() => timeTravel(true),
    format:formatDialog, find:findDialog, 'find-next':inspectFind,
    'replace-one':() => replaceText(false), 'replace-all':() => replaceText(true),
    history:async () => {await commit();showHistory();},
    'restore-version':id => {
      const item = scene(), version = item.versions.find(row => row.id===id);
      if (!version) return;
      M.checkpoint(item);
      before=inputPosition();
      closeDialog();
      editor.value=version.text;
      editor.setSelectionRange(0,0);
      syncText({daily:false,quiet:true});
      editor.focus();
    },
    goals:() => calendarDialog(), 'calendar-month':id => calendarDialog(+id),
    'event-import':eventDialog, 'serial-page':() => go('export'), download,
    storage:storageDialog, settings:settingsDialog, 'world-pick':() => loadSettings('pick'),
    'reload-world':() => loadSettings('reload'), 'world-file':() => get('settings-file').click(),
    'disk-pick':() => connectManuscript(false), 'disk-continue':() => connectManuscript(true),
    'disk-merge-notice':() => diskMergeDialog(),
    'merge-disk':() => {
      const {handle,raw,remote,common}=dialog._folder;
      return startDisk(handle,raw,remote,true,false,common);
    },
    'disk-detach':async () => {
      if (diskRunning) await diskRunning;
      disk=null;diskError='';diskWanted=null;expectedDisk=null;externalDisk=null;
      status();storageDialog();
    },
    'restore-file':() => get('import-file').click(),
    'sync-open':() => get('sync-file').click(),
    'sync-send':sendManuscript, 'sync-sent':sentManuscript,
    'sync-merge':() => mergeIncoming(dialog._sync),
    'sync-backup':async () => {
      const raw = await F.store('sync-backup');
      if (raw) F.download('합치기 전 소설.json',raw);
      else toast('아직 합치기 전 백업이 없어요.');
    },
    'keep-file':() => {
      const chosen = dialog._import;
      if (migrationRaw !== null) migrationRaw = null;
      adoptData(mergeWorkspaces(chosen,hasManuscript() ? state.data : {...state.data,works:[]}));
      closeDialog();mark({content:true,quick:true});toast('파일의 원고를 함께 열었어요.');
    },
    emergency:saveWarningCopy, retry, 'recover-temp':recoverTemp,
    'recovery-list':recoveryDialog, 'open-temp':id => openTemporary(+id),
    'download-temp':id => {
      const record = dialog._recoveries[+id];
      F.download('임시 원고 복구 — ' + M.today() + '.json',record.raw || JSON.stringify(fromJournal(record.row),null,2));
    },
    'raw-backup':() => F.download('이전 브라우저 원본.json',migrationRaw),
    help:helpDialog, tour:() => tourDialog(0), 'tour-step':id => tourDialog(+id),
    'tour-finish':finishTour, 'tour-example':openExample, 'close-dialog':closeDialog
  };
  document.addEventListener('click',event => {
    const target = event.target.closest('button');
    if (target?.disabled) return;
    if (target?.dataset.view) return go(target.dataset.view);
    const action = target?.dataset.action;
    if (!action || !Object.hasOwn(actions,action)) {
      if (state.card?.pinned && !card.contains(event.target) && event.target!==editor) closeCard();
      return;
    }
    try {
      Promise.resolve(actions[action](target.dataset.id || '',target)).catch(error => toast(error.message || '작업을 마치지 못했어요.'));
    } catch (error) { toast(error.message || '작업을 마치지 못했어요.'); }
  });
  dialog.addEventListener('cancel',event => {
    event.preventDefault();
    if (dialog.dataset.mode==='tour') finishTour();
    else closeDialog();
  });
  dialog.addEventListener('submit',event => {
    const form = event.target;
    const values = new FormData(form);
    event.preventDefault();
    if (form.id.startsWith('ai-')) {
      try { Promise.resolve(assistant.submit(form.id,values)).catch(error => toast(error.message)); }
      catch (error) { toast(error.message); }
      return;
    }
    if (form.id === 'cloud-auth') {
      const action = event.submitter?.value || 'signInWithPassword';
      const password = values.get('password');
      if (action === 'signUp' && password.length < 6) { toast('비밀번호는 6자 이상으로 정해 주세요.'); return; }
      void cloud.auth(action,values.get('email').trim(),password).catch(error => toast(error.message));
      return;
    }
    if (form.id === 'cloud-device') {
      const name = values.get('device').trim();
      if (!name) { toast('기기 이름을 적어 주세요.'); return; }
      void cloud.name(name).then(() => toast('기기 이름을 저장했어요.')).catch(error => toast(error.message));
      return;
    }
    const title = values.get('title')?.trim();
    if (values.has('title') && !title) {
      toast('이름을 한 글자 이상 써 주세요.');
      return;
    }
    if (form.id==='new-work-form') {
      const w = M.makeWork(title,values.get('kind'));
      state.data.works.push(w);
      closeDialog();
      openWork(w.id);
      mark({content:true,quick:true});
    }
    if (form.id==='new-node-form') createNode(values.get('kind'),title,values.get('parent'));
    if (form.id==='rename-form') {
      const {kind,id}=dialog._node;
      const item=M.locate(state.data,kind,id)?.item;
      if (item) {
        item.title=title;
        if (kind==='scene') item.modifiedAt=M.now();
      }
      closeDialog();mark({content:true,quick:true});render();
    }
    if (form.id==='move-form') {
      const {kind,id}=dialog._node;
      if (changeOrder(kind,id,kind==='scene'?'chapter':'part',values.get('parent'),'inside')) closeDialog();
    }
    if (form.id==='goal-form') {
      work().goal = +values.get('goal');
      mark({content:true,quick:true});closeDialog();render();toast('하루 목표를 저장했어요.');
    }
    if (form.id==='event-form') {
      const chosen = state.worldData.events.filter(row => dialog._events.has(row.id));
      if (!chosen.length) return;
      const chapter = ensureChapter(values.get('parent'));
      const rows = chosen.map(M.imported);
      chapter.scenes.push(...rows);
      const found = M.locate(state.data,'scene',rows[0].id);
      state.selected=chapter.id;
      state.collapsed.delete(chapter.id);
      state.collapsed.delete(found.part.id);
      closeDialog();
      if (state.view==='write') openScene(rows[0].id);
      mark({content:true,quick:true});render();
      toast(rows.length+'개 이벤트를 장면으로 가져왔어요.');
    }
  });
  get('import-file').addEventListener('change',async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      dialog._import = M.read(await file.text());
      showDialog('원고 JSON 열기','<p>「' + e(file.name) + '」의 ' + dialog._import.works.length +
        '작품을 불러옵니다. 브라우저에 있던 작품도 함께 보관해요.</p>',
        cancel()+btn('keep-file','함께 열기',{cls:'primary'}),'import');
    } catch (error) {toast(error.message || '원고 파일을 읽을 수 없어요.');}
  });
  get('settings-file').addEventListener('change',async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const known = new Set(start.entries.flatMap(x => x.images));
      const data = W.normalize(F.parse(await file.text()),null,image => known.has(image));
      await F.store('world-cache',data);
      if (settingsLink) {
        await F.store('world',null);
        settingsLink = null;
      }
      closeDialog();useWorld(data,'직접 고른 설정');
    } catch (error) {toast(error.message || '설정 파일을 읽을 수 없어요.');}
  });
  get('sync-file').addEventListener('change',async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      dialog._sync = M.read(await file.text());
      showDialog('OneDrive 원고 합치기','<p>「' + e(file.name) + '」의 ' + dialog._sync.works.length +
        '작품을 이 브라우저의 원고와 합칩니다. 양쪽에서 바꾼 장면은 두 판을 남겨요.</p>',
        cancel()+btn('sync-merge','합치기',{cls:'primary'}),'sync-merge');
    } catch (error) {toast(error.message || '원고 파일을 읽을 수 없어요.');}
  });
  function updateMetadata(input) {
    const found = current();
    if (!found) return;
    const {item} = found;
    const key = input.name;
    if (key==='cast') {
      item.cast=join(input.value.split(',')).map(name => {
        const p = state.world.people.find(p => p.label===name) ||
          state.world.people.find(p => p.aliases.includes(name));
        return p?.id || name;
      });
    } else if (key==='tags') item.tags=join(input.value.split(','));
    else if (timeFields.has(key)) {
      if (input.value && !input.validity.valid) return;
      item.time[key]=['day','year'].includes(key) && input.value ? +input.value : input.value;
    } else item[key]=input.type==='checkbox' ? input.checked : input.value;
    item.modifiedAt = M.now();
    mark({content:true});
    if (key==='status') renderTree();
    if (['pov','cast'].includes(key)) queueMirror();
  }
  document.addEventListener('input',event => {
    const input = event.target;
    if (input===editor) return;
    if (ideaPanel.contains(input)) {
      if (Object.hasOwn(ideaFields,input.id)) updateIdea(ideaFields[input.id],input.value);
      else if (input.id==='idea-width') sizeIdeas();
      else renderIdeas();
      return;
    }
    if (input.hasAttribute('data-meta')) updateMetadata(input);
    if (input.hasAttribute('data-pref')) {
      if (input.type==='number' && (!input.value || !input.validity.valid)) return;
      prefs()[input.name]=input.type==='checkbox' ? input.checked : input.type==='number' ? +input.value : input.value;
      formatPaper();mark();
    }
    if (input.hasAttribute('data-export')) {
      state.modes[input.name]=input.type==='number' ? +input.value : input.value;
      renderEpisodePreview();
    }
    if (input.id==='world-query') {
      state.query=input.value;
      const rows=U.worldResults(state.world,scene(),state.tab,state.query);
      get('world-list').innerHTML=U.worldList(rows);
      get('world-count').textContent=rows.length+'개';
    }
    if (dialog.dataset.mode==='find' && dialog.contains(input)) findCount();
    if (input.name==='event-query') eventList(input.value);
    if (input.name==='event' && dialog.dataset.mode==='events') {
      if (input.checked) dialog._events.add(input.value); else dialog._events.delete(input.value);
      get('event-count').textContent=dialog._events.size+'개 선택';
      dialog.querySelector('button[form="event-form"]').disabled=!dialog._events.size;
    }
  });
  document.addEventListener('change',event => {
    if (event.target.id==='version') showHistory(event.target.value);
    if (event.target.hasAttribute('data-ai-scope')) assistant.setScope(event.target.value);
    if (event.target.hasAttribute('data-ai-request')) assistant.setRequest(event.target.value);
  });
  get('ai-answer-file').addEventListener('change',event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) void assistant.openAnswer(file).catch(error => toast(error.message));
  });
  editor.addEventListener('beforeinput',event => {
    if (!composing) before=inputPosition();
    if (['historyUndo','historyRedo'].includes(event.inputType) && event.cancelable) {
      event.preventDefault();timeTravel(event.inputType==='historyRedo');
    }
  });
  editor.addEventListener('input',() => {
    if (composing) queueMirror(); else syncText({grouped:true});
  });
  editor.addEventListener('compositionstart',() => {
    composing=true;
    before=inputPosition();
    paper.classList.add('composing');
    hideSuggestions();
  });
  editor.addEventListener('compositionend',() => {
    composing=false;
    paper.classList.remove('composing');
    syncText({grouped:true});
    queueMirror();
  });
  editor.addEventListener('scroll',() => {
    mirror.scrollTop=editor.scrollTop;
    mirror.scrollLeft=editor.scrollLeft;
    if (!state.card?.pinned) closeCard();
  });
  editor.addEventListener('pointermove',hoverMention);
  editor.addEventListener('pointerleave',() => {
    clearTimeout(cardTimer);
    pointerMention=null;
    cardTimer=setTimeout(()=>{if(!state.card?.pinned && !card.matches(':hover'))closeCard();},260);
  });
  card.addEventListener('pointerleave',() => {
    if(!state.card?.pinned) closeCard();
  });
  editor.addEventListener('click',event => {
    const tapped = mobile.matches && event.detail>0;
    const hit=(tapped || editor.selectionStart===editor.selectionEnd) && hitAt(event.clientX,event.clientY);
    if (hit) showMention(hit,true);
    else if(state.card?.pinned) closeCard();
    hideSuggestions();
    queueMirror();
  });
  paper.addEventListener('pointerdown',event => {
    if (event.target.closest('#suggestions button, #voice button')) event.preventDefault();
  });
  get('phone-tools').addEventListener('pointerdown',event => {
    if (event.target.closest('button') && document.activeElement===editor) event.preventDefault();
  });
  document.addEventListener('selectionchange',() => {
    if (document.activeElement===editor) queueMirror();
  });
  function keydown(event) {
    const {key,ctrlKey,metaKey,shiftKey,altKey} = event;
    const control = ctrlKey || metaKey;
    if (event.isComposing || composing || key==='Process') return;
    if (control && key.toLowerCase()==='s') {event.preventDefault();void retry();return;}
    if (dialog.open) {
      if (dialog.dataset.mode==='find' && key==='Enter') {event.preventDefault();inspectFind();}
      return;
    }
    if (!control && shiftKey && altKey && event.code==='KeyM') {
      event.preventDefault();
      if (!event.repeat) openIdeas();
      return;
    }
    if (key==='Escape') {
      if (ideas.open && ideaPanel.contains(event.target) && !mobile.matches) closeIdeas();
      else if (state.focus) setFocus(false);
      else if (state.card) closeCard();
      else if (state.mobileOverlay) phoneOverlay('');
      else if (!get('suggestions').hidden) hideSuggestions();
      else if (!get('voice').hidden) hideVoice();
      return;
    }
    if (ideaPanel.contains(event.target)) return;
    if (state.view==='write' && control && shiftKey && key.toLowerCase()==='f' || state.view==='write' && key==='F11') {
      event.preventDefault();setFocus(!state.focus);return;
    }
    if (state.view==='write' && control && key.toLowerCase()==='f' && M.ordered(work()).length) {
      event.preventDefault();findDialog();return;
    }
    if (event.target!==editor) {
      if (key==='?' && !event.target.matches('input,textarea,select')) {event.preventDefault();helpDialog();}
      return;
    }
    if (control && ['z','y'].includes(key.toLowerCase())) {
      event.preventDefault();timeTravel(key.toLowerCase()==='y' || shiftKey);return;
    }
    if (altKey && /^[1-4]$/.test(key)) {
      event.preventDefault();typeSymbol(['','「」','『』','…','—'][+key]);return;
    }
    if (altKey && key==='Enter') {
      const at=editor.selectionStart;
      const hit=state.world.matches(editor.value).find(x=>x.from<=at && at<=x.to);
      const span=hit && mirror.querySelector('[data-start="'+hit.from+'"]');
      if (span) { event.preventDefault();showMention(span,true); }
      return;
    }
    if (suggestions.length && ['ArrowUp','ArrowDown','Tab'].includes(key) && !shiftKey) {
      event.preventDefault();
      if (key==='Tab') insertSuggestion(suggestionIndex);
      else {
        suggestionIndex=(suggestions.length+suggestionIndex+(key==='ArrowDown'?1:-1))%suggestions.length;
        renderSuggestions();
        get('suggestion-'+suggestionIndex)?.scrollIntoView({block:'nearest'});
      }
      return;
    }
    if (key==='Enter' && prefs().indent && !shiftKey && !control) {
      event.preventDefault();setTextRange('\n　',editor.selectionStart,editor.selectionEnd);
    }
  }
  document.addEventListener('keydown',keydown);
  new ResizeObserver(() => {if(state.view==='write')formatPaper();}).observe(paper);
  document.fonts?.ready.then(queueMirror);
  function dragTarget(event) {
    const el=event.target?.closest('[data-drop-kind]');
    if (!el || !drag || el.dataset.key===drag.id) return;
    const kind=el.dataset.dropKind;
    const parent = {part:'work',chapter:'part',scene:'chapter'}[drag.kind];
    if (kind!==drag.kind && kind!==parent) return;
    const bounds=el.getBoundingClientRect();
    const side=kind!==drag.kind ? 'inside' :
      el.classList.contains('scene-card') && !mobile.matches ? (event.clientX < bounds.left+bounds.width/2 ? 'before' : 'after') :
        (event.clientY < bounds.top+bounds.height/2 ? 'before' : 'after');
    return {el,kind,id:el.dataset.key,side};
  }
  function clearDrop() {
    for (const el of document.querySelectorAll('.drop-before,.drop-after,.drop-inside')) el.classList.remove('drop-before','drop-after','drop-inside');
  }
  document.addEventListener('dragstart',event => {
    const el=event.target.closest('[draggable="true"][data-drop-kind]');
    if (!el) return;
    drag={id:el.dataset.key,kind:el.dataset.dropKind};
    event.dataTransfer.setData('text/plain',drag.id);
    event.dataTransfer.effectAllowed='move';
  });
  document.addEventListener('dragover',event => {
    const target=dragTarget(event);
    clearDrop();
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect='move';
    target.el.classList.add('drop-'+target.side);
  });
  document.addEventListener('drop',event => {
    const target=dragTarget(event);
    clearDrop();
    if (target) {
      event.preventDefault();
      changeOrder(drag.kind,drag.id,target.kind,target.id,target.side);
    }
    drag=null;
  });
  document.addEventListener('dragend',() => {drag=null;clearDrop();});
  let touchDrag, blockTouchClick = 0;
  function locateTouchDrop() {
    const {x,y} = touchDrag;
    clearDrop();
    const target = dragTarget({target:document.elementFromPoint(x,y),clientX:x,clientY:y});
    target?.el.classList.add('drop-'+target.side);
    return target;
  }
  function scrollTouchPlot() {
    if (!touchDrag?.active) return;
    const bounds = page.getBoundingClientRect();
    const speed = touchDrag.y<bounds.top+50 ? -8 : touchDrag.y>bounds.bottom-50 ? 8 : 0;
    if (speed) { page.scrollTop += speed; locateTouchDrop(); }
    touchDrag.frame = requestAnimationFrame(scrollTouchPlot);
  }
  function endTouchDrag() {
    if (!touchDrag) return;
    clearTimeout(touchDrag.timer);
    cancelAnimationFrame(touchDrag.frame);
    touchDrag.card.classList.remove('touch-dragging');
    if (touchDrag.active) {
      blockTouchClick = Date.now()+500;
      drag = null;
      clearDrop();
    }
    touchDrag = null;
  }
  page.addEventListener('touchstart',event => {
    if (!mobile.matches || state.view!=='plot' || event.touches.length!==1) return endTouchDrag();
    const source = event.target.closest('.scene-card[draggable]');
    if (!source) return;
    const touch = event.changedTouches[0];
    touchDrag = {card:source, id:touch.identifier, x:touch.clientX, y:touch.clientY};
    touchDrag.timer = setTimeout(() => {
      touchDrag.active = true;
      drag = {id:source.dataset.key,kind:'scene'};
      source.classList.add('touch-dragging');
      scrollTouchPlot();
    },370);
  },{passive:true});
  document.addEventListener('touchmove',event => {
    if (!touchDrag) return;
    const touch = [...event.changedTouches].find(t => t.identifier===touchDrag.id);
    if (!touch) return;
    if (!touchDrag.active) {
      if (Math.hypot(touch.clientX-touchDrag.x,touch.clientY-touchDrag.y)>10) endTouchDrag();
      return;
    }
    if (event.cancelable) event.preventDefault();
    Object.assign(touchDrag,{x:touch.clientX,y:touch.clientY});
    locateTouchDrop();
  },{passive:false});
  document.addEventListener('touchend',event => {
    if (!touchDrag || ![...event.changedTouches].some(t => t.identifier===touchDrag.id)) return;
    if (touchDrag.active) {
      if (event.cancelable) event.preventDefault();
      const target = locateTouchDrop();
      if (target) changeOrder(drag.kind,drag.id,target.kind,target.id,target.side);
    }
    endTouchDrag();
  },{passive:false});
  document.addEventListener('touchcancel',endTouchDrag);
  page.addEventListener('contextmenu',event => {
    if (mobile.matches && event.target.closest('.scene-card[draggable]')) event.preventDefault();
  });
  page.addEventListener('click',event => {
    if (Date.now()<blockTouchClick && event.target.closest('.scene-card')) event.stopPropagation();
  },true);
  F.onSaved(async () => {
    const raw = await F.readLocal().catch(() => null);
    if(raw===baseline) return;
    if(dirty) {
      localError='다른 창에서 원고를 저장했습니다. 이 창의 원고를 파일로 받아 두세요.';
      void F.store('emergency:'+F.tab,JSON.stringify(snapshot())).catch(()=>{});
      status();
      return;
    }
    if(raw===null) {
      localError='브라우저 원고 저장소가 비워졌습니다. 지금 보이는 원고를 파일로 받아 주세요.';
      status();
      return;
    }
    try {
      const next=M.read(raw);
      baseline=raw;
      adoptData(next);
      cloud?.touch(next);
      await refreshRecoveries();
      if(disk) {disk=null;diskError='다른 창에서 원고를 저장했습니다. 원고 폴더를 계속 연결해 확인해 주세요.';}
      status();
    } catch (error) {localError=localMessage(error);status();}
  });
  const finishing = () => {
    if(composing && scene() && scene().text!==editor.value) syncText({grouped:true,quiet:true});
    if(dirty) void commit();
  };
  window.addEventListener('pagehide',finishing);
  document.addEventListener('visibilitychange',() => {if(document.hidden)finishing();else void checkDisk();});
  window.addEventListener('focus',() => {void checkDisk();void assistant.refresh();});
  window.addEventListener('online',() => void assistant.refresh());
  setInterval(() => void checkDisk(),4000);
  setInterval(() => {
    if (!document.hidden && (disk || state.view === 'assistant' || state.view === 'write' && state.side && state.panel === 'assistant')) {
      void assistant.refresh();
    }
  },5000);
  setInterval(() => {if (!document.hidden && cloud?.view.session) void assistant.refresh();},30000);
  window.addEventListener('beforeunload',event => {
    if (dirty && (journalError || localError)) {event.preventDefault();event.returnValue='';}
  });
  phoneLayout();
  if (location.protocol!=='file:' && isSecureContext) {
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = './manifest.webmanifest';
    document.head.append(manifest);
    void navigator.storage?.persist?.().catch(() => {});
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('./서비스_워커.js').catch(() => {});
    }
  }
  void initialize().catch(error => {localError=localMessage(error);render();status();});
})();
