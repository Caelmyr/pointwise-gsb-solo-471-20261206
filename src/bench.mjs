import {limit,mixtures,phases} from './dyes.mjs';
const step=3;
export const actions=Object.freeze(['horizontal','dry','turn','vertical']);
export function spot(sample,phase){
  if(!mixtures.includes(sample)||!phases.includes(phase))throw new RangeError('Choose stocked teaching dyes and second phase.');
  return {sample,phase,x:0,y:0,dry:false,turned:false,trail:[],press:null,pour:null};
}
export function allowed(s,action){
  switch(action){
    case 'horizontal':return s.x<limit&&!s.dry&&!s.turned;
    case 'dry':return s.x===limit&&!s.dry;
    case 'turn':return s.dry&&!s.turned;
    case 'vertical':return s.turned&&s.y<limit;
    default:return false;
  }
}
export function act(s,action){
  if(!allowed(s,action))throw new RangeError('This real plate cannot perform that action now.');
  const stage={x:s.x+(action==='horizontal'?step:0),y:s.y+(action==='vertical'?step:0),dry:s.dry||action==='dry',turned:s.turned||action==='turn'};
  return {...s,...stage,trail:[...s.trail,{action,...stage}]};
}
