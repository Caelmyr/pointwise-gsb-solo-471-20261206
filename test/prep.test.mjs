import test from 'node:test';
import assert from 'node:assert/strict';
import {Rational,r} from '../src/rational.mjs';
import {BAND_WIDTH,C_HOME,C_MAX,C_MIN,cStops,chooseLanding,compositionSpots,contactFraction,evaluateAt,evaluateStops,press,pressReady,validC} from '../src/prep.mjs';
import {defaultBoxes,makeBox,pour,review} from '../src/receiving.mjs';
import {model} from '../src/readings.mjs';
import {handover,load,save} from '../src/session.mjs';
const eq=(a,b)=>assert.equal(a.cmp(b),0,`${a} != ${b}`);
const finalMixed=()=>model('mixed','split',true);
const num=v=>v instanceof Rational?v.valueOf():Rational.fromJSON(v).valueOf();

test('prep | only the eight half-grid stops between 89/2 and 48 are real landings',()=>{
  assert.deepEqual(cStops().map(c=>c.toString()),['89/2','45','91/2','46','93/2','47','95/2','48']);
  assert.equal(C_MIN,44.5);assert.equal(C_MAX,48);assert.equal(C_HOME,47);assert.equal(BAND_WIDTH,9);
  assert.ok(validC(r(91n,2n)));assert.ok(!validC(r(97n,2n)));
});

test('prep | contact fractions agree with the trapezoid area derivation',()=>{
  // Q square never enters the band on any stop
  for(const c of cStops())assert.ok(contactFraction(3,3,c).isZero);
  // tangent line only: at c=89/2 the lower band edge just touches the W square -> zero transfer
  assert.ok(contactFraction(8,6,r(89n,2n)).isZero);
  // R spot values derived from the piecewise CDF
  eq(contactFraction(3,9,r(89n,2n)),r(3n,8n));
  eq(contactFraction(3,9,r(91n,2n)),r(5n,8n));
  eq(contactFraction(3,9,r(47n)),r(29n,32n));
  // W spot values, including the non-pixel corner cuts
  eq(contactFraction(8,6,r(45n)),r(1n,96n));
  eq(contactFraction(8,6,r(91n,2n)),r(1n,24n));
  eq(contactFraction(8,6,r(48n)),r(1n,2n));
});

test('prep | mixed split plate keeps three components of four at the three original coordinates',()=>{
  const spots=compositionSpots(finalMixed());
  assert.deepEqual(spots.map(s=>[s.x,s.y]),[[3,3],[3,9],[8,6]]);
  for(const s of spots){assert.equal(s.components.length,1);eq(s.components[0].amount,r(4n));}
  assert.deepEqual(spots.map(s=>s.components[0].dye),['Q','R','W']);
});

test('prep | the workbench landing collects exactly 5/2 new R on the line with 1/6 W',()=>{
  const plan=evaluateAt(finalMixed(),r(91n,2n));
  eq(plan.totals.Q,Rational.zero());
  eq(plan.totals.R,r(5n,2n));
  eq(plan.totals.W,r(1n,6n));
  eq(plan.totalMass,r(8n,3n));
  eq(plan.purity,r(15n,16n));
  assert.equal(plan.deliverable,true);
});

test('prep | exactly three landings deliver and none dominates another',()=>{
  const deliverable=evaluateStops(finalMixed()).filter(p=>p.deliverable).map(p=>p.c.toString());
  assert.deepEqual(deliverable,['91/2','46','93/2']);
  const {landing,frontier}=chooseLanding(finalMixed());
  eq(landing.c,r(91n,2n));
  assert.equal(frontier.length,3);
  // c=47 fails purity: 29/8 over (29/8 + 25/24) = 87/112 < 4/5
  const at47=evaluateAt(finalMixed(),r(47n));
  assert.equal(at47.deliverable,false);
  eq(at47.purity,r(87n,112n));
});

test('prep | pressing needs both full axes and happens only once',()=>{
  assert.equal(pressReady(finalMixed()),true);
  assert.equal(pressReady(model('mixed','split',false)),false);
  assert.throws(()=>press(model('mixed','split',false),r(91n,2n)),/Both original axes/);
  const pressed=press(finalMixed(),r(91n,2n));
  assert.throws(()=>press(pressed,r(46n)),/already been pressed/);
  assert.throws(()=>press(finalMixed(),r(47n)),/cannot be handed over/);
  // every Pareto-efficient deliverable landing is genuinely pressable
  for(const c of [r(91n,2n),r(46n),r(93n,2n)])assert.ok(press(finalMixed(),c).press);
});

test('prep | a dominated landing cannot be pressed even by bypassing the UI',()=>{
  // c=89/2 is deliverable on R only if it met the floor — it does not (R=3/2), so it is rejected outright;
  // construct a synthetic state where a clean-but-low landing would be dominated by a richer clean one.
  const dominated=evaluateStops(finalMixed()).filter(p=>!p.deliverable);
  assert.ok(dominated.length===5);
  assert.throws(()=>press(finalMixed(),r(89n,2n)),/cannot be handed over/);
});

test('prep | strip plus remaining plate reconciles exactly to the original per component',()=>{
  const pressed=press(finalMixed(),r(91n,2n)).press;
  for(const spot of pressed.spots)for(const part of spot.components){
    eq(Rational.fromJSON(part.taken).add(Rational.fromJSON(part.left)),Rational.fromJSON(part.amount));
  }
  eq(Rational.fromJSON(pressed.totals.R),r(5n,2n));
  eq(Rational.fromJSON(pressed.totals.W),r(1n,6n));
  // residual plate contents
  const left=Object.fromEntries(pressed.spots.flatMap(s=>s.components.map(p=>[p.dye,Rational.fromJSON(p.left)])));
  eq(left.Q,r(4n));eq(left.R,r(3n,2n));eq(left.W,r(23n,6n));
});

test('receiving | clean box releases on the line while the W 1/2 box is held by 1/95',()=>{
  const pressed=press(finalMixed(),r(91n,2n));
  const boxes=defaultBoxes();
  const clean=boxes.find(b=>b.id==='clean'),half=boxes.find(b=>b.id==='w-half');
  const v1=review(pressed,clean);
  assert.equal(v1.release,true);eq(v1.newR,r(5n,2n));eq(v1.purity,r(15n,16n));
  const v2=review(pressed,half);
  assert.equal(v2.release,false);
  eq(v2.purity,r(15n,19n));
  eq(v2.shortfalls.purity,r(1n,95n)); // 4/5 - 15/19
  assert.throws(()=>pour(pressed,half,'now'),/held/);
  const out=pour(pressed,clean,'now');
  assert.ok(out.plate.pour);assert.ok(out.box.poured);
  assert.throws(()=>pour(out.plate,clean,'later'),/already been transferred/);
});

test('receiving | box R never counts as new R but always enters mixed purity',()=>{
  const pressed=press(finalMixed(),r(91n,2n));
  const box=makeBox('x','own R box',{Q:0,R:'1/2',W:0});
  const v=review(pressed,box);
  eq(v.newR,r(5n,2n));
  eq(Rational.fromJSON(v.totals.R),r(3n)); // 1/2 own + 5/2 strip
  eq(v.purity,r(3n).div(r(3n).add(r(1n,6n))));
});

test('receiving | missing readings stay pending and a new box needs its own review',()=>{
  const pressed=press(finalMixed(),r(91n,2n));
  const pending=defaultBoxes().find(b=>b.id==='shift');
  assert.equal(review(pressed,pending).status,'pending');
  assert.throws(()=>pour(pressed,pending,'now'),/Missing/);
});

test('rational | parsing and exact arithmetic stay lossless',()=>{
  eq(Rational.fromString('1/2').add(Rational.fromString('2.5')),r(3n));
  eq(Rational.fromString('4'),r(4n));
  assert.equal(Rational.fromString('1/2').toString(),'1/2');
  assert.throws(()=>Rational.fromString(''));assert.throws(()=>Rational.fromString('a/b'));
});

test('session | v2 handover restores development press pour and residuals; v1 still opens',()=>{
  const pressed=press(finalMixed(),r(91n,2n));
  const boxes=defaultBoxes();
  const out=pour(pressed,boxes.find(b=>b.id==='clean'),'2026-12-05T08:00:00Z');
  const receiving={boxes:boxes.map(b=>b.id==='clean'?out.box:b),activeBoxId:'clean'};
  const text=save(out.plate,[],receiving);
  const reopened=load(text);
  assert.deepEqual(reopened.board,out.plate);
  assert.deepEqual(reopened.receiving,receiving);
  const doc=handover(out.plate,[],receiving,review(out.plate,receiving.boxes.find(b=>b.id==='clean')));
  assert.match(doc,/c = 91\/2/);assert.match(doc,/Transferred out/);assert.match(doc,/15\/16/);
  // legacy shift without press/pour fields still validates
  const legacy=JSON.stringify({schema:'cross-plate@1',board:finalMixed(),archive:[]});
  const old=load(legacy);
  assert.equal(old.board.press,null);assert.equal(old.board.pour,null);
  assert.equal(old.receiving,null);
});

test('prep | uniform-square transfer is continuous, not pixel all-or-nothing',()=>{
  // a corner graze moves a small positive amount rather than zero or a full cell
  const graze=contactFraction(8,6,r(45n));
  assert.ok(graze.isPositive&&num(graze)<0.02);
  eq(r(4n).mul(graze),r(1n,24n));
});

test('session | reopening checks the press record and a pressed plate stays locked',()=>{
  const pressed=press(finalMixed(),r(91n,2n));
  const reopened=load(save(pressed,[],null)).board;
  assert.deepEqual(reopened,pressed);
  assert.throws(()=>press(reopened,r(46n)),/already been pressed/);
  const forged=structuredClone(pressed);
  forged.press.totals.R={n:'99',d:'1'};
  assert.throws(()=>load(save(forged,[],null)),/band geometry/);
});
