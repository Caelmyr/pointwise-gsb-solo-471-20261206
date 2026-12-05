import {materials,travel} from './dyes.mjs';
export function stains(state){
  const bins=new Map();
  for(const [dye,amount] of Object.entries(materials[state.sample])){
    const x=travel(dye,'track',state.x);
    const y=state.turned?travel(dye,state.phase,state.y):0;
    const key=`${x}:${y}`;
    if(!bins.has(key))bins.set(key,{x,y,amount:0});
    bins.get(key).amount+=amount;
  }
  return [...bins.values()].sort((a,b)=>a.x-b.x||a.y-b.y);
}
export function projection(state){
  const totals=new Map();
  for(const {x,amount} of stains(state))totals.set(x,(totals.get(x)??0)+amount);
  return [...totals].map(([x,amount])=>({x,amount}));
}
export const mass=state=>stains(state).reduce((total,mark)=>total+mark.amount,0);
