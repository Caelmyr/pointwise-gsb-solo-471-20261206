import test from 'node:test';
import assert from 'node:assert/strict';
import {materials,travel} from '../src/dyes.mjs';
import {act,allowed,spot} from '../src/bench.mjs';
import {mass,projection,stains} from '../src/spots.mjs';
import {forecast,model,read} from '../src/readings.mjs';
import {compare,frontPlate,stainPlate,width} from '../src/plate.mjs';
import {csv,load,replay,save} from '../src/session.mjs';
const same=(a,b)=>assert.deepEqual(a,b);
const unfold=(s,...keys)=>keys.reduce(act,s);
const step1=Array(4).fill('horizontal'),step2=Array(4).fill('vertical');
const at=(arr,x,y)=>arr.slice((y*width+x)*4,(y*width+x+1)*4);
const paper=[248,244,221,255];
const pts=state=>stains(state).map(a=>[a.x,a.y,a.amount]);

test('dyes | equal true mass can have two different source compositions',()=>{
 assert.notDeepEqual(materials.single,materials.mixed);
 for(const bins of Object.values(materials))same(Object.values(bins).reduce((a,b)=>a+b,0),12);
});
test('dyes | first medium sends both candidate dyes to three',()=>same(['Q','R','W'].map(i=>travel(i,'track',12)),[3,3,8]));
test('dyes | matching second phase keeps Q and R in one coordinate',()=>same(['Q','R','W'].map(i=>travel(i,'match',12)),[5,5,6]));
test('dyes | separation changes actual migration and not just the axis label',()=>same(['Q','R','W'].map(i=>travel(i,'split',12)),[3,9,6]));
test('dyes | substeps have discrete quantization and reject outside fronts',()=>{
 same([0,3,6,9,12].map(q=>travel('R','split',q)),[0,2,4,6,9]);assert.throws(()=>travel('R','split',13));
});
test('bench | second front requires true dry and rotation separately',()=>{
 let s=unfold(spot('mixed','split'),...step1);assert.throws(()=>act(s,'vertical'));assert.throws(()=>act(s,'turn'));
 s=act(s,'dry');assert.throws(()=>act(s,'vertical'));assert.ok(allowed(s,'turn'));
 s=act(s,'turn');same([s.x,s.y,s.dry,s.turned],[12,0,true,true]);assert.ok(allowed(s,'vertical'));
});
test('bench | dipping is blocked once its first front is full',()=>assert.throws(()=>act(model('single','split',false),'horizontal')));
test('bench | drying too early is prohibited',()=>assert.throws(()=>act(act(spot('mixed','split'),'horizontal'),'dry')));
test('bench | wet and dry frames keep the same dye but different action records',()=>{
 const wet=model('mixed','split',false),dry=act(wet,'dry');same(pts(wet),pts(dry));assert.equal(dry.trail.at(-1).action,'dry');
});
test('bench | physically complete rotated board cannot redevelop',()=>{
 const s=model('mixed','split',true);for(const key of ['horizontal','vertical','dry','turn'])assert.throws(()=>act(s,key));
});
test('spots | two original first axis rasters aggregate into the same two spots',()=>{
 const expected=[[3,0,8],[8,0,4]];for(const sample of ['single','mixed'])same(pts(model(sample,'split',false)),expected);
});
test('spots | mixed round spans its three genuine two-axis coordinates',()=>same(pts(model('mixed','split',true)),[[3,3,4],[3,9,4],[8,6,4]]));
test('spots | single round keeps the heavier genuine lower dot',()=>same(pts(model('single','split',true)),[[3,3,8],[8,6,4]]));
test('spots | a clean original beginning coalesces all mass in one origin',()=>same(pts(spot('mixed','match')),[[0,0,12]]));
test('spots | all original horizontal projections stay equal during either second phase',()=>{
 for(const sample of ['single','mixed'])for(const phase of ['match','split']){
  let s=unfold(spot(sample,phase),...step1,'dry','turn');
  for(let i=0;i<4;i++){s=act(s,'vertical');same(projection(s),[{x:3,amount:8},{x:8,amount:4}]);same(mass(s),12);}
 }
});
test('readings | actual matching phase never identifies either composition',()=>{
 for(const sample of ['single','mixed']){const s=model(sample,'match',true);same(pts(s),[[3,5,8],[8,6,4]]);same(read(s).sample,null);assert.ok(read(s).secondReady);}
});
test('readings | separate full phase distinguishes single and mixed from the true spots',()=>{
 for(const sample of ['single','mixed'])same(read(model(sample,'split',true)).sample,sample);
});
test('readings | merely seeing two first spots leaves composition unresolved',()=>{
 const r=read(model('mixed','split',false));same([r.spotCount,r.total,r.sample],[2,12,null]);
});
test('readings | no solvent front means an absent ratio and real zero remains zero',()=>{
 same(read(spot('single','split')).readings[0].rfX,null);
 const result=read(act(spot('single','split'),'horizontal')).readings[0];same([result.rfX,result.rfY],[0,null]);
});
test('readings | preview returns both resolved candidates when split and leaves true fixture still',()=>{
 const fresh=spot('mixed','split'),prior=structuredClone(fresh);
 same(forecast('split',true).map(x=>x.result),['single','mixed']);same(fresh,prior);
});
test('plate | front-only original distinguishes wet dry and turned despite equal color spots',()=>{
 const wet=model('mixed','split',false),dry=act(wet,'dry'),turn=act(dry,'turn');
 same(stainPlate(wet),stainPlate(turn));assert.notDeepEqual(frontPlate(wet),frontPlate(dry));assert.notDeepEqual(frontPlate(dry),frontPlate(turn));
});
test('plate | just one transparent dye spot asks to supplement while real paper has alpha',()=>{
 const expected=stainPlate(model('mixed','split',true)),missing=[...expected];
 missing[(11*width+4)*4+3]=0;assert.match(compare(expected,missing),/Awaiting/);same(at(expected,0,0),paper);
 missing.splice((11*width+4)*4,4,...paper);assert.match(compare(expected,missing),/disagrees/);
});
test('plate | same first original bytes from different actual sample compositions',()=>{
 const a=model('single','split',false),b=model('mixed','split',false);same(stainPlate(a),stainPlate(b));same(frontPlate(a),frontPlate(b));
});
test('plate | declared zero front occupies its actual column with shade',()=>same(at(frontPlate(model('single','split',false)),1,4),[75,144,159,255]));
test('plate | coordinate mapping and exact mass distinguish split frames',()=>{
 const mixed=stainPlate(model('mixed','split',true)),single=stainPlate(model('single','split',true));
 same(at(mixed,4,5),[76,42,126,255]);same(at(single,4,5),paper);same(at(single,4,11),[152,42,126,255]);
});
test('session | true mid second phase reopens from its own y6',()=>{
 const first=unfold(spot('mixed','split'),...step1,'dry','turn','vertical','vertical');
 const restored=load(save(first,[])).board;same(restored,first);same([restored.x,restored.y,restored.dry,restored.turned],[12,6,true,true]);
 same(unfold(restored,'vertical','vertical'),model('mixed','split',true));
});
test('session | saved phase and early photo survive fitting another plate',()=>{
 const archived=model('single','split',false),newer=spot('mixed','match');same(load(save(newer,[archived])).archive[0],archived);
});
test('session | forged intermediate departure is rejected even with real terminal coordinates',()=>{
 const s=model('mixed','split',true);s.trail[7].y=7;assert.throws(()=>replay(s),/disagree/);
});
test('session | two recorded transformations survive in physical time order',()=>{
 const s=model('single','match',true);same(s.trail.slice(4,6).map(r=>r.action),['dry','turn']);same(s.trail.length,10);
});
test('session | true development CSV carries intermediate coordinates and masses',()=>{
 const s=model('mixed','split',true),rows=csv(s).trim().split('\n');same(rows[1],'0,spot,0,0,0,0,0:0:12');same(rows[9],'8,vertical,12,6,1,1,3:1:4|3:4:4|8:3:4');same(rows.length,12);
});
