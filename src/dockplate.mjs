// Rendering and downloadable traces for the hung cable and the receiving
// bench. The original rig plates in records.mjs stay untouched; these plates
// add the kinked loaded cable, its clamp, and the independently scanned rails.
import {halfSpan} from './stock.mjs';

export const width=161;
export const height=181;
const ink={paper:[28,44,45,255],floor:[126,103,79,255],chord:[137,157,143,255],
  anchor:[230,200,140,255],cord:[103,215,179,255],mark:[255,214,141,255],
  clamp:[235,110,110,255],rail:[148,130,220,255],railBad:[220,120,120,255]};

// Canvas mapping shared with the original plates: x world [-4,4] -> [0,160],
// 20 pixels per world unit vertically with the floor row at y=170-20*floor.
const col=x=>Math.round(80+20*x);
const row=y=>Math.round(170-20*y);

export function loadedPlate(cable,{rails=[],receipts=[]}={}){
  const buffer=new Uint8ClampedArray(width*height*4);
  for(let at=0;at<buffer.length;at+=4) buffer.set(ink.paper,at);
  const draw=(x,y,color)=>{
    if(x<0||y<0||x>=width||y>=height) return;
    buffer.set(ink[color]??ink.mark,(y*width+x)*4);
  };
  for(let x=0;x<width;x++) draw(x,row(cable.height),'floor');
  // old straight chord at anchor height
  for(let x=0;x<width;x++) draw(x,row(cable.height),'chord');
  // two catenary pieces, drawn independently so the kink stays visible
  const drawPiece=(x0,x1)=>{
    let previous=row(cable.at(x0));
    for(let x=col(x0);x<=col(x1);x++){
      const worldX=Math.min((x-80)/20,halfSpan);
      const next=row(cable.at(worldX));
      for(let y=Math.min(next,previous);y<=Math.max(next,previous);y++) draw(x,y,'cord');
      previous=next;
    }
  };
  drawPiece(-halfSpan,cable.clamp.x);
  drawPiece(cable.clamp.x,halfSpan);
  // clamp marker at the real moving position
  const cx=col(cable.clamp.x),cy=row(cable.clamp.y);
  for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]) draw(cx+dx,cy+dy,'clamp');
  // global low point marker
  draw(col(cable.lowest.x),row(cable.lowest.y),'mark');
  for(const x of [0,1,159,160]) draw(x,row(cable.height),'anchor');
  // rails drawn from independent bench readings, in bench coordinates whose
  // origin is the left hook (world x=-halfSpan).
  rails.forEach((rail,i)=>{
    const result=receipts[i];
    const color=result&&!result.accepted?'railBad':'rail';
    for(let bx=rail.from;bx<=rail.to+1e-9;bx+=0.025){
      const x=col(-halfSpan+bx);
      draw(x,row(rail.top),color);
      draw(x,row(rail.top)+1,color);
    }
  });
  return buffer;
}

// Full trace of the hung cable on the same sample lattice as the original CSV,
// plus clamp, anchor and approval columns, all derived from the signed station.
export function loadedCsv(cable,order){
  const rows=[];
  for(let index=0;index<=32;index++){
    const x=-halfSpan+index/4;
    rows.push([
      x.toFixed(3),
      cable.at(x).toFixed(9),
      Math.abs(x+halfSpan)<1e-12?(-cable.a).toFixed(9):Math.abs(x-halfSpan)<1e-12?cable.a.toFixed(9):'',
      Math.abs(x+halfSpan)<1e-12?cable.leftAnchor.vertical.toFixed(9)
        :Math.abs(x-halfSpan)<1e-12?cable.rightAnchor.vertical.toFixed(9):'',
      cable.length,cable.height,cable.station,cable.weight,
      order.signed?1:0,
    ].join(','));
  }
  return 'x,y,world_force_x,world_force_down,free_length,anchor_height,clamp_station,clamp_weight,signed\n'
    +rows.join('\n')+'\n';
}

// Downloadable two-decimal workpiece and the independent rail probe tables.
export function benchCsv(receipt){
  const head='bench_x,world_x,cable_y\n'+receipt.workpiece.sample
    .map(p=>`${p.benchX.toFixed(2)},${p.worldX.toFixed(2)},${p.y.toFixed(2)}`).join('\n')+'\n';
  return head;
}

export function railCsv(result){
  const rows=result.probes.map(p=>
    `${p.benchX.toFixed(2)},${p.railTop.toFixed(2)},${p.cableY.toFixed(2)},${p.gap.toFixed(2)}`);
  return `rail_id,rail_from,rail_to,required_clearance,accepted\n${result.railId},${result.rail.from},${result.rail.to},${result.required},${result.accepted?1:0}\n`
    +'bench_x,rail_top,cable_y,gap\n'+rows.join('\n')+'\n';
}
