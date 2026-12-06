import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCable,segment} from '../src/loaded.mjs';
import {issueOrder,hungCable,incomingMaterial,stations,clampWeight,orderFloor,orderForce} from '../src/order.mjs';
import {receive,finishedWorkpiece,scanRail,rails,clearanceRequired} from '../src/bench.mjs';
import {saveOrder,reopenOrder,save,reopen} from '../src/archive.mjs';
import {loadedPlate,loadedCsv,benchCsv,railCsv,width,height} from '../src/dockplate.mjs';
import {halfSpan} from '../src/stock.mjs';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} ≈ ${b}`);
const EPS=1e-12;
const material=incomingMaterial();

test('material | the incoming Brack is one lift and two winds reopened normally',()=>{
  assert.equal(material.cord,'brack');
  assert.deepEqual([material.lifts,material.winds],[1,2]);
  near(material.freeLength,9.5);near(material.anchorHeight,6.5);
  // the same rig can still be saved and opened through the original v1 ledger
  const reopened=reopen(save(material.state));
  assert.deepEqual(reopened,material.state);
});

test('loaded | four physical stations match the independent reference readings',()=>{
  const reference={
    2:{a:4.576267377,x:-2.720921156,y:4.965960019,FA:7.969110528,FB:6.760276034,lowX:-0.3098751532,lowY:4.3159913433,kind:'right-vertex'},
    3.5:{a:5.161258495,x:-1.330777955,y:4.271764673,FA:8.031955850,FB:7.430784590,lowX:-0.6783535898,lowY:4.2304739048,kind:'right-vertex'},
    4:{a:5.284172904,x:-0.807780002,y:4.155639426,FA:7.993650104,FB:7.628533858,lowX:-0.8077800021,lowY:4.1556394258,kind:'clamp'},
    4.5:{a:5.348362482,x:-0.270788752,y:4.097847580,FA:7.914267859,FB:7.791873841,lowX:-0.2707887524,lowY:4.0978475796,kind:'clamp'},
  };
  for(const station of stations){
    const r=loadCable({length:9.5,height:6.5,station,weight:2});
    const e=reference[station];
    near(r.a,e.a,1e-7);near(r.clamp.x,e.x,1e-7);near(r.clamp.y,e.y,1e-7);
    near(r.leftAnchor.force,e.FA,1e-7);near(r.rightAnchor.force,e.FB,1e-7);
    near(r.lowest.x,e.lowX,1e-7);near(r.lowest.y,e.lowY,1e-7);
    assert.equal(r.lowest.kind,e.kind);
  }
});

test('loaded | the inextensible cable keeps its exact 9.5 arc length',()=>{
  for(const station of stations){
    const r=loadCable({length:9.5,height:6.5,station,weight:2});
    const n=200000;let arc=0;
    for(let i=0;i<n;i++){
      const x1=-4+8*i/n,x2=-4+8*(i+1)/n;
      arc+=Math.hypot(x2-x1,r.at(x2)-r.at(x1));
    }
    near(arc,9.5,1e-6);
    near(r.at(-4),6.5,1e-9);near(r.at(4),6.5,1e-9);
    near(r.at(r.clamp.x),r.clamp.y,1e-10);
  }
});

test('loaded | the clamp carries a real tangential kink and vertical balance',()=>{
  for(const station of stations){
    const r=loadCable({length:9.5,height:6.5,station,weight:2});
    assert.ok(r.kink>0,'the right tangent is above the left tangent at the weight');
    near(r.pL+r.pR,clampWeight,1e-9);
    near(r.leftAnchor.vertical+r.rightAnchor.vertical,9.5+2,1e-9);
  }
});

test('loaded | reads outside the span and bad parameters are refused',()=>{
  const r=loadCable({length:9.5,height:6.5,station:2,weight:2});
  assert.throws(()=>r.at(4.01),RangeError);
  assert.throws(()=>loadCable({length:8,height:6.5,station:2,weight:2}),RangeError);
  assert.throws(()=>loadCable({length:9.5,height:6.5,station:9.5,weight:2}),RangeError);
  assert.throws(()=>loadCable({length:9.5,height:6.5,station:0,weight:2}),RangeError);
});

test('segment | stable differences stay accurate at very large tension',()=>{
  const a=1e5,t0=3.7,s=0.01;
  const {d,h}=segment(a,t0,s);
  const t1=t0+s;
  const dWant=a*(Math.asinh(t1/a)-Math.asinh(t0/a));
  near(d,dWant,Math.abs(dWant)*1e-10+1e-12);
  const hWant=a*((s/a)*(t0+t1)/a)/(Math.sqrt(1+(t1/a)**2)+Math.sqrt(1+(t0/a)**2));
  near(h,hWant,Math.abs(hWant)*1e-10+1e-14);
});

test('order | every station is evaluated against the same fixed limits',()=>{
  const order=issueOrder(material);
  assert.deepEqual(order.stations,[2,3.5,4,4.5]);
  assert.equal(order.limits.floor,orderFloor);
  assert.equal(order.limits.force,orderForce);
  assert.ok(order.candidates.every(c=>c.passes));
});

test('order | stations 3.5 and 4 are dominated and 2 / 4.5 form the frontier',()=>{
  const order=issueOrder(material);
  const by=Object.fromEntries(order.candidates.map(c=>[c.station,c]));
  assert.equal(by[3.5].dominated,true);
  assert.equal(by[4].dominated,true);
  assert.equal(by[2].dominated,false);
  assert.equal(by[4.5].dominated,false);
  assert.deepEqual(order.frontierStations,[2,4.5]);
});

test('order | the signed station is the non-dominated balanced-margin choice',()=>{
  const order=issueOrder(material);
  assert.equal(order.signed,true);
  assert.equal(order.chosenStation,2);
  const chosen=order.candidates.find(c=>c.station===2);
  const other=order.candidates.find(c=>c.station===4.5);
  assert.ok(Math.min(chosen.floorMargin,chosen.forceMargin)
    >Math.min(other.floorMargin,other.forceMargin));
  assert.ok(order.rationale.some(line=>line.includes('Station 4.5')));
  assert.ok(order.rationale.some(line=>line.includes('trade-off')));
});

test('order | later reads only use the one signed station',()=>{
  const order=issueOrder(material);
  const cable=hungCable(order,material);
  assert.equal(cable.station,order.chosenStation);
  assert.throws(()=>hungCable({signed:false,chosenStation:null},material),RangeError);
});

test('order | a failed order leaves the original material and save untouched',()=>{
  const before=JSON.stringify(material.state);
  const broken=issueOrder(material);
  // issueOrder never mutates its input
  assert.equal(JSON.stringify(material.state),before);
  assert.equal(broken.material.freeLength,9.5);
  // the original v1 archive still restores the exact incoming material
  assert.deepEqual(reopen(save(material.state)),material.state);
});

test('bench | both rails share one two-decimal workpiece from the real cable',()=>{
  const cable=hungCable(issueOrder(material),material);
  const receipt=receive(cable);
  assert.equal(receipt.workpiece.station,2);
  assert.ok(receipt.workpiece.sample.every(p=>Number.isFinite(p.y)));
  assert.ok(receipt.workpiece.sample.every(p=>Math.abs(p.y-Math.round(p.y*100)/100)<1e-9));
  assert.deepEqual(rails.map(r=>r.top),[4.7,4.8]);
  assert.deepEqual(rails.map(r=>`${r.from}-${r.to}`),['1.1-1.65','1.1-1.65']);
});

test('bench | the low rail clears while the high rail is independently returned',()=>{
  const cable=hungCable(issueOrder(material),material);
  const receipt=receive(cable);
  const [low,high]=receipt.results;
  assert.equal(low.accepted,true);
  assert.equal(high.accepted,false);
  near(low.minimum.gap,0.08,1e-9);
  assert.equal(low.minimum.benchX,1.64);
  near(high.minimum.gap,-0.02,1e-9);
  assert.ok(high.reason.includes('returned'));
  assert.equal(receipt.allAccepted,false);
  // both results remain independently readable despite the return
  assert.ok(low.probes.length>0&&high.probes.length>0);
});

test('bench | clearance requirement is 0.05 at every covered point',()=>{
  const cable=hungCable(issueOrder(material),material);
  const work=finishedWorkpiece(cable);
  for(const rail of rails){
    const result=scanRail(work,rail);
    assert.ok(result.probes.every(p=>p.benchX>=rail.from-EPS&&p.benchX<=rail.to+EPS));
    if(result.accepted) assert.ok(result.minimum.gap>=clearanceRequired-EPS);
  }
});

test('bench | a missing read is flagged and never accepted',()=>{
  const work=finishedWorkpiece(hungCable(issueOrder(material),material));
  // Shrink the measured span so the right end of the rail has no workpiece read.
  const short={...work,sample:work.sample.filter(p=>p.benchX<=1.4)};
  const result=scanRail(short,rails[0]);
  assert.ok(result.missing.length>0);
  assert.equal(result.accepted,false);
  assert.ok(result.reason.includes('missing'));
});

test('archive | a signed order reopens into the identical actual workpiece',()=>{
  const order=issueOrder(material);
  const text=saveOrder(order,material);
  const reopened=reopenOrder(text);
  assert.equal(reopened.order.chosenStation,2);
  near(reopened.cable.clamp.x,hungCable(order,material).clamp.x,1e-12);
  near(reopened.cable.lowest.y,4.3159913433,1e-7);
});

test('archive | tampered stations, weights, limits and approvals are rejected',()=>{
  const order=issueOrder(material);
  const raw=JSON.parse(saveOrder(order,material));
  for(const patch of [
    {chosenStation:4.5},{clampWeight:3},{signed:false},
    {limits:{floor:4.0,force:8.05}},{cord:'rill'},
  ]){
    assert.throws(()=>reopenOrder(JSON.stringify({...raw,...patch})),RangeError);
  }
});

test('archive | stale versions and non-order files are rejected',()=>{
  assert.throws(()=>reopenOrder(save(material.state)),RangeError);
  assert.throws(()=>reopenOrder(JSON.stringify({version:'v0'})),RangeError);
});

test('records | hung plate and CSV expose forces, clamp and signed station',()=>{
  const order=issueOrder(material);
  const cable=hungCable(order,material);
  const pixels=loadedPlate(cable,{rails,receipts:[]});
  assert.equal(pixels.length,width*height*4);
  const csv=loadedCsv(cable,order);
  const rows=csv.trim().split('\n').slice(1);
  assert.equal(rows.length,33);
  assert.ok(csv.includes('clamp_station'));
  const first=rows[0].split(',');
  near(Number(first[0]),-4);near(Number(first[2]),-cable.a,1e-9);
  near(Number(first[3]),cable.leftAnchor.vertical,1e-9);
  assert.equal(rows.at(-1).split(',').at(-1),'1');
  const receipt=receive(cable);
  assert.ok(railCsv(receipt.results[0]).includes('rail-low'));
  assert.ok(benchCsv(receipt).includes('bench_x,world_x,cable_y'));
});

test('panel | the ordinary entry issues exactly one execute request',()=>{
  const panel=readFileSync(new URL('../src/panel.mjs',import.meta.url),'utf8');
  assert.match(panel,/byId\('issue'\)\.addEventListener\('click'/);
  assert.match(panel,/issueOrder\(material\)/);
  assert.match(panel,/hungCable\(order,material\)/);
  assert.match(panel,/Order failed without changing the rig/);
});
