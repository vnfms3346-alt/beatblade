(function (root) {
  'use strict';
  const base = '../스토리보드_편집기/';
  const list = value => Array.isArray(value) ? value : [];
  const first = (...values) => values.find(v => typeof v === 'string' && v.trim()) || '';
  const unique = values => [...new Set(values.filter(Boolean))];
  function secretFields(fields, native = {}) {
    const text = first(fields.secret,fields['비밀'],native.ending === 'hidden' ? native.body : '');
    const keywords = unique(list(fields.secretKeywords)).filter(value => typeof value === 'string' && value.trim());
    return text || keywords.length ? {text,keywords,reveal:first(fields.reveal,native.ending === 'hidden' ? '숨은 엔딩' : '')} : undefined;
  }
  const label = (name, variant) => variant.startsWith(name + '_') ? variant.replaceAll('_', ' ') : name + ' ' + variant;
  const aliasesById = {
    nobnyangi: ['서브나'], hawk: ['케이트호크'], gahui: ['가희 현대판'],
    gahui_sapa: ['가희 사파판'], damiro: ['다미로 일반판', '다미로 표준판'],
    damiro_bunny: ['다미로 바니판'], damiro_tools: ['다미로 공구판'],
    marjana: ['마르자나 일반판'], marna: ['마르자나 현대판']
  };
  function normalize(raw, assets, exists = () => true) {
    if (!Array.isArray(raw?.characters) || !Array.isArray(raw?.events)) throw Error('스토리보드 데이터 형식을 확인해 주세요.');
    const artwork = new Map();
    for (const row of list(assets?.rows)) {
      for (const key of unique([row.person, row.key])) {
        if (!artwork.has(key)) artwork.set(key, []);
        artwork.get(key).push(row.path);
      }
    }
    const paths = values => unique(values).filter(value =>
      typeof value === 'string' && !/^(?:[a-z]+:|[/\\])/i.test(value) && exists(value)).slice(0, 3);
    const names = new Map(raw.characters.map(c => [c.id, c.name]));
    const people = raw.characters.map(c => {
      const f = c.catalog?.fields || {};
      const variant = c.variant || '';
      const alternate = variant && variant.length < 35 && !variant.includes(' 바탕') ? label(c.name, variant) : '';
      const plainVariant = variant && variant.length > 2 && !variant.includes(' ') && !/판$/.test(variant) ? variant : '';
      const aliases = unique([c.name, alternate, alternate && alternate.replaceAll(' ', '_'), variant.includes('_') ? variant : '',
        plainVariant, ...list(c.aliases), ...list(f.aliases), ...list(aliasesById[c.id])]).filter(x => typeof x === 'string');
      if (!aliases.some(x => x !== c.name) && raw.characters.some(p => p.id !== c.id && p.name === c.name) && variant) {
        aliases.push(label(c.name, variant));
      }
      const relations = list(f.relations).map(r =>
        [names.get(r.person) || r.person, r.name, r.description].filter(Boolean).join(' · '));
      return { key: 'person:' + c.id, id: c.id, kind: 'person', name: c.name, variant, aliases,
        label: alternate || c.name, roles: list(c.roles), summary: first(f.subtitle, c.notes?.split('\n')[0], c.personality, f.origin),
        appearance: [f.features, f.hairColor && '머리 ' + f.hairColor, f.eyeColor && '눈동자 ' + f.eyeColor,
          f.eyeShape, f.species].filter(x => typeof x === 'string' && x).join(' · '),
        personality: first(c.personality, f.personality) , speech: first(f.speechStyle, f.speech),
        voices: unique([...list(c.voice), ...list(f.voice), ...list(f.voiceExamples), ...list(f.speech).map(row => row.text)]),
        facts:{species:first(f.species),age:String(f.actualAge ?? f.age ?? ''),apparentAge:String(f.apparentAge ?? f.humanAge ?? ''),
          job:first(f.occupation,f.position,f.job),originCountry:first(f.originCountry),politeness:first(f.politeness),
          firstPerson:first(f.firstPerson,f.pronoun),speechEnding:first(f.speechEnding,f.endingHabit)},
        secret:secretFields(f),
        relations, country: c.country || f.originCountry || '',
        images: paths([c.sourcePortraitOverride, c.portrait, c.sourcePortrait,
          ...list(artwork.get(c.artKey)), ...list(artwork.get(c.id)), ...list(f.images).map(item => item.path)]) };
    });
    const catalog = raw.catalog?.entries || {};
    function entry(x, kind) {
      const f = x.catalog?.fields || {};
      const n = x.catalog?.native || {};
      return { key: kind + ':' + x.id, id: x.id, kind, name: x.name, label: x.name, country: f.country || '',
        aliases: unique([x.name, ...list(x.aliases), ...list(f.aliases)]).filter(value => typeof value === 'string'),
        summary: first(f.summary, f.description, n.body, n.description, f.notes),
        secret:secretFields(f,n),
        detail: unique([f.kind, f.mapPosition, f.people, f.ruler, f.rift]).filter(v => typeof v === 'string'),
        images: paths([f.map, f.image, f.portrait]) };
    }
    const regions = list(catalog.countries).map(x => entry(x, 'country'));
    const places = [...list(raw.towns), ...list(catalog.places)].map(x => entry(x, 'place'));
    for (const town of list(raw.towns)) {
      const country = town.catalog?.fields?.country || town.id;
      for (const b of list(town.buildings)) {
        places.push(entry({id: town.id + '/' + b.id, name: b.name, catalog: {fields: {country}}}, 'place'));
      }
    }
    const existing = new Set([...regions, ...places].map(x => x.name));
    const terms = ['lore', 'items', 'skills', 'codes', 'enemies'].flatMap(k =>
      list(catalog[k]).filter(x => !existing.has(x.name)).map(x => entry(x, 'term:' + k)));
    const entries = [...new Map([...people, ...regions, ...places, ...terms].map(x => [x.key, x])).values()];
    const byLocation = (id, kind) => entries.find(x => x.kind === kind && x.id === id)?.name;
    const slots = {Dawn:'새벽', Morning:'아침', Afternoon:'낮', Evening:'저녁', Night:'밤'};
    const events = raw.events.map(e => {
      const rows = list(e.scenes);
      const cast = unique([...list(e.cast).map(x => x.id), ...rows.map(x => x.speaker).filter(x => names.has(x))]);
      const location = e.location || {};
      const time = e.time || {};
      const prose = rows.filter(x => x.text && ['narration', 'dialogue', 'end'].includes(x.type)).map(x =>
        x.type === 'dialogue' ? '「' + x.text.replace(/^「|」$/g, '') + '」' : x.text).join('\n\n');
      return { id: e.id, title: e.title || e.id, summary: e.summary || '', cast,
        pov: list(e.cast).find(x => x.role === '주인공')?.id || '',
        place: byLocation(location.town + '/' + location.node, 'place') ||
          byLocation(location.town, 'place') || byLocation(location.country, 'country') || location.node || '',
        time: {year: time.year || '', season: time.season || '', day: time.dayStart || '',
          dayEnd: time.dayEnd || '', slot: slots[time.slot] || time.slot || ''},
        tags: list(e.tags), text: prose || e.summary || '' };
    });
    return { entries, events };
  }

  const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const particles = /^(?:에게서는|으로부터|이라고|이라는|이었다|입니다|이라서|이라도|이든|든지|만큼|커녕|한테|에게|께서|에서|으로|처럼|하고|이라|이며|이다|까지|부터|조차|마저|이랑|보다|께|만|도|과|와|가|이|은|는|을|를|의|에|로|랑){1,3}(?![A-Za-z0-9_가-힣])/u;
  // 같은 이름의 여러 판은 한 밑줄에 모으고, 긴 이름을 먼저 찾습니다.
  function index(data) {
    const byKey = new Map(data.entries.map(x => [x.key, x]));
    const people = data.entries.filter(x => x.kind === 'person');
    const names = new Map();
    for (const item of data.entries) for (const alias of item.aliases) {
      if (!names.has(alias)) names.set(alias, []);
      names.get(alias).push(item.key);
    }
    const sorted = [...names.keys()].sort((a, b) => b.length - a.length);
    const pattern = sorted.length ? new RegExp(sorted.map(escapeRegex).join('|'), 'gu') : null;
    function matches(text) {
      if (!pattern) return [];
      return [...text.matchAll(pattern)].flatMap(match => {
        const name = match[0];
        const from = match.index;
        const before = text[from - 1] || '';
        const after = text.slice(from + name.length);
        if (/[A-Za-z0-9_가-힣]/.test(before) || (/[A-Za-z0-9_가-힣]/.test(after[0] || '') && !particles.test(after))) return [];
        return [{ from, to: from + name.length, name, keys: names.get(name) }];
      });
    }
    function complete(prefix) {
      if ([...prefix].length < 2) return [];
      const lower = prefix.toLocaleLowerCase();
      return data.entries.flatMap(item => {
        const alias = item.aliases.find(x => x.toLocaleLowerCase().startsWith(lower));
        return alias ? [{item, alias}] : [];
      }).sort((a,b) => Number(b.alias === prefix) - Number(a.alias === prefix) ||
        Number(b.item.kind === 'person') - Number(a.item.kind === 'person') || a.alias.length - b.alias.length);
    }
    return { byKey, people, matches, complete };
  }
  const thumb = value => typeof value === 'string' && value.length <= 42000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
  const imageURL = value => thumb(value) ? value : base + value.split('/').map(encodeURIComponent).join('/');
  function cloudSettings(data) {
    const pick = (row, names) => Object.fromEntries(names.split(' ').map(name => [name,
      typeof row[name] === 'string' ? row[name] : '']));
    const strings = row => list(row).filter(value => typeof value === 'string');
    return {
      entries:list(data.entries).map(row => ({
        ...pick(row,'key id kind name variant label summary appearance personality speech country'),
        aliases:strings(row.aliases),roles:strings(row.roles),voices:strings(row.voices),
        relations:strings(row.relations),detail:strings(row.detail),
        facts:pick(row.facts || {},'species age apparentAge job originCountry politeness firstPerson speechEnding'),
        ...(row.secret ? {secret:{...pick(row.secret,'text reveal'),keywords:strings(row.secret.keywords)}} : {}),
        images:row.kind === 'person' ? list(row.images).filter(thumb).slice(0,1) : []
      })),
      events:list(data.events).map(row => ({
        ...pick(row,'id title summary pov place text'),cast:strings(row.cast),tags:strings(row.tags),
        time:Object.fromEntries(['year','season','day','dayEnd','slot'].map(field => [field,String(row.time?.[field] ?? '')]))
      }))
    };
  }
  async function thumbnail(path, preview) {
    const img = new Image();
    img.src = preview || imageURL(path);
    await img.decode();
    const ratio = Math.min(1,160/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(img.naturalWidth*ratio));
    canvas.height = Math.max(1,Math.round(img.naturalHeight*ratio));
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#e7ded8';
    pen.fillRect(0,0,canvas.width,canvas.height);
    pen.drawImage(img,0,0,canvas.width,canvas.height);
    const encoded = canvas.toDataURL('image/jpeg',.7);
    return thumb(encoded) ? encoded : null;
  }
  root.NovelWorld = { normalize, index, imageURL, base, cloudSettings, thumbnail };
})(globalThis);
