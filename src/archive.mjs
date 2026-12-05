import {mount,operate} from './rig.mjs';
const version='catenary-dock-v1';

export function save(state){return JSON.stringify({version,cord:state.cord,actions:state.actions},null,2)+'\n';}

export function reopen(text){
  const record=JSON.parse(text);
  if(record?.version!==version || typeof record.cord!=='string' || !Array.isArray(record.actions) || record.actions.length>12){
    throw new RangeError('Open a valid Catenary Dock work card.');
  }
  return record.actions.reduce(operate,mount(record.cord));
}
