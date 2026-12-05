import {act,spot} from './bench.mjs';
import {limit,mixtures} from './dyes.mjs';
import {mass,projection,stains} from './spots.mjs';
const first='horizontal';
const second='vertical';
export function read(s){
  const spots=stains(s),ready=s.x===limit,final=s.y===limit;
  let sample=null;
  if(final&&s.phase==='split'){
    const groups=spots.filter(p=>p.x===3);
    if(spots.some(p=>p.x===8&&p.y===6&&p.amount===4)){
      if(groups.length===1&&groups[0].y===3&&groups[0].amount===8)sample='single';
      if(groups.length===2&&groups[0].y===3&&groups[1].y===9&&groups.every(p=>p.amount===4))sample='mixed';
    }
  }
  return {spotCount:spots.length,total:mass(s),firstReady:ready,secondReady:final,sample,
    readings:spots.map(p=>({...p,rfX:s.x?p.x/s.x:null,rfY:s.y?p.y/s.y:null}))};
}
export function model(sample,phase,extra){
  const initial=spot(sample,phase);
  let s=Array.from({length:4}).reduce(state=>act(state,first),initial);
  if(extra){s=act(act(s,'dry'),'turn');s=Array.from({length:4}).reduce(state=>act(state,second),s);}
  return s;
}
export function forecast(phase,extra){
  return mixtures.map(sample=>{const state=model(sample,phase,extra);return {sample,projection:projection(state),spots:stains(state),result:read(state).sample};});
}
