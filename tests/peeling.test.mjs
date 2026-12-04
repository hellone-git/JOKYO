import test from 'node:test';
import assert from 'node:assert/strict';
import {PeelSheet} from '../physics.js';
import {openStore} from '../storage.js';

test('a short pull leaves distant bonds intact and resting does no peel work', () => {
  const width = 18, height = 12;
  const sheet = new PeelSheet({width, height, mask: new Uint8Array(width * height).fill(1)});
  const startX = .035, y = .5;
  assert.ok(sheet.grab(startX, y));
  const fragments = [];
  let x = startX;
  const pull = () => {
    x += .025;
    fragments.push(...sheet.move(x, y).fragments);
  };
  for (let i = 0; i < 40; i++) pull();
  const bonds = sheet.serialize().bonds;
  assert.ok(bonds.some(b => b === 0), 'the peel front has moved');
  assert.ok(sheet.triangles.filter(t => t.u > .85).every(t => t.bond > 0));
  assert.equal(fragments.length, 0);
  for (let i = 0; i < 20; i++) sheet.move(x, y);
  assert.deepEqual(sheet.serialize().bonds, bonds);
  for (let i = 0; i < 180 && !sheet.done; i++) pull();
  assert.equal(sheet.done, true);
  assert.equal(fragments.length, 1);
  assert.equal(fragments[0].triangles.length, sheet.total);
});

test('a closed grip keeps the last chip pending and a restart collects it exactly once', async t => {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });

  const store = await openStore();
  const run = store.startStage(1, null, 'held-chip');
  const fragment = {stageId: 1, triangles: [[0,0,1,0,1,1]], bounds: {u0:0,v0:0,u1:1,v1:1}, uvArea: .5};
  store.savePlay(1, {bonds: [-1], done: false, pendingChip: {fragment, anchor: {u:.8,v:.3}}}, [], run);
  await store.flush();
  assert.equal(store.state.pieces.length, 0);
  assert.equal(store.state.plays[1].done, false);
  const reopened = await openStore();
  assert.equal(reopened.state.pieces.length, 1);
  assert.deepEqual(reopened.state.pieces[0].triangles, fragment.triangles);
  assert.equal(reopened.state.plays[1].pendingChip, undefined);
  assert.equal(reopened.state.plays[1].done, true);
  assert.equal((await openStore()).state.pieces.length, 1);
});
