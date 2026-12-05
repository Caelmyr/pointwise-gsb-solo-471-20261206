import {mount,operate} from './rig.mjs';
import {createShift, SHIFT_VERSION, SHIFT_KIND} from './shift.mjs';

const version='catenary-dock-v1';

export function save(state){return JSON.stringify({version,cord:state.cord,actions:state.actions},null,2)+'\n';}

export function reopen(text){
  const record=JSON.parse(text);
  if(record?.version!==version || typeof record.cord!=='string' || !Array.isArray(record.actions) || record.actions.length>12){
    throw new RangeError('Open a valid Catenary Dock work card.');
  }
  return record.actions.reduce(operate,mount(record.cord));
}

/* ------------------------------------------------------------------ */
/* Outgoing-line shift sheets (v2)                                     */
/* ------------------------------------------------------------------ */

export function saveShift(doc){
  if(!doc || doc.version!==SHIFT_VERSION || !doc.rig || !Array.isArray(doc.rig.actions)){
    throw new RangeError('This is not a Catenary outgoing shift sheet.');
  }
  return JSON.stringify(doc,null,2)+'\n';
}

function replayRigActions(cord,actions){
  if(typeof cord!=='string' || !Array.isArray(actions) || actions.length>12){
    throw new RangeError('Open a valid Catenary shift sheet.');
  }
  return actions.reduce(operate,mount(cord));
}

/**
 * Read a shift sheet. Accepts the v2 shift document and also the original
 * v1 rig card (Save rig output), wrapping it into a fresh shift sheet so
 * the mandated save -> new page -> open flow works from either file.
 * Derived approval fields are never trusted: the ledger is replayed.
 */
export function openShift(text){
  const record=JSON.parse(text);
  if(record?.version===SHIFT_VERSION){
    if(record.kind!==SHIFT_KIND || !record.rig || typeof record.rig.cord!=='string'
       || !Array.isArray(record.rig.actions) || record.rig.actions.length>12){
      throw new RangeError('Open a valid Catenary outgoing shift sheet.');
    }
    replayRigActions(record.rig.cord,record.rig.actions); // throws past stops / bad actions
    return createShift({
      sheetNo:record.sheetNo ?? null,
      createdAt:record.createdAt ?? null,
      plans:Array.isArray(record.plans)?record.plans:undefined,
      selectedPlanId:record.selectedPlanId ?? null,
      cord:record.rig.cord,
      actions:record.rig.actions,
      progress:Array.isArray(record.progress)?record.progress:[],
      clampLog:Array.isArray(record.clampLog)?record.clampLog:[],
      artifacts:record.artifacts && typeof record.artifacts==='object'?record.artifacts:{},
      notes:typeof record.notes==='string'?record.notes:'',
      evidence:record.evidence ?? undefined,
    });
  }
  if(record?.version===version){
    const state=reopen(text); // full v1 validation + replay
    return createShift({cord:state.cord,actions:state.actions});
  }
  throw new RangeError('Open a valid Catenary outgoing shift sheet.');
}
