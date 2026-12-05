import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {original,baseHeight,liftPitch,windingPitch,halfSpan,shortestFree,forceLimit} from '../src/stock.mjs';
import {suspend} from '../src/catenary.mjs';
import {mount,operate,reading,lengthOf} from '../src/rig.mjs';
import {plate,traceCsv,samples,width,height} from '../src/records.mjs';
import {save,reopen} from '../src/archive.mjs';
const adjusted=(...actions)=>actions.reduce(operate,mount('brack'));
const near=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} ≈ ${expected}`);
const winds=count=>Array(count).fill('wind');

test('stock | the two originals have the same span with distinct stock lengths',()=>{
  assert.equal(2*halfSpan,8);assert.equal(original('rill'),8.75);assert.equal(original('brack'),10);
});
test('stock | unknown or inherited names do not mount',()=>{
  for(const value of ['blank','constructor','toString']) assert.throws(()=>original(value),RangeError);
});
test('stock | equal anchor lift uses the physical half-unit pitch',()=>assert.deepEqual([baseHeight,liftPitch],[6,.5]));
test('stock | winding pitch has an unchanged lower free length stop',()=>assert.deepEqual([windingPitch,shortestFree],[.25,8.25]));
test('stock | load limit is independent of which stock was mounted',()=>assert.equal(forceLimit,7));

test('catenary | catenary parameter closes the exact free arc length',()=>{
  for(const length of [8.25,8.75,9.5,10]){
    const curve=suspend(length,6);near(8*Math.sinh(4/curve.a)/(4/curve.a),length,1e-12);
  }
});
test('catenary | actual minimum is at the central continuous station',()=>{
  const curve=suspend(10,6);near(curve.minimum,3.345624909);near(curve.at(0),curve.minimum);
  near(curve.at(-.125),curve.at(.125));assert.ok(curve.at(.125)>curve.minimum);
});
test('catenary | both wire ends coincide with their real supports',()=>{
  const curve=suspend(8.75,6);near(curve.at(-4),6);near(curve.at(4),6);
});
test('catenary | both anchor force components come from the free cable',()=>{
  const curve=suspend(10,7);near(curve.a,3.382018765);near(curve.down,5);near(curve.anchorForce,6.036394,1e-6);
});
test('catenary | impossible spans or out of bounds readings are refused',()=>{
  assert.throws(()=>suspend(8,6));assert.throws(()=>suspend(NaN,6));assert.throws(()=>suspend(10,6).at(4.01));
});

test('rig | a nearly clear physical trace still fails before the third wind',()=>{
  const prior=adjusted('lift',...winds(2));near(reading(prior).minimum,4.244171224);
  assert.equal(reading(prior).approved,false);assert.equal(reading(operate(prior,'wind')).approved,true);
});
test('rig | going too short produces good clearance but actual overload',()=>{
  const run=reading(adjusted(...winds(6)));assert.ok(run.clearance>0);assert.equal(run.overloaded,true);assert.equal(run.approved,false);
});
test('rig | winch and common lift act on different physical variables',()=>{
  const initial=reading(mount('brack'));const high=reading(adjusted('lift'));const tight=reading(adjusted('wind'));
  assert.equal(initial.a,high.a);assert.equal(initial.length,high.length);near(high.minimum-initial.minimum,.5);
  assert.equal(initial.height,tight.height);assert.ok(tight.a>initial.a);
  assert.equal(tight.original-tight.length,tight.winds*windingPitch);
});
test('rig | actual lift only and actual winding only both pass',()=>{
  const high=reading(adjusted('lift','lift')),tight=reading(adjusted(...winds(5)));
  assert.equal(high.approved,true);assert.equal(tight.approved,true);assert.deepEqual([high.lift,high.winds,tight.lift,tight.winds],[2,0,0,5]);
});
test('rig | neither rail nor cord can move beyond its mechanical stop',()=>{
  assert.throws(()=>adjusted('lift','lift','lift'));assert.throws(()=>adjusted(...winds(8)));assert.equal(lengthOf(adjusted(...winds(7))),8.25);
});

test('records | old chord bytes coincide even when actual rig results disagree',()=>{
  const open=reading(mount('rill')),blocked=reading(mount('brack'));
  assert.equal(open.approved,true);assert.equal(blocked.approved,false);
  assert.deepEqual(plate(open,'old'),plate(blocked,'old'));assert.notDeepEqual(plate(open,'live'),plate(blocked,'live'));
});
test('records | live image puts the measured middle beneath the old chord',()=>{
  const run=reading(mount('brack')); const pixels=plate(run,'live');const offset=(Math.round(170-20*run.minimum)*width+80)*4;
  assert.deepEqual([...pixels.slice(offset,offset+4)],[255,214,141,255]);
});
test('records | actual support forces face opposite world directions',()=>{
  const rows=traceCsv(reading(adjusted('lift','lift'))).trim().split('\n').slice(1).map(row=>row.split(','));
  assert.equal(rows.length,33);assert.equal(Number(rows[0][2]),-Number(rows.at(-1)[2]));
  near(Number(rows[0][2]),3.382018765);assert.equal(rows[0][3],rows.at(-1)[3]);assert.equal(rows[16][2],'');
});
test('records | native surface and sample range have precise dimensions',()=>{
  assert.equal(plate(reading(mount('brack')),'live').length,width*height*4);assert.deepEqual([samples[0],samples[16],samples[32]],[-4,0,4]);
});
test('records | source trace distinguishes a half-step state and actual approval',()=>{
  const row=traceCsv(reading(adjusted('lift',...winds(3)))).split('\n')[17].split(',');
  assert.deepEqual(row.slice(4),['9.25','6.5','1','3','1']);
});

test('archive | restore the actual boundary state and keep winding once',()=>{
  const prior=adjusted('lift',...winds(2));const restored=reopen(save(prior));
  assert.deepEqual(prior,restored);assert.equal(reading(restored).approved,false);
  assert.deepEqual(operate(restored,'wind'),adjusted('lift',...winds(3)));
});
test('archive | restoring derived fields cannot fake an approval',()=>{
  const raw=JSON.parse(save(mount('brack')));Object.assign(raw,{approved:true,original:8.5,minimum:5});
  assert.equal(reading(reopen(JSON.stringify(raw))).approved,false);
});
test('archive | stale versions and wrong original IDs are rejected',()=>{
  assert.throws(()=>reopen(JSON.stringify({version:'v0',cord:'rill',actions:[]})));
  assert.throws(()=>reopen(JSON.stringify({version:'catenary-dock-v1',cord:'s',actions:[]})));
});
test('archive | over-wound or invalid instructions never reopen',()=>{
  for(const actions of [winds(8),['wipe']]) assert.throws(()=>reopen(JSON.stringify({version:'catenary-dock-v1',cord:'brack',actions})));
});
test('archive | taking a save does not mutate the action ledger',()=>{
  const run=adjusted('lift','wind');save(run);assert.deepEqual(run.actions,['lift','wind']);
});

const panel=readFileSync(new URL('../src/panel.mjs',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('panel | actual physical adjustment dispatches both supported operation controls',()=>{
  assert.match(panel,/\['lift','wind'\]/);assert.match(panel,/state=operate\(state,action\)/);
  assert.match(html,/id="lift"/);assert.match(html,/id="wind"/);
});
test('panel | opening a real file restores rig state and updates readings',()=>assert.match(panel,/state=reopen\(await file.text\(\)\);\s*render\(\);/));
test('panel | both old and actual PNG renders use state-derived buffers',()=>{
  assert.match(panel,/\['old','live'\]/);assert.match(panel,/draw\('native',reading\(state\),mode\)/);
});
test('panel | native canvas has the correct dimensions',()=>assert.match(html,/id="native" width="161" height="181"/));
test('panel | displayed approval uses full precision model classification',()=>assert.match(panel,/stamp\.dataset\.approved=String\(result\.approved\)/));
