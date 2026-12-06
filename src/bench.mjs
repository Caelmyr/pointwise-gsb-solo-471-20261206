// Receiving bench: independent fixed guide rails scanned against the one real
// hung cable. Rails are defined in the dock's own coordinates, whose abscissa
// runs rightward from the left hook (world x = -halfSpan), so the bench never
// reuses the rig's centered frame.
import {halfSpan} from './stock.mjs';

export const benchX0=0;                 // left hook in bench coordinates
export const benchX1=2*halfSpan;       // right hook, 8 units away
export const scanStep=0.01;            // independent physical probe spacing

// The two stock rail pieces of this receipt, given entirely in bench frame.
export const rails=Object.freeze([
  {id:'rail-low',from:1.10,to:1.65,top:4.70},
  {id:'rail-high',from:1.10,to:1.65,top:4.80},
]);

export const clearanceRequired=0.05;

// Round a finished reading to the shared two-decimal workpiece. Every rail
// result must be built from this same snapshot so the two receipts agree.
export function finishedWorkpiece(cable){
  const sample=[];
  const count=Math.round((benchX1-benchX0)/scanStep);
  for(let i=0;i<=count;i++){
    const benchX=benchX0+i*scanStep;
    const worldX=-halfSpan+benchX;
    sample.push({benchX:Number(benchX.toFixed(2)),worldX:Number(worldX.toFixed(2)),
      y:Number(cable.at(worldX).toFixed(2))});
  }
  return {
    station:cable.station,
    clamp:{x:Number(cable.clamp.x.toFixed(2)),y:Number(cable.clamp.y.toFixed(2))},
    lowest:{x:Number(cable.lowest.x.toFixed(2)),y:Number(cable.lowest.y.toFixed(2))},
    sample,
  };
}

// Linear interpolation inside the two-decimal workpiece sample; a request
// outside the measured sample is a missing read, never an invented value.
function readWorkpiece(work,benchX){
  if(benchX<benchX0-EPS||benchX>benchX1+EPS) return null;
  const last=work.sample.at(-1);
  if(benchX>last.benchX+EPS||benchX<work.sample[0].benchX-EPS) return null;
  const index=(benchX-benchX0)/scanStep;
  const i=Math.floor(index);
  if(i>=work.sample.length-1) return last.y;
  const a=work.sample[i],b=work.sample[i+1];
  const fraction=(benchX-a.benchX)/scanStep;
  return a.y+(b.y-a.y)*fraction;
}

const EPS=1e-12;

// Independently probe one rail at its own fixed abscissae. Missing reads are
// reported rather than guessed; a clearance below the requirement rejects it.
export function scanRail(work,rail){
  const probes=[];
  let missing=[];
  const count=Math.round((rail.to-rail.from)/scanStep);
  for(let i=0;i<=count;i++){
    const benchX=Number((rail.from+i*scanStep).toFixed(2));
    const cableY=readWorkpiece(work,benchX);
    if(cableY===null||!Number.isFinite(cableY)){
      missing.push(benchX);
      continue;
    }
    probes.push({benchX,railTop:rail.top,cableY:Number(cableY.toFixed(2)),
      gap:Number((cableY-rail.top).toFixed(2))});
  }
  const minimum=probes.length
    ?probes.reduce((m,p)=>p.gap<m.gap?p:m,probes[0])
    :null;
  const accepted=missing.length===0&&minimum!==null&&minimum.gap>=clearanceRequired-EPS;
  return {
    railId:rail.id,
    rail:{from:rail.from,to:rail.to,top:rail.top},
    required:clearanceRequired,
    probes,
    missing,
    minimum,
    accepted,
    reason:missing.length
      ?'missing reads must be filled before acceptance'
      :minimum.gap<clearanceRequired-EPS
        ?'the cable crosses inside the rail clearance and the receipt is returned'
        :'every probed point keeps the required separation',
  };
}

// One receipt run over the shared workpiece: both rails stay independently
// readable, and a return on either rail never alters the upstream workpiece.
export function receive(cable){
  const work=finishedWorkpiece(cable);
  const results=rails.map(rail=>scanRail(work,rail));
  return {
    workpiece:work,
    coordinate:{origin:'left hook',direction:'right',unitX:scanStep},
    results,
    allAccepted:results.every(r=>r.accepted),
  };
}
