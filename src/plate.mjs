import {stains} from './spots.mjs';
export const width=16,height=16;
const paper=[248,244,221,255],frontX=[210,124,49,255],frontY=[75,144,159,255],dried=[75,105,115,255],turned=[39,120,97,255],wet=[157,162,171,255];
const frame=()=>Array.from({length:width*height},()=>paper);
const index=(x,y)=>y*width+x;
export function stainPlate(s){
  const img=frame();
  for(const {x,y,amount} of stains(s))img[index(1+x,14-y)]=[amount*19,42,126,255];
  return img.flat();
}
export function frontPlate(s){
  const img=frame();
  img[index(1+s.x,2)]=frontX;
  img[index(1+s.y,4)]=frontY;
  img[index(2,7)]=s.dry?dried:wet;
  img[index(3,7)]=s.turned?turned:wet;
  return img.flat();
}
export function compare(expected,raw){
  if(raw.length!==expected.length)throw new RangeError('Use a native 16 × 16 plate original.');
  let missing=false;
  for(let i=0;i<expected.length;i+=4){
    if(raw[i+3]===0){missing=true;continue;}
    if(raw.slice(i,i+4).some((c,j)=>c!==expected[i+j]))return 'Original disagrees with this real plate.';
  }
  return missing?'Awaiting original plate pixels.':'Original plate verified.';
}
