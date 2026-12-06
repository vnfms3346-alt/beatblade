(function (root) {
  'use strict';
  const F = root.NovelFiles, M = root.NovelManuscript, S = root.NovelSync;
  const R = root.NovelCloudREST, D = root.NovelCloudData;
  const sessionKey = 'cloud-session', ownerKey = 'cloud-owner', debounce = 1500;
  const authLost = error => /^(INVALID_REFRESH_TOKEN|INVALID_GRANT|USER_DISABLED|USER_NOT_FOUND|TOKEN_EXPIRED)/i.test(error.message);
  const blocked = error => [401,403,412].includes(error.status);
  const wireOnly = ({works,memos,trash,order}) => ({works:works || {},memos:memos || {},trash:trash || {},order:order || '[]'});

  function start(ui) {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('fernan-novel-cloud') : null;
    const view = {session:null,account:null,pending:0,error:'',busy:false,last:0,notice:null,offline:!navigator.onLine};
    let timer, due = 0, stream, streamToken, working, again = false, stopped = false, seenWorld, aiCache;
    const accountKey = () => 'cloud:' + view.session.uid;
    const lock = task => F.exclusive('클라우드',task);
    const deviceName = () => matchMedia('(max-width:900px)').matches ? '휴대폰' : 'PC';
    function paint() { ui.status(view); }
    function schedule(delay = 0) {
      clearTimeout(timer);
      if (view.session && !stopped && !view.offline) timer = setTimeout(() => { void sync(); },delay);
    }
    function edition(data, account, remote = data) {
      const implicit = data.workspaceTouched ? [] : data.works.filter(w => w.example).map(w => w.id);
      return D.split(data,[...account.excluded,...implicit],remote);
    }
    function changed(data, account) {
      if (!data || !account?.ready) return;
      const base = D.unpack(account.base).data;
      const {shared} = edition(data,account,base);
      const prior = D.pack(D.slice(base,account.excluded,data),account.base,account.name);
      const wire = D.pack(shared,prior,account.name);
      view.pending = D.count(D.changes(prior,wire),wire,prior) + Number(Boolean(account.worldQueue));
    }
    function touch(data) {
      try { changed(data,view.account); }
      catch (error) { view.error = R.message(error); }
      due = Date.now()+debounce;
      paint();
      schedule(debounce);
    }
    function displayWorld(row) {
      if (D.same(row,seenWorld)) return;
      seenWorld = row;
      ui.world(row ? JSON.parse(row.payload) : null);
    }
    async function sessionFromDisk() {
      const stored = await F.store(sessionKey);
      if (stored?.uid === view.session?.uid) {
        view.session = stored || null;
        return;
      }
      stream?.close();
      aiCache = null;
      view.session = stored || null;
      view.account = null;
      view.error = '';
      view.notice = null;
      view.last = view.pending = 0;
      displayWorld(null);
      if (stored) {
        view.account = await F.store(accountKey());
        displayWorld(view.account?.world || null);
        changed(ui.peek(),view.account);
      }
      paint();
    }
    async function token(force = false) {
      if (force || view.session.expires <= Date.now()+60000) {
        view.session = await R.refresh(view.session);
        await F.store(sessionKey,view.session);
      }
      return view.session;
    }
    async function read(path) {
      const session = await token();
      try { return await R.read(session,path); }
      catch (error) {
        if (error.status !== 401) throw error;
        return R.read(await token(true),path);
      }
    }
    async function listen() {
      const session = await token();
      if (stream && stream.readyState !== 2 && streamToken === session.idToken) return;
      stream?.close();
      if (typeof EventSource !== 'function') return;
      streamToken = session.idToken;
      stream = R.stream(session,event => {
        const head = JSON.parse(event.data).data;
        if (head !== view.account?.head) schedule();
      },() => { stream.close(); schedule(); });
    }
    async function save(account) {
      await F.store(accountKey(),account);
      view.account = account;
    }
    function activeChange(local, remote, remoteRevisions, base, allowed) {
      const id = ui.activeScene();
      if (!id || id === allowed?.id && remoteRevisions.get(id) === allowed.revision) return null;
      const before = M.locate(base,'scene',id)?.item;
      const other = M.locate(remote,'scene',id)?.item;
      const editable = scene => {
        if (!scene) return null;
        const {versions,modifiedAt,...fields} = scene;
        return fields;
      };
      if (D.same(editable(before),editable(other))) return null;
      if (!ui.isEditing() && view.notice?.id !== id) return null;
      const mine = M.locate(local,'scene',id)?.item;
      return mine ? {id,mine,other,revision:remoteRevisions.get(id)} : null;
    }
    function track(remote, account, excluded) {
      const prior = D.unpack(account.base).data;
      const {privateData} = D.split(prior,excluded,remote.data);
      const fresh = D.slice(remote.data,excluded,prior);
      const result = D.combine(fresh,privateData,remote.data);
      // 멈춘 작품은 끄기 전 판을 공통 조상으로 유지합니다.
      const old = D.pack(privateData,account.base,account.name);
      return D.pack(result,{works:{...remote.wire.works,...old.works},memos:remote.wire.memos,
        trash:{...remote.wire.trash,...old.trash}},account.name);
    }
    async function finish(account, plan, allowed) {
      const latest = await ui.saved();
      if (!latest || stopped) return false;
      const {data:result,revisions} = D.unpack(plan.wire);
      const {shared,privateData} = edition(latest,account,result);
      const reviewed = allowed || plan.allowed;
      const alreadyReviewed = reviewed?.id && reviewed.id === ui.activeScene() &&
        (plan.allowed?.id === reviewed.id || revisions.get(reviewed.id) === reviewed.revision);
      const notice = account.ready && !alreadyReviewed && activeChange(shared,result,revisions,plan.before);
      if (notice) { view.notice = notice; return false; }
      const before = {...plan.before,memos:plan.before.memos || []};
      const changedWhileSending = !D.same(before,content(shared));
      const rebased = changedWhileSending ? S.merge(shared,result,S.manifest(before),{keepLocal:ui.activeScene()}).data : result;
      const next = D.keepPrivateOrder(rebased,privateData,latest);
      for (const work of next.works) {
        const here = latest.works.find(row => row.id === work.id);
        if (here) { work.last = here.last; work.lastWritten = here.lastWritten; }
      }
      const nextAccount = {...account,ready:true,choice:null,intent:null,head:plan.head,base:plan.base,
        world:plan.world,worldQueue:plan.sentWorld ? null : account.worldQueue};
      const saved = await ui.apply(next,latest,accountKey(),nextAccount);
      if (!saved) return false;
      view.account = nextAccount;
      displayWorld(nextAccount.world);
      view.notice = null;
      view.last = Date.now();
      changed(saved,nextAccount);
      if (view.pending) schedule(debounce);
      return true;
    }
    function content(data) {
      return {works:data.works,memos:data.memos,trash:data.trash};
    }
    async function run(allowed) {
      await sessionFromDisk();
      if (!view.session || stopped) return;
      let account = await F.store(accountKey());
      if (!account || await F.store(ownerKey) !== view.session.uid) {
        account = {...account,ready:false,choice:null,intent:null,excluded:account?.excluded || [],
          base:{},head:-1,device:account?.device || M.id(),name:account?.name || deviceName()};
        await save(account);
        await F.store(ownerKey,view.session.uid);
      }
      view.account = account;
      const local = await ui.saved();
      if (!local || stopped) return;
      changed(local,account);
      if (account.ready && !account.intent && !view.pending && !view.notice && (await read('head') || 0) === account.head) {
        view.last ||= Date.now();
        await listen();
        return;
      }
      const raw = await read() || {};
      const wire = wireOnly(raw), head = raw.head || 0;
      const remote = {...D.unpack(wire),wire};
      await listen();
      if (!D.same(raw.world || null,account.world || null)) {
        account = {...account,world:raw.world || null};
        await save(account);
        displayWorld(account.world);
      }
      if (account.intent) {
        const intent = account.intent;
        const accepted = raw.receipts?.[account.device] === intent.id;
        if (accepted || head === intent.head-1) {
          if (!accepted) {
            if (stopped) return;
            await R.patch(await token(),intent.patch);
          }
          const done = await finish(account,intent,allowed);
          if (!done && !view.notice || head > intent.head) schedule(debounce);
          return;
        }
        account = {...account,intent:null};
        await save(account);
      }
      if (!account.ready && !account.choice) return;

      // 원고 읽는 동안에도 입력할 수 있으므로 쓰기 직전에 로컬 판을 다시 확인합니다.
      const latest = await ui.saved();
      if (!latest || stopped) return;
      const base = D.unpack(account.base);
      const {shared} = edition(latest,account,remote.data);
      const theirs = D.slice(remote.data,account.excluded,latest);
      const common = D.slice(base.data,account.excluded,latest);
      const revisions = new Set([...remote.revisions].filter(([id,rev]) => base.revisions.get(id) !== rev).map(([id]) => id));
      view.notice = account.ready ? activeChange(shared,theirs,remote.revisions,common,allowed) : null;
      if (view.notice) return;
      const wanted = account.choice === 'receive' ? theirs : account.choice === 'upload' ?
        D.combine(shared,onlyRemote(theirs,shared),shared) :
        S.merge(shared,theirs,S.manifest(common),{remoteRevisions:revisions,keepLocal:allowed?.id}).data;
      const held = D.split(remote.data,account.excluded,latest).privateData;
      const full = D.keepPrivateOrder(wanted,held,remote.data);
      const next = D.pack(full,wire,account.name);
      const patch = D.changes(wire,next);
      const sentWorld = account.worldQueue;
      const world = sentWorld ? {payload:sentWorld,updatedAt:D.timestamp,device:account.name} : raw.world || null;
      if (sentWorld) patch.world = world;
      const writes = Object.keys(patch).length > 0;
      const plan = {id:M.id(),before:content(shared),wire:D.pack(wanted,next,account.name),world,sentWorld,
        head:head+Number(writes),base:track({...D.unpack(next),wire:next},account,account.excluded),
        allowed:allowed && {id:allowed.id,revision:allowed.revision}};
      if (writes) {
        if (!allowed && Date.now() < due) { schedule(due-Date.now()); return; }
        plan.patch = {...patch,head:plan.head,['receipts/'+account.device]:plan.id};
        account = {...account,intent:plan};
        await save(account);
        if (stopped) return;
        try { await R.patch(await token(),plan.patch); }
        catch (error) {
          if (blocked(error) && (await read('head') || 0) !== head) { schedule(); return; }
          throw error;
        }
      }
      if (!await finish(account,plan,allowed) && !view.notice) schedule(debounce);
    }
    function onlyRemote(remote, local) {
      const ids = new Set([...local.works.map(row => row.id),...local.trash.filter(row => row.kind === 'work').map(row => row.item.id)]);
      const trash = new Set(local.trash.map(row => row.id));
      const memos = new Set([...local.memos,...local.trash.filter(row => row.kind === 'memo').map(row => row.item)].map(row => row.id));
      return {...remote,works:remote.works.filter(row => !ids.has(row.id)),memos:remote.memos.filter(row => !memos.has(row.id)),
        trash:remote.trash.filter(row => !trash.has(row.id))};
    }
    async function sync(allowed) {
      if (stopped || view.offline) return;
      if (working) { again = true; return working; }
      working = lock(async () => {
        view.error = '';
        paint();
        try { await run(allowed); }
        catch (error) {
          if (authLost(error)) {
            await F.store(sessionKey,null);
            await sessionFromDisk();
            channel?.postMessage('session');
            view.error = '로그인 기간이 끝났어요. 다시 로그인해 주세요.';
          } else {
            if (error instanceof TypeError || error.name === 'TimeoutError') view.offline = true;
            view.error = R.message(error);
          }
        }
      }).finally(() => {
        working = null;
        paint();
        if (again) { again = false; schedule(); }
      });
      return working;
    }
    async function auth(action, email, password) {
      if (view.busy) return;
      view.busy = true;
      paint();
      try {
        const result = await R.authenticate(action,email,password);
        if (!result) return;
        await lock(async () => {
          await F.store(sessionKey,result);
          stopped = false;
          view.offline = !navigator.onLine;
          await sessionFromDisk();
        });
        channel?.postMessage('session');
        await sync();
      } catch (error) { throw Error(R.message(error)); }
      finally { view.busy = false; paint(); }
    }
    async function logout() {
      stopped = true;
      stream?.close();
      clearTimeout(timer);
      await lock(async () => {
        await F.store(sessionKey,null);
        await sessionFromDisk();
      });
      channel?.postMessage('session');
    }
    async function change(update) {
      await lock(async () => {
        await sessionFromDisk();
        const account = view.session && await F.store(accountKey());
        if (!account) throw Error('연동 계정을 연결한 뒤 다시 시도해 주세요.');
        await save(await update(account));
        changed(ui.peek(),view.account);
      });
      paint();
      schedule();
    }
    async function exchangeAI(owner, patchFor) {
      return lock(async () => {
        await sessionFromDisk();
        if (stopped || view.session?.uid !== owner) return null;
        const head = await read('head') || 0;
        if (aiCache?.head !== head) aiCache = {head,remote:await read('ai') || {}};
        const {remote} = aiCache;
        const patch = patchFor(remote,view.account);
        if (Object.keys(patch).length) {
          try {
            await R.patch(await token(),{...patch,head:head+1,['receipts/ai-'+F.tab]:M.id()});
          } catch (error) {
            if (blocked(error) && (await read('head') || 0) !== head) return null;
            throw Error(R.message(error));
          }
          schedule();
        }
        return remote;
      });
    }
    const wake = () => { view.offline = !navigator.onLine; paint(); schedule(); };
    channel?.addEventListener('message',() => {
      void lock(sessionFromDisk).then(() => { stopped = !view.session; wake(); }).catch(() => {});
    });
    window.addEventListener('online',wake);
    window.addEventListener('offline',() => { view.offline = true; stream?.close(); paint(); });
    window.addEventListener('focus',wake);
    document.addEventListener('visibilitychange',() => { if (!document.hidden) wake(); });
    setInterval(wake,30000);
    void lock(sessionFromDisk).then(wake).catch(error => { view.error = R.message(error); paint(); });
    return {view,touch,wake,auth,logout,exchangeAI,
      choose:choice => change(async account => {
        const source = await ui.saved();
        if (!source) throw Error('현재 원고를 저장한 뒤 다시 시도해 주세요.');
        await F.store('cloud-backup',JSON.stringify(source));
        return {...account,choice};
      }),
      toggle:id => change(account => ({...account,excluded:account.excluded.includes(id) ?
        account.excluded.filter(row => row !== id) : [...account.excluded,id]})),
      name:name => change(account => ({...account,name})),
      world:payload => change(account => ({...account,worldQueue:payload})),
      review:async () => {
        const allowed = view.notice;
        if (working) await working;
        if (allowed) await sync(allowed);
      },
      label:() => !view.session ? '로그인 필요' : view.offline ? '오프라인 — '+view.pending+'개 대기' :
        view.notice ? '다른 판이 있어요' : view.error ? '연동 확인 필요' :
        !view.account?.ready && !view.account?.choice ? '처음 연동 설정' :
        view.pending || view.account?.choice || view.account?.intent ? '올리는 중' : view.last ?
          '연동됨 ✓ '+(Date.now()-view.last < 60000 ? '방금' : Math.floor((Date.now()-view.last)/60000)+'분 전') : '연결 중…'
    };
  }
  root.NovelCloud = {start};
})(globalThis);
