import {baseHeight,liftPitch,windingPitch,maxLift,shortestFree,floor,forceLimit,original} from './stock.mjs';
import {suspend} from './catenary.mjs';

export function mount(cord){
  return {cord,original:original(cord),lift:0,winds:0,actions:[]};
}

export function lengthOf(state){return state.original-state.winds*windingPitch;}

export function reading(state){
  const length=lengthOf(state);
  const height=baseHeight+state.lift*liftPitch;
  const curve=suspend(length,height);
  const clearance=curve.minimum-floor;
  const overloaded=curve.anchorForce>forceLimit;
  return {...state,length,height,...curve,clearance,overloaded,approved:clearance>=0&&!overloaded};
}

export function operate(state,action){
  if(action==='lift' && state.lift<maxLift) return {...state,lift:state.lift+1,actions:[...state.actions,action]};
  if(action==='wind' && lengthOf(state)-windingPitch>=shortestFree){
    return {...state,winds:state.winds+1,actions:[...state.actions,action]};
  }
  throw new RangeError('This adjustment is outside the rig stops.');
}
