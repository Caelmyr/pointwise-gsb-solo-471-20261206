import {halfSpan,floor} from './stock.mjs';
export const width=161;
export const height=181;
export const samples=Object.freeze(Array.from({length:33},(_,index)=>-halfSpan+index/4));
const ink={paper:[28,44,45,255],floor:[126,103,79,255],chord:[137,157,143,255],anchor:[230,200,140,255],cord:[103,215,179,255],mark:[255,214,141,255]};

export function plate(reading,mode){
  const buffer=new Uint8ClampedArray(width*height*4);
  for(let at=0;at<buffer.length;at+=4) buffer.set(ink.paper,at);
  const draw=(x,y,color)=>buffer.set(ink[color],(y*width+x)*4);
  const row=y=>Math.round(170-20*y);
  for(let x=0;x<width;x++) draw(x,row(floor),'floor');
  if(mode==='old'){
    for(let x=0;x<width;x++) draw(x,row(reading.height),'chord');
  }else{
    let previous=row(reading.height);
    for(let x=0;x<width;x++){
      const next=row(reading.at((x-80)/20));
      for(let y=Math.min(next,previous);y<=Math.max(next,previous);y++) draw(x,y,'cord');
      previous=next;
    }
    draw(80,row(reading.minimum),'mark');
  }
  for(const x of [0,1,159,160]) draw(x,row(reading.height),'anchor');
  return buffer;
}

export function traceCsv(reading){
  const rows=samples.map(x=>{
    const end=Math.abs(x)===halfSpan;
    return [x,reading.at(x).toFixed(9),end?(x<0?reading.a:-reading.a).toFixed(9):'',
      end?reading.down.toFixed(9):'',reading.length,reading.height,reading.lift,reading.winds,Number(reading.approved)].join(',');
  });
  return 'x,y,world_force_x,world_force_down,free_length,anchor_height,lifts,winds,approved\n'+rows.join('\n')+'\n';
}
