import assert from 'node:assert/strict';
import test from 'node:test';
import {openStore} from '../storage.js';
import {ACTIVITY_STAGES} from '../activity-stages.js';

const backupKey = 'jokyo-local-save-v1';

function legacySave() {
  // A v22 fallback save with one in-progress stage and one arranged fragment.
  const snapshot = {bonds:[1, 0, -1], heldWhenSaved:false, done:false};
  const piece = {id:'old/7', stageId:7, triangles:[[0,0,1,0,0,1]], x:212,y:157,z:3,rotation:0.23};
  return {
    snapshot, piece,
    document:{
      version:1,
      stages:{7:{id:7,run:'old',rev:4,snapshot,claimed:[piece.id]}},
      pieces:{[piece.id]:piece},
      meta:{last:{key:'last',value:7}, 'intro:scabFinger':{key:'intro:scabFinger',value:true}}
    }
  };
}

function useSavedDocument(t, savedDocument) {
  const records = new Map([[backupKey, JSON.stringify(savedDocument)]]);
  const localStorage = {
    getItem:key => records.get(key) ?? null,
    setItem:(key,value) => records.set(key, String(value)),
    removeItem:key => records.delete(key)
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:localStorage});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
}

test('old scab progress and drawer placement survive four independent activity runs, restarts and collection', async t => {
  const old = legacySave();
  useSavedDocument(t, old.document);

  const store = await openStore();
  const kinds = ['ear','nail','hair','pimple'];
  const stages = new Map();
  for (const [index,kind] of kinds.entries()) {
    const run = store.startStage(kind, null, kind+'-first');
    const snapshot = {kind, done:false, collected:[true,false], progress:[1,index/4]};
    const item = {id:'0',kind,index:0};
    store.savePlay(kind,snapshot,[item],run);
    store.savePlay(kind,snapshot,[item],run);
    stages.set(kind, snapshot);
  }
  await store.flush();
  const resume = await openStore();
  for (const kind of kinds) {
    assert.equal(resume.resumeStage(kind), kind+'-first');
    assert.deepEqual(resume.state.plays[kind], stages.get(kind));
  }
  assert.equal(resume.state.lastStage,7, 'activity saves retain the most recently played scab stage');
  assert.deepEqual(resume.state.plays[7],old.snapshot);
  assert.deepEqual(resume.state.pieces.find(p => p.id === old.piece.id),old.piece);
  assert.equal(resume.state.pieces.length,5);
  assert.equal(resume.state.tutorials.scabFinger,true);

  resume.startStage('ear',null,'ear-second');
  const final = {kind:'ear', done:true, collected:[true,true], progress:[1,1]};
  assert.equal(resume.savePlay('ear',final,[],'ear-first'),false);
  resume.savePlay('ear',final,[{kind:'ear',id:'0',index:0}],'ear-second');
  await resume.flush();

  const reopened = await openStore();
  assert.deepEqual(reopened.state.plays.ear,final);
  assert.equal(reopened.state.pieces.length,6);
  assert.deepEqual(reopened.state.plays[7],old.snapshot);
  for (const kind of kinds.slice(1)) assert.deepEqual(reopened.state.plays[kind], stages.get(kind));

  // Simulate process termination between detaching the last hair and lifting the finger.
  const hanging = {kind:'hair', done:false, collected:[true,false], progress:[1,1],
    pendingChip:{fragment:{id:'1',kind:'hair',index:1}}};
  reopened.savePlay('hair',hanging,[],'hair-first');
  await reopened.flush();
  const recovered = await openStore();
  assert.equal(recovered.state.plays.hair.pendingChip,undefined);
  assert.deepEqual(recovered.state.plays.hair.collected,[true,true]);
  assert.equal(recovered.state.plays.hair.done,true);
  assert.equal(recovered.state.pieces.length,7);
  assert.equal((await openStore()).state.pieces.length,7);
  recovered.setPieces(recovered.state.pieces.filter(p => p.id !== 'hair-first/1'));
  recovered.savePlay('hair',recovered.state.plays.hair,[hanging.pendingChip.fragment],'hair-first');
  await recovered.flush();
  const afterDiscard = await openStore();
  assert.equal(afterDiscard.state.pieces.length,6);
  assert.equal(afterDiscard.state.pieces.some(p => p.id === 'hair-first/1'),false);
  assert.deepEqual(afterDiscard.state.pieces.find(p => p.id === old.piece.id),old.piece);

  // Each part of a split flake can be held across an interruption.
  const earRun = afterDiscard.startStage('ear',null,'ear-third');
  const chip = {kind:'ear',index:0,id:'ear-0-chip',variant:'chip'};
  const half = {kind:'ear',progress:[0],collected:[false],chipped:[true],done:false};
  afterDiscard.savePlay('ear',{...half,pendingChip:{fragment:chip}},[],earRun);
  await afterDiscard.flush();
  const chipped = await openStore();
  assert.deepEqual(chipped.state.plays.ear.collected,[false]);
  assert.deepEqual(chipped.state.plays.ear.chipped,[true]);
  assert.equal(chipped.state.plays.ear.done,false);
  assert.equal(chipped.state.plays.ear.pendingChip,undefined);
  const remainder = {kind:'ear',index:0,id:'ear-0-remainder',variant:'remainder'};
  chipped.savePlay('ear',{...half,progress:[1],pendingChip:{fragment:remainder}},[],earRun);
  await chipped.flush();
  const afterRemainder = await openStore();
  assert.equal(afterRemainder.state.plays.ear.done,true);
  assert.deepEqual(afterRemainder.state.plays.ear.collected,[true]);
  assert.deepEqual(afterRemainder.state.pieces.filter(p => p.id.startsWith(earRun+'/'))
    .map(p => p.variant).sort(), ['chip','remainder']);
  assert.equal((await openStore()).state.pieces.length,afterRemainder.state.pieces.length);
});

test('numbered activity runs coexist with v24 progress, pending fragments, and a v22 scab', async t => {
  const legacy = legacySave();
  for (const kind of ['ear','nail','hair','pimple']) {
    legacy.document.stages[kind] = {id:kind, run:'v24-'+kind, rev:3, claimed:[],
      snapshot:{kind, done:false, collected:[false], progress:[.42]}};
  }
  useSavedDocument(t, legacy.document);
  const store = await openStore();
  for (const kind of ['ear','nail','hair','pimple']) {
    for (let id=1; id<=10; id++) {
      const key=kind+'-'+id, run=store.startStage(key, null, 'new-'+key);
      const pending={id:kind+'-0',kind,index:0};
      const saved={kind,done:false,collected:[false,false],progress:[1,id/12],pendingChip:{fragment:pending}};
      store.savePlay(key,saved,[],run);
    }
    assert.equal(store.state.plays[kind].progress[0],.42);
  }
  await store.flush();
  const restored=await openStore();
  assert.equal(restored.state.lastStage,7);
  assert.deepEqual(restored.state.plays[7],legacy.snapshot);
  assert.equal(restored.state.pieces.length,41);
  for (const kind of ['ear','nail','hair','pimple']) {
    assert.deepEqual(restored.state.plays[kind],legacy.document.stages[kind].snapshot);
    for (let id=1; id<=10; id++) {
      const key=kind+'-'+id, stage=restored.state.plays[key];
      assert.equal(restored.resumeStage(key),'new-'+key);
      assert.deepEqual(stage.collected,[true,false]);
      assert.deepEqual(stage.progress,[1,id/12]);
      assert.equal(stage.pendingChip,undefined);
      assert.equal(stage.done,false);
      assert.equal(restored.state.pieces.filter(p => p.stageId === key).length,1);
    }
  }
  await restored.flush();
  assert.equal((await openStore()).state.pieces.length,41);
});

test('v25 completed wax remains complete and an interrupted last lift can still resume the added deposits', async t => {
  const {document:saved}=legacySave();
  const oldPiece={id:'finished-ear/ear-0',kind:'ear',level:1,index:0,stageId:'ear-1',
    material:'dry',x:41,y:83,rotation:.27,z:2};
  saved.pieces[oldPiece.id]=oldPiece;
  saved.stages['ear-1']={id:'ear-1',run:'finished-ear',rev:6,claimed:[oldPiece.id],
    snapshot:{kind:'ear',level:1,collected:[true],progress:[1],chipped:[false],done:true}};
  const fragment={id:'ear-0',kind:'ear',level:2,index:0,material:'wet'};
  saved.stages['ear-2']={id:'ear-2',run:'interrupted-ear',rev:4,claimed:[],
    snapshot:{kind:'ear',level:2,collected:[false],progress:[1],chipped:[false],done:false,
      pendingChip:{fragment}}};
  saved.stages['ear-3']={id:'ear-3',run:'partial',rev:7,claimed:['partial/ear-0'],
    snapshot:{kind:'ear',level:3,collected:[true,false],progress:[1,.43],chipped:[false,true],done:false}};
  useSavedDocument(t,saved);

  const store=await openStore();
  assert.equal(store.state.plays['ear-1'].done,true);
  const moved=store.state.plays['ear-3'], extra=ACTIVITY_STAGES.ear[2].targets.length-2;
  assert.ok(extra>0);
  assert.deepEqual(moved.collected,[true,false,...Array(extra).fill(false)]);
  assert.deepEqual(moved.chipped,[false,true,...Array(extra).fill(false)]);
  assert.deepEqual(moved.progress,[1,.43,...Array(extra).fill(0)]);
  const recovered=store.state.plays['ear-2'];
  assert.equal(recovered.pendingChip,undefined);
  assert.equal(recovered.done,false,'newly added targets remain available after interruption');
  assert.equal(recovered.collected[0],true);
  assert.deepEqual(store.state.pieces.find(p=>p.id===oldPiece.id),oldPiece);
  assert.equal(store.state.pieces.filter(p=>p.id==='interrupted-ear/ear-0').length,1);
  const reopened=await openStore();
  assert.equal(reopened.state.plays['ear-2'].done,false);
  assert.equal(reopened.state.pieces.length,store.state.pieces.length);
});
