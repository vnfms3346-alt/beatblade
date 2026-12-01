(function (root) {
  'use strict';
  const M = root.NovelManuscript;
  const structure = {objective:'목표', conflict:'갈등', outcome:'결과', change:'바뀐 것'};
  const checklist = {goalChecked:'인물이 원하는 것이 드러나요', conflictChecked:'목표를 가로막는 것이 드러나요',
    resultChecked:'인물의 선택이나 행동에 결과가 남아요', changeChecked:'장면 전후 선택, 관계 또는 상황이 달라져요'};
  const habits = ['것이다','그리고'];
  const groups = {voice:'말투', facts:'설정 충돌', typo:'이름 오타', structure:'장면 구조', pace:'흐름',
    hook:'떡밥', secret:'비밀 공개', cast:'인물 비중', style:'문장'};
  const assistant = work => work?.assistant || {};
  const quote = /「([^」]*)」|“([^”]*)”|"([^"\n]*)"/gu;
  const suffix = /(?:에게|께서|에서|으로|이랑|에게서|처럼|이라|은|는|이|가|을|를|에|의|도|와|과)$/u;
  const species = /^(?:하이엘프|엘프|휴먼|인간|드워프|수인족?|마족|페르난인|드래곤|신족)$/u;
  const roles = /(?:직장인|숲 가드|가드|국왕|왕비|왕자|공주|길드장|대장장이|사제|기사|영주|선장|수호자|용병|단장|대장)/u;
  const relations = /(?:언니|누나|오빠|형|동생|아들|딸|아버지|어머니|부모|스승|제자|친구|연인|남편|아내|보호자)/u;
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  function register(line) {
    const talk = line.trim().replace(/[\s.!?。！？…」”]+$/gu,'');
    if (/(?:습니다|습니까|십니다|십시오|세요|요|옵니다|하오|이오|하시오)$/u.test(talk)) return '존댓말';
    if (/(?:하자|가자|보자|했어|왔어|갔어|있어|없어|않아|아니야|이야|잖아|거야|할래|갈래|거든|했니|하니|있니|했냐|있냐|없나|됐어|해라|마라|가라|봐라|주웠어|했지|있지|할까|갈까|할게|갈게|할걸|좋아|싫어|가자고|그만해|뭐야|맞아|갔냐|해|가|와)$/u.test(talk)) return '반말';
    return '';
  }
  function rule(person) {
    const explicit = person.facts?.politeness || person.speech?.match(/존댓말|반말/u)?.[0];
    if (explicit) return explicit;
    const examples = (person.voices || []).map(register).filter(Boolean);
    return examples.length && examples.every(x => x === examples[0]) ? examples[0] : '';
  }
  const short = value => value.trim().length > 64 ? value.trim().slice(0,64) + '…' : value.trim();
  function fingerprint(value) {
    let hash = 2166136261;
    for (let i=0;i<value.length;i++) hash = Math.imul(hash ^ value.charCodeAt(i),16777619);
    return (hash>>>0).toString(36);
  }
  function oneEdit(a,b) {
    if (a === b || Math.abs(a.length-b.length)>1) return false;
    if (a.length > b.length) [a,b] = [b,a];
    let i = 0;
    while (i<a.length && a[i]===b[i]) i++;
    return a.length===b.length ? a.slice(i+1)===b.slice(i+1) ||
      a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2) : a.slice(i)===b.slice(i+1);
  }
  function scoped(work, scope, sceneId, chapterId) {
    return M.ordered(work).filter(row => scope === 'work' ||
      (scope === 'chapter' ? row.chapter.id === chapterId : row.scene.id === sceneId));
  }
  function scenePeople(scene, world, hits) {
    const cast = new Set([scene.pov,...scene.cast].filter(Boolean).map(value =>
      world.byKey.get('person:'+value)?.id || world.people.find(person => person.aliases.includes(value))?.id));
    const person = hit => {
      const candidates = hit.keys.map(key => world.byKey.get(key)).filter(x => x.kind === 'person');
      return candidates.find(x => cast.has(x.id)) || candidates.find(x => x.roles.includes('주인공')) || candidates[0];
    };
    const named = hits.flatMap(hit => {
      const character = person(hit);
      return character ? [{...hit,character}] : [];
    });
    return {cast, named};
  }
  function speeches(scene, world, cast, named) {
    const text = scene.text;
    const eligible = [...cast].filter(Boolean);
    if (!eligible.length) eligible.push(...new Set(named.map(hit => hit.character.id)));
    const lines = [];
    let near = 0;
    for (const match of text.matchAll(quote)) {
      const from = match.index, to = from + match[0].length;
      const before = Math.max(text.lastIndexOf('\n',from-1)+1,from-60,0);
      const afterLine = text.indexOf('\n',to);
      const after = Math.min(afterLine < 0 ? text.length : afterLine,to+65);
      const nextQuote = text.slice(to,after).search(/[「“"]/u);
      while (near < named.length && named[near].from < before) near++;
      const candidates = new Map();
      for (let i=near; i<named.length && named[i].from < after; i++) {
        const hit = named[i];
        const lead = hit.to <= from ? text.slice(hit.to,from) : '';
        const trail = hit.from >= to && (nextQuote === -1 || hit.from-to < nextQuote) ? text.slice(to,hit.from) : null;
        if (/^\s*[:：]\s*$/u.test(lead) || /^(?:가|이|는|은)\s*(?:말|물|외|속삭|대답|중얼|소리|입을 열)[^「」“”]*$/u.test(lead) ||
            trail !== null && /^[\s,.]*$/u.test(trail) && /^(?:가|이|는|은)\s*(?:말|물|외|속삭|대답|중얼|소리|입을 열)/u.test(text.slice(hit.to,after))) {
          candidates.set(hit.character.id,hit.character);
        }
      }
      const character = candidates.size === 1 ? [...candidates.values()][0] :
        !candidates.size && eligible.length === 1 ? world.byKey.get('person:'+eligible[0]) : null;
      lines.push({line:match[1] ?? match[2] ?? match[3],from,to,character});
    }
    return lines;
  }
  function facts(text, hit, world, issue) {
    const p = hit.character, f = p.facts || {};
    const before = text.slice(Math.max(0,hit.from-35),hit.from);
    const after = text.slice(hit.to,hit.to+46);
    const tail = /^(?:은|는|이|가)\s+([^,.!?\n」]{1,32})/u.exec(after)?.[1] || '';
    const subject = before.match(/(?:^|\s)([가-힣]+)\s+$/u)?.[1] || '';
    const age = before.match(/(?:^|\s)(\d{1,4})(?:세|살)(?:인)?\s*$/u)?.[1] ||
      /^(?:현재\s*)?(\d{1,4})(?:세|살)(?=\s|[이였.,!?]|$)/u.exec(tail)?.[1];
    if (age && f.age && ![f.age,f.apparentAge].map(Number).includes(+age)) issue('age','나이',age+'세',f.age+'세');
    const race = species.test(subject) ? subject : species.exec(tail.match(/^([가-힣]+?)(?:이다|였다|입니다|인\s|[ .,!]|$)/u)?.[1] || '')?.[0];
    const raceName = value => value?.replace(/^인간$/u,'휴먼').replace(/^수인$/u,'수인족');
    if (race && f.species && raceName(race) !== raceName(f.species)) issue('species','종족',race,f.species);
    const country = world.byKey.get('country:'+p.country) || [...world.byKey.values()].find(x => x.kind === 'country' && x.name === p.country);
    const origin = before.match(/([가-힣]+)\s*출신(?:인|의)?\s*$/u)?.[1] ||
      /^([가-힣]+)\s*출신/u.exec(tail)?.[1];
    const originSetting = world.byKey.get('country:'+f.originCountry)?.name || f.originCountry || country?.name;
    if (origin && originSetting && [...world.byKey.values()].some(x => x.kind === 'country' && x.aliases.includes(origin)) &&
        !country?.aliases.includes(origin) && origin !== originSetting) issue('country','출신 나라',origin,originSetting);
    const job = new RegExp('^('+roles.source+')(?:이다|였다|입니다|인 |$|[.!?])','u').exec(tail)?.[1] ||
      new RegExp('(?:^|\\s)('+roles.source+')(?:인)?\\s+$','u').exec(before)?.[1];
    if (job && f.job && !f.job.includes(job)) issue('job','직책',job,f.job);
    const tie = new RegExp('^([가-힣_ ]+?)의\\s*('+relations.source+')(?:이다|였다|입니다|$|[.!?])','u').exec(tail);
    const known = tie && (p.relations || []).find(value => value.startsWith(tie[1].trim()+' · '));
    if (known && relations.test(known.split(' · ')[1] || '') && !known.split(' · ')[1].includes(tie[2])) {
      issue('relation','관계',tie[2],known.split(' · ')[1]);
    }
  }
  function analyze(work, rows, world) {
    const all = M.ordered(work), scopedIds = new Set(rows.map(row => row.scene.id));
    const issues = [], keys = new Set(), metrics = [], castStats = new Map();
    const sheet = assistant(work);
    const words = sheet.habits?.value || habits;
    const known = new Set([...world.byKey.values()].flatMap(x => x.aliases));
    const names = [...known].filter(x => /^[가-힣]{3,}$/u.test(x));
    const issue = (group, scene, subject, message, from = '', priority = 2) => {
      const id = JSON.stringify([group,scene?.id || '',fingerprint(subject)]);
      if (keys.has(id)) return;
      keys.add(id);
      issues.push({id,group,scene,message,from,priority,status:sheet.tasks?.[id]?.status || ''});
    };
    const secrets = [...world.byKey.values()].filter(x => x.secret?.text || x.secret?.keywords?.length);
    const sceneIndex = new Map(all.map((row,i) => [row.scene.id,i]));
    const revealTags = value => value.split(/[·,／/]/u).map(s => s.replace(/\s/gu,'')).filter(Boolean);
    const revealTimes = new Map(secrets.map(entry => {
      const tags = revealTags(entry.secret.reveal || '비밀 공개');
      const index = all.findIndex(({scene,chapter}) => [scene.title,chapter.title,...scene.tags].some(tag =>
        tags.some(t => tag.replace(/\s/gu,'').includes(t))));
      return [entry.key,index < 0 ? Infinity : index];
    }));
    for (const [index,{scene}] of all.entries()) {
      const active = scopedIds.has(scene.id), text = scene.text;
      const hits = world.matches(text);
      const {cast,named} = scenePeople(scene,world,hits);
      const lines = speeches(scene,world,cast,named);
      const size = M.count(text);
      const speech = lines.reduce((sum, line) => sum+M.count(line.line),0);
      const tension = Number(scene.tension) || 0;
      const present = new Set([...cast,...named.map(hit => hit.character.id),...lines.map(line => line.character?.id)].filter(Boolean));
      const changing = (scene.relationChanges || '').split(/[,，]/u).map(name => name.trim()).filter(Boolean);
      for (const id of present) {
        if (!castStats.has(id)) castStats.set(id,{person:world.byKey.get('person:'+id),all:[],shown:[],lines:0,speech:0,changes:0});
        const stat = castStats.get(id);
        stat.all.push(index);
        if (!active) continue;
        stat.shown.push(scene);
        stat.changes += Number(changing.some(value => value===id || stat.person?.aliases.includes(value)));
      }
      if (!active) continue;
      for (const {line,character,from} of lines) {
        if (!character) continue;
        const stat = castStats.get(character.id);
        stat.lines++;
        stat.speech += M.count(line);
        if (character.voices?.some(example => example.replace(/[^가-힣A-Za-z]/gu,'') === line.replace(/[^가-힣A-Za-z]/gu,''))) continue;
        const wanted = rule(character), actual = register(line);
        const firstPerson = character.facts?.firstPerson || character.speech?.match(/1인칭\s*[：:=]?\s*[「“"‘']?(저|나|소인|본인)(?=$|[\s」”"’'·,.])/u)?.[1];
        const used = /(?:^|\s)(저|나|소인|본인)(?:는|도|를|의|에게|한테|만|로)(?=\s|[,.!?]|$)|(?:^|\s)(제가|내가|제게|내게|제|내)(?=\s|[,.!?]|$)/u.exec(line);
        const first = used?.[1] || (used?.[2] ? (used[2].startsWith('제') ? '저' : '나') : '');
        const ending = character.facts?.speechEnding || '';
        const mismatches = [
          wanted && actual && wanted !== actual && wanted+' 인물의 '+actual,
          firstPerson && first && firstPerson !== first && '1인칭 「'+firstPerson+'」 규칙',
          ending && actual && !ending.split(/[·,／/]/u).some(term => term.trim() && line.trim().replace(/[.!?…\s]+$/gu,'').endsWith(term.trim())) && '지정한 말끝 「'+ending+'」',
          /말끝.{0,7}흐/u.test(character.speech || '') && line.length >= 26 && !/…|\.{2,}/u.test(line) && '말끝을 흐리는 습관'
        ].filter(Boolean);
        if (mismatches.length) issue('voice',scene,character.id+':'+line,character.name+' · '+mismatches.join(' / ')+' · 「'+short(line)+'」',from,4);
      }
      for (const hit of named) facts(text,hit,world,(kind,label,found,wanted) =>
        issue('facts',scene,hit.character.id+':'+kind+':'+found,hit.character.name+' '+label+' · 원고 「'+found+'」 / 설정 「'+wanted+'」',hit.from,5));
      for (const entry of secrets) {
        if (index >= revealTimes.get(entry.key)) continue;
        const {text:secret,keywords = [],reveal} = entry.secret;
        const exact = secret?.trim();
        const hints = keywords.length ? keywords : [...new Set(secret?.match(/영혼|창조물|환생|신분|납치|윤회|질투|배신|암살|혈통|봉인/gu) || [])];
        const compact = value => value.replace(/[\s.,!?「」“”·]/gu,'');
        const hitsHere = hints.filter(word => text.includes(word));
        if ((exact && compact(exact) && compact(text).includes(compact(exact))) || hitsHere.length >= (keywords.length ? 1 : 2)) {
          issue('secret',scene,entry.key,entry.name+' 관련 비밀이 일찍 드러나는지 확인하세요. 공개 시점 · '+(reveal || '비밀 공개'),'',6);
        }
      }
      if (!text.trim()) issue('structure',scene,'empty','본문이 비어 있어요.',0,5);
      for (const [field,label] of Object.entries(structure)) {
        if (!scene[field]?.trim()) issue('structure',scene,field,label+' 칸이 비어 있어요.','',3);
      }
      if (scene.objective?.trim() && scene.outcome?.trim() && scene.change?.trim() &&
          new Set([scene.objective.trim(),scene.outcome.trim(),scene.change.trim()]).size < 3) {
        issue('structure',scene,'stasis','목표·결과·바뀐 것이 겹쳐요. 장면 전후 달라진 점을 확인하세요.');
      }
      const positions = new Set(hits.map(hit => hit.from));
      for (const token of text.matchAll(/[가-힣]{3,}/gu)) {
        const raw = token[0];
        if (positions.has(token.index)) continue;
        const candidate = raw.replace(suffix,'');
        const name = !known.has(raw) && !known.has(candidate) && names.find(name =>
          [raw,candidate].some(value => value.length >= 3 && (name[0]===value[0] || name.slice(1)===value.slice(1)) && oneEdit(name,value)));
        if (name) issue('typo',scene,raw,'「'+raw+'」 → 「'+name+'」 표기를 확인하세요.',token.index);
      }
      const sentences = [...text.matchAll(/[^.!?。！？\n]+/gu)];
      for (const [i,sentence] of sentences.entries()) {
        if (M.count(sentence[0].trim()) >= 85) issue('style',scene,'long:'+sentence[0].trim(),'긴 문장 · '+short(sentence[0]),sentence.index);
        const terms = (sentence[0]+' '+(sentences[i+1]?.[0] || '')).match(/[가-힣A-Za-z]{2,}/gu) || [];
        const freq = new Map();
        for (const term of terms) {
          const word = term.length >= 4 ? term.replace(suffix,'') : term;
          freq.set(word,(freq.get(word) || 0)+1);
        }
        for (const [word,count] of freq) if (count >= 3) issue('style',scene,'repeat:'+word,'가까운 문장에 「'+word+'」 '+count+'회 반복',sentence.index);
      }
      for (const word of words) {
        const found = [...text.matchAll(new RegExp(escape(word),'gu'))];
        if (found.length >= 2) issue('style',scene,'habit:'+word,'버릇 낱말 「'+word+'」 '+found.length+'회',found[0].index);
      }
      metrics.push({scene,size,ratio:size ? Math.round(speech/size*100) : 0,tension});
    }
    const widths = all.map(({scene}) => M.count(scene.text)).filter(Boolean).sort((a,b) => a-b);
    const median = widths[Math.floor(widths.length/2)] || 0;
    for (const row of metrics) {
      const i = sceneIndex.get(row.scene.id);
      const prior = Number(all[i-1]?.scene.tension) || 0;
      const last = Number(all[i-2]?.scene.tension) || 0;
      if (row.size > Math.max(700,median*1.6) && row.tension > 0 && row.tension <= 2 || row.tension > 0 && row.tension <= 2 &&
          prior > 0 && prior <= 2 && last > 0 && last <= 2) issue('pace',row.scene,'slow','정체 의심 · 낮은 긴장도가 이어지거나 장면이 길어요.','',3);
      if (row.tension >= 4 && row.size > 0 && row.size < Math.max(180,median*0.45) ||
          prior && row.tension && Math.abs(row.tension-prior)>=3) issue('pace',row.scene,'fast','급한 전개 의심 · 분량이나 긴장도 변화 폭을 살펴보세요.','',3);
    }
    const hooks = Object.values(sheet.hooks || {}).filter(row => !row.deleted).map(hook => {
      const seed = sceneIndex.get(hook.seed), payoff = sceneIndex.get(hook.payoff);
      const linked = all.flatMap(({scene}) => {
        const term = hook.words.find(word => scene.text.includes(word));
        return term ? [{scene,from:scene.text.indexOf(term)}] : [];
      });
      const inScope = !rows.length || [hook.seed,hook.payoff,...linked.map(row => row.scene.id)].some(id => scopedIds.has(id)) || !hook.seed;
      if (inScope && hook.status === 'open' && (payoff !== undefined && payoff < all.length-1 || seed !== undefined && all.length-1-seed >= 4)) {
        issue('hook',all[payoff ?? seed]?.scene,hook.id,'「'+hook.title+'」의 회수가 예정 장면을 지났거나 네 장면 이상 열려 있어요.','',5);
      }
      if (hook.secret) for (const {scene,from} of linked) {
        if (scopedIds.has(scene.id) && sceneIndex.get(scene.id) < (payoff ?? Infinity)) {
          issue('secret',scene,hook.id,'비밀 떡밥 「'+hook.title+'」이 회수 장면보다 먼저 드러나는지 확인하세요.',from,6);
        }
      }
      return {...hook,linked,inScope};
    });
    const main = world.people.filter(p => p.roles.some(role => ['주인공','동료','연인 후보','주요 인물'].includes(role)));
    const cast = main.map(person => {
      const stat = castStats.get(person.id) || {person,all:[],shown:[],lines:0,speech:0,changes:0};
      const end = rows.length ? sceneIndex.get(rows.at(-1).scene.id) : -1;
      const last = stat.all.findLast(i => i <= end);
      const gap = end-(last ?? -1);
      const inWork = stat.all.length > 0 || person.roles.includes('주인공');
      if (inWork && gap >= 4) issue('cast',rows.at(-1)?.scene,person.id+':absent',person.name+' · '+gap+'장면째 미등장','',4);
      if (stat.shown.length >= 2 && !stat.changes) issue('cast',stat.shown.at(-1),person.id+':static',person.name+' · 관계 변화 메모가 없어요.','',2);
      return {...stat,last:all[last]?.scene,gap};
    }).sort((a,b) => b.shown.length-a.shown.length || b.lines-a.lines);
    return {issues,metrics,hooks,cast};
  }
  function todayTasks(report) {
    const seen = new Set();
    const sorted = report.issues.filter(row => !row.status).sort((a,b) => b.priority-a.priority);
    const unique = sorted.filter(row => {
      const key = row.group;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return [...new Set([...unique,...sorted])].slice(0,3);
  }
  root.NovelChecks = {structure,checklist,habits,groups,assistant,scoped,analyze,todayTasks};
})(globalThis);
