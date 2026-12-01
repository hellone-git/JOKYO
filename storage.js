import {ACTIVITY_STAGES} from './activity-stages.js';

// Progress and the fragments it releases share one transaction. A revision on
// every stage prevents an older tab from replaying a different peel of that run.
const DATABASE = 'jokyo-game';
const BACKUP_KEY = 'jokyo-local-save-v1';
const BACKEND_KEY = 'jokyo-save-backend';
const TABLES = ['stages', 'pieces', 'meta'];

function copy(value) {
  return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}
function newRunId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, n => n.toString(36)).join('-');
}
function stale() {
  const error = new Error('別のタブで同じステージの進行が更新されました。保存済みの状態を読み込みました。');
  error.name = 'SaveConflict';
  return error;
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function finished(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error('保存を中断しました。'));
  });
}

async function indexedBackend() {
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => {
    for (const name of TABLES) {
      if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    }
  };
  const db = await requestResult(request);
  db.onversionchange = () => db.close();
  return {
    type: 'indexedDB',
    async read() {
      const tx = db.transaction(TABLES, 'readonly');
      const done = finished(tx);
      const results = TABLES.map(name => requestResult(tx.objectStore(name).getAll()));
      const [stages, pieces, meta] = await Promise.all([...results, done]);
      return {stages, pieces, meta};
    },
    async apply(op) {
      const names = op.type === 'play' ? ['stages', 'pieces']
        : op.type === 'start' ? ['stages', 'meta']
        : op.type === 'drawer' || op.type === 'clear' ? ['pieces'] : ['meta'];
      const tx = db.transaction(names, 'readwrite');
      const done = finished(tx);
      const access = {
        get: (name, key) => requestResult(tx.objectStore(name).get(key)),
        put: (name, key, value) => tx.objectStore(name).put(value, key),
        del: (name, key) => tx.objectStore(name).delete(key),
        clear: name => tx.objectStore(name).clear()
      };
      try {
        await applyOperation(access, op);
        await done;
      } catch (error) {
        try { tx.abort(); } catch { /* The failed request may already have aborted it. */ }
        await done.catch(() => {});
        throw error;
      }
    }
  };
}

function fallbackBackend(storage) {
  function readDoc() {
    const value = storage.getItem(BACKUP_KEY);
    if (!value) return {version:1, stages:{}, pieces:{}, meta:{}};
    const doc = JSON.parse(value);
    if (doc.version !== 1 || !doc.stages || !doc.pieces || !doc.meta) {
      throw new Error('この保存データの形式を読み込めません。');
    }
    return doc;
  }
  return {
    type: 'localStorage',
    async read() {
      const doc = readDoc();
      return {stages:Object.values(doc.stages), pieces:Object.values(doc.pieces), meta:Object.values(doc.meta)};
    },
    async apply(op) {
      const write = async () => {
        const doc = readDoc();
        await applyOperation({
          get:(name,key) => doc[name][key],
          put:(name,key,value) => { doc[name][key] = value; },
          del:(name,key) => { delete doc[name][key]; },
          clear:name => { doc[name] = {}; }
        }, op);
        storage.setItem(BACKUP_KEY, JSON.stringify(doc));
      };
      if (globalThis.navigator?.locks) return navigator.locks.request(BACKUP_KEY, write);
      return write();
    }
  };
}

function lastStageKey(stageId) {
  return typeof stageId === 'number' ? 'last' : 'last:' + stageId.split('-')[0];
}

async function applyOperation(tx, op) {
  if (op.type === 'start' || op.type === 'play') {
    const stage = await tx.get('stages', op.stageId);
    if ((stage?.run || null) !== op.expectedRun || (stage?.rev || 0) !== op.from) throw stale();
    const claimed = new Set(op.type === 'start' ? [] : stage.claimed);
    for (const piece of op.added || []) {
      if (claimed.has(piece.id)) continue;
      claimed.add(piece.id);
      tx.put('pieces', piece.id, piece);
    }
    tx.put('stages', op.stageId, {
      id:op.stageId, run:op.run, rev:op.to, snapshot:op.snapshot, claimed:[...claimed]
    });
    if (op.type === 'start') {
      const key = lastStageKey(op.stageId);
      tx.put('meta', key, {key, value:op.stageId});
    }
    return;
  }
  if (op.type === 'drawer') {
    for (const id of op.removed) tx.del('pieces', id);
    const updates = await Promise.all(op.changed.map(async entry => {
      const current = await tx.get('pieces', entry.id);
      return current ? {...current, ...entry} : null;
    }));
    for (const piece of updates) if (piece) tx.put('pieces', piece.id, piece);
  } else if (op.type === 'clear') {
    tx.clear('pieces');
  } else {
    tx.put('meta', op.key, {key:op.key, value:op.value});
  }
}

function fragmentId(run, fragment) {
  if (fragment.id != null) return run + '/' + fragment.id;
  // Distinct pieces in one run contain disjoint original mesh triangles. The
  // least triangle provides a short identifier independent of traversal order.
  let first = '';
  for (const triangle of fragment.triangles || []) {
    const coordinates = triangle.flat();
    if (coordinates.length !== 6 || !coordinates.every(Number.isFinite)) continue;
    const points = [0, 2, 4].map(k =>
      Math.round(coordinates[k] * 1000000) + ',' + Math.round(coordinates[k + 1] * 1000000));
    const key = points.sort().join(';');
    if (first === '' || key < first) first = key;
  }
  if (!first) throw new Error('収集した破片の輪郭を記録できません。');
  return run + '/' + first;
}

export async function openStore({onError, onConflict} = {}) {
  let backend;
  // Once local fallback has a save, keep using that save across subsequent
  // opens. Starting a new IndexedDB on the next launch would hide old pieces.
  let fallbackStorage;
  try { fallbackStorage = globalThis.localStorage; } catch { /* Disabled by the browser. */ }
  let previousFallback = false;
  let previousIndexed = false;
  try {
    previousFallback = Boolean(fallbackStorage?.getItem(BACKUP_KEY));
    previousIndexed = fallbackStorage?.getItem(BACKEND_KEY) === 'indexedDB';
  } catch { /* Disabled. */ }
  if (previousFallback) backend = fallbackBackend(fallbackStorage);
  else {
    try { backend = await indexedBackend(); }
    catch (error) {
      // Do not fork an existing IndexedDB save into an empty local fallback
      // when that database is only temporarily unavailable.
      if (previousIndexed || !fallbackStorage || error?.name === 'VersionError') throw error;
      const probe = BACKUP_KEY + '-check';
      fallbackStorage.setItem(probe, '1');
      fallbackStorage.removeItem(probe);
      backend = fallbackBackend(fallbackStorage);
    }
  }

  const state = {tutorials:{}, plays:{}, runs:{}, lastStage:null, lastActivity:{}, pieces:[]};
  const revisions = new Map();
  const knownClaims = new Map();
  const pending = [];
  let draining = null;
  let failure = null;

  function load({stages, pieces, meta}) {
    state.plays = {};
    state.runs = {};
    state.tutorials = {};
    state.lastStage = null;
    state.lastActivity = {};
    state.leftHanded = false;
    state.pieces = pieces;
    revisions.clear();
    knownClaims.clear();
    for (const stage of stages) {
      state.plays[stage.id] = stage.snapshot;
      state.runs[stage.id] = stage.run;
      revisions.set(stage.id, stage.rev);
      knownClaims.set(stage.id, new Set(stage.claimed || []));
    }
    for (const entry of meta) {
      if (entry.key === 'leftHanded') state.leftHanded = entry.value === true;
      if (entry.key === 'last') state.lastStage = entry.value;
      if (entry.key.startsWith('last:')) state.lastActivity[entry.key.slice(5)] = entry.value;
      if (entry.key.startsWith('intro:')) state.tutorials[entry.key.slice(6)] = true;
    }
  }
  load(await backend.read());
  if (backend.type === 'indexedDB') {
    try { fallbackStorage?.setItem(BACKEND_KEY, 'indexedDB'); } catch { /* IndexedDB remains authoritative. */ }
  }

  function notify(fn, error) {
    try { fn?.(error); } catch (notificationError) { console.error(notificationError); }
  }
  async function drain() {
    let conflict;
    while (pending.length) {
      const op = pending[0];
      try {
        // Remove before applying so only operations not yet in the database
        // transaction can be coalesced with a later animation frame.
        pending.shift();
        await backend.apply(op);
      } catch (error) {
        if (error.name === 'SaveConflict') {
          conflict = error;
        } else {
          failure = error;
          pending.unshift(op);
          notify(onError, error);
          return;
        }
      }
    }
    if (conflict) {
      const fresh = await backend.read();
      // Writes may have arrived while reading. Settle those before replacing
      // the optimistic state with an authoritative view.
      if (pending.length) {
        await drain();
        if (failure) return;
        load(await backend.read());
      } else load(fresh);
      notify(onConflict || onError, conflict);
    }
  }
  function kick() {
    if (!draining && !failure) {
      draining = drain().catch(error => { failure = error; notify(onError, error); })
        .finally(() => {
          draining = null;
          if (pending.length && !failure) kick();
        });
    }
  }
  function enqueue(op) {
    const previous = pending.at(-1);
    if (op.type === 'play' && previous?.type === 'play' &&
        previous.stageId === op.stageId && previous.run === op.run && previous.to === op.from) {
      previous.to = op.to;
      previous.snapshot = op.snapshot;
      previous.added.push(...op.added);
    } else pending.push(op);
    kick();
  }
  async function flush() {
    // Retain the exact failed transaction for a retry, e.g. after storage
    // pressure or a transient I/O error. No later operation may overtake it.
    if (!draining && failure && pending.length) failure = null;
    kick();
    while (draining) await draining;
    if (failure) throw failure;
  }

  function savePlay(stageId, snapshot, fragments = [], run = state.runs[stageId]) {
    if (!run || state.runs[stageId] !== run) return false;
    const from = revisions.get(stageId);
    const claimed = knownClaims.get(stageId);
    const added = [];
    for (const fragment of fragments) {
      const id = fragmentId(run, fragment);
      if (claimed.has(id)) continue;
      const piece = {...copy(fragment), id, stageId};
      claimed.add(id);
      added.push(piece);
    }
    const data = copy(snapshot);
    revisions.set(stageId, from + 1);
    state.plays[stageId] = data;
    if (added.length) state.pieces = state.pieces.concat(added);
    enqueue({type:'play', stageId, expectedRun:run, run,
      from, to:from+1, snapshot:data, added});
    return true;
  }

  // A fresh document has no fingers on screen. If its predecessor stopped
  // between detachment and release, move that suspended chip and the matching
  // mesh change into one idempotent stage transaction before exposing the save.
  function settlePending(stageId) {
    const current = state.plays[stageId];
    const pendingChip = current?.pendingChip;
    // Numbered activities can gain new targets between releases. Keep their
    // original indices and claims, including a piece still held at shutdown.
    const level = current?.level && stageId === current.kind + '-' + current.level
      ? ACTIVITY_STAGES[current.kind]?.find(stage => stage.id === current.level) : null;
    const count = level?.targets.length;
    const expand = !current?.done && Array.isArray(current?.collected) && current.collected.length < count;
    if (!pendingChip && !expand) return false;
    const settled = {...current};
    if (expand) {
      settled.collected = Array.from({length:count}, (_, i) => current.collected[i] === true);
      settled.progress = Array.from({length:count}, (_, i) => current.progress?.[i] ?? 0);
      if (current.chipped) settled.chipped = Array.from({length:count}, (_, i) => current.chipped[i] === true);
      if (!pendingChip) return savePlay(stageId, settled);
    }
    delete settled.pendingChip;
    settled.heldWhenSaved = false;
    if (typeof stageId === 'string' && Array.isArray(current.collected)) {
      const {kind, index, variant} = pendingChip.fragment;
      // A sheared ear flake still has an attached, playable remainder.
      if (kind !== 'ear' || variant !== 'chip') {
        settled.collected = [...settled.collected];
        settled.collected[index] = true;
        if (Array.isArray(current.progress)) {
          settled.progress = [...settled.progress];
          settled.progress[index] = 1;
        }
      }
      settled.done = settled.collected.every(Boolean);
    } else {
      settled.done = Array.isArray(settled.bonds) && settled.bonds.every(bond => bond < 0);
    }
    return savePlay(stageId, settled, [pendingChip.fragment]);
  }
  function rememberStage(stageId) {
    if (typeof stageId === 'number') state.lastStage = stageId;
    else state.lastActivity[stageId.split('-')[0]] = stageId;
  }
  let recovered = false;
  for (const id of revisions.keys()) {
    if (settlePending(id)) recovered = true;
  }
  if (recovered) await flush();
  return {
    state, mode:backend.type, flush,
    startStage(stageId, snapshot = null, runId = newRunId()) {
      settlePending(stageId);
      const expectedRun = state.runs[stageId] || null;
      const from = revisions.get(stageId) || 0;
      const data = copy(snapshot);
      revisions.set(stageId, from + 1);
      knownClaims.set(stageId, new Set());
      state.runs[stageId] = runId;
      state.plays[stageId] = data;
      rememberStage(stageId);
      enqueue({type:'start', stageId, expectedRun, from, to:from+1, run:runId, snapshot:data});
      return runId;
    },
    resumeStage(stageId) {
      settlePending(stageId);
      const run = state.runs[stageId];
      if (!run) return null;
      rememberStage(stageId);
      enqueue({type:'meta', key:lastStageKey(stageId), value:stageId});
      return run;
    },
    savePlay,
    setPieces(next) {
      const current = new Map(state.pieces.map(p => [p.id, p]));
      const preserved = [];
      const changed = [];
      for (const item of next) {
        const prior = current.get(item.id);
        if (!prior) continue;
        current.delete(item.id);
        const change = {id:item.id};
        for (const key of ['x','y','rotation','z']) {
          if (item[key] !== prior[key] && Number.isFinite(item[key])) change[key] = item[key];
        }
        if (Object.keys(change).length > 1) changed.push(change);
        preserved.push({...prior, ...change});
      }
      const removed = Array.from(current.keys());
      state.pieces = preserved;
      if (removed.length || changed.length) enqueue({type:'drawer', removed, changed});
    },
    clearPieces() {
      state.pieces = [];
      enqueue({type:'clear'});
    },
    setLeftHanded(enabled) {
      state.leftHanded = Boolean(enabled);
      enqueue({type:'meta', key:'leftHanded', value:state.leftHanded});
    },
    markTutorial(key) {
      if (state.tutorials[key]) return;
      state.tutorials[key] = true;
      enqueue({type:'meta', key:'intro:'+key, value:true});
    }
  };
}
