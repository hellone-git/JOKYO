import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import test from 'node:test';
import {ACTIVITY_STAGES} from '../activity-stages.js';

const dist = new URL('../',import.meta.url);

test('forty independently numbered activities reference accessible photos and finite landmarks', async () => {
  const pictures = new Set();
  for (const kind of ['ear','nail','hair','pimple']) {
    const levels = ACTIVITY_STAGES[kind];
    assert.deepEqual(levels.map(stage => stage.id),[1,2,3,4,5,6,7,8,9,10]);
    for (const stage of levels) {
      assert.equal(stage.kind,kind);
      assert.ok(stage.name.trim());
      assert.ok(stage.targets.length);
      for (const target of stage.targets) {
        assert.ok(target.x > 0 && target.x < 1, kind+' '+stage.id+' horizontal target position');
        assert.ok(target.y > 0 && target.y < 1, kind+' '+stage.id+' vertical target position');
        if (kind === 'pimple') continue;
        assert.ok(target.w > 0 && target.h > 0);
        const norm = Math.hypot(target.dirX,target.dirY);
        assert.ok(Math.abs(norm - 1) < .03,kind+' '+stage.id+' pull direction');
      }
      assert.ok(stage.image,kind+' '+stage.id+' needs a photo');
      pictures.add(stage.image);
      if (stage.thumb) pictures.add(stage.thumb);
    }
  }
  for (const photo of pictures) {
    await access(new URL(photo,dist));
    const bytes = await readFile(new URL(photo,dist));
    assert.ok(bytes.length > 32,photo+' is a packaged asset');
  }
  const whiteheads=ACTIVITY_STAGES.pimple;
  assert.deepEqual(whiteheads.map(stage=>stage.targets.length),[1,2,3,4,5,6,7,8,9,10]);
  assert.equal(new Set(whiteheads.map(s=>s.image)).size,10,'every portrait is independently selectable');
});

test('ear levels alternate wax consistency and direct each pull into the open canal', () => {
  assert.equal(ACTIVITY_STAGES.ear[0].targets.length,5);
  for (const stage of ACTIVITY_STAGES.ear) {
    const consistency=stage.id % 2 ? 'dry' : 'wet';
    assert.equal(stage.wax, consistency);
    for (const target of stage.targets) {
      assert.equal(target.material,consistency);
      const toCenterX=.5-target.x, toCenterY=.5-target.y;
      assert.ok(toCenterX*target.dirX+toCenterY*target.dirY>0,
        stage.name+' removal must lead away from '+target.wall);
    }
  }
});

test('nail stages have removable covers and hair stages mix shapes, gauge and pigment', () => {
  const materials = new Set(ACTIVITY_STAGES.nail.flatMap(s=>s.targets.map(t=>t.material)));
  for (const required of ['straight','spread','fluff','grime','hangnail']) assert.ok(materials.has(required));
  for (const id of [7,9]) {
    const stage = ACTIVITY_STAGES.nail.find(s=>s.id===id);
    assert.ok(stage.targets.some(target=>target.coveredBy===0));
    assert.equal(stage.targets[0].coveredBy,undefined);
  }
  const hairs=ACTIVITY_STAGES.hair.flatMap(s=>s.targets);
  assert.ok(hairs.some(t=>t.shape==='curly'));
  assert.ok(hairs.some(t=>t.material==='white'));
  assert.ok(Math.max(...hairs.map(t=>t.w))>=Math.min(...hairs.map(t=>t.w))*1.5);
  const quantities=ACTIVITY_STAGES.hair.map(s=>s.targets.length);
  assert.deepEqual(quantities,[1,2,3,4,5,6,7,8,9,10]);
});
