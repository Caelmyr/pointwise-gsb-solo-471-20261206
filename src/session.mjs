import {act,spot} from './bench.mjs';
import {stains} from './spots.mjs';
export function replay(s){
  if(!Array.isArray(s?.trail)||s.trail.length>10)throw new RangeError('Open a real plate history.');
  const result=s.trail.reduce((state,event)=>act(state,event.action),spot(s.sample,s.phase));
  if(Object.keys(result).length!==Object.keys(s).length||Object.keys(result).some(k=>JSON.stringify(result[k])!==JSON.stringify(s[k])))throw new RangeError('Saved plate details disagree with real development.');
  return result;
}
export const save=(board,archive)=>JSON.stringify({schema:'cross-plate@1',board,archive},null,2)+'\n';
export function load(source){
  const saved=JSON.parse(source);
  if(saved?.schema!=='cross-plate@1'||!Array.isArray(saved.archive)||saved.archive.length>40)throw new RangeError('Open a Cross Plate shift.');
  return {board:replay(saved.board),archive:saved.archive.map(replay)};
}
export function csv(s){
  const start=spot(s.sample,s.phase);
  const frames=[{...start,action:'spot'},...s.trail];
  return ['step,action,front_x,front_y,dry,turned,spots',...frames.map((frame,n)=>[n,frame.action,frame.x,frame.y,Number(frame.dry),Number(frame.turned),stains({...s,...frame}).map(p=>`${p.x}:${p.y}:${p.amount}`).join('|')].join(','))].join('\n')+'\n';
}
