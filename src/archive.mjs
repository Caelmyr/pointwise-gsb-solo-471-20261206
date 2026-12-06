import {mount,operate} from './rig.mjs';
import {loadCable} from './loaded.mjs';
import {incomingMaterial,stations,clampWeight,orderFloor,orderForce,issueOrder} from './order.mjs';

const EPS=1e-12;
const version='catenary-dock-v1';
const orderVersion='catenary-dock-v2';

export function save(state){return JSON.stringify({version,cord:state.cord,actions:state.actions},null,2)+'\n';}

export function reopen(text){
  const record=JSON.parse(text);
  if(record?.version!==version || typeof record.cord!=='string' || !Array.isArray(record.actions) || record.actions.length>12){
    throw new RangeError('Open a valid Catenary Dock work card.');
  }
  return record.actions.reduce(operate,mount(record.cord));
}

// A signed order is persisted together with the exact incoming material it was
// hung on. Reopening recomputes every physical reading from scratch, so a
// tampered station, weight or derived field can never fake a completed clamp.
export function saveOrder(order,material){
  return JSON.stringify({
    version:orderVersion,
    cord:material.cord,
    actions:material.state.actions,
    freeLength:material.freeLength,
    anchorHeight:material.anchorHeight,
    clampWeight,
    stations:stations.slice(),
    limits:{floor:orderFloor,force:orderForce},
    chosenStation:order.chosenStation,
    signed:order.signed,
  },null,2)+'\n';
}

export function reopenOrder(text){
  const record=JSON.parse(text);
  if(record?.version!==orderVersion){
    throw new RangeError('Open a valid Catenary Dock clamp order.');
  }
  if(record.cord!=='brack'||record.clampWeight!==clampWeight
    ||!Array.isArray(record.actions)||!stations.includes(record.chosenStation)
    ||record.signed!==true||record.limits?.floor!==orderFloor
    ||record.limits?.force!==orderForce){
    throw new RangeError('This clamp order does not match the real incoming material.');
  }
  // Rebuild the incoming material through the original rig ledger and confirm
  // it is exactly the Brack lift-once, wind-twice workpiece before accepting.
  const material=incomingMaterial();
  const rebuilt=record.actions.reduce(operate,mount(record.cord));
  if(JSON.stringify(rebuilt.actions)!==JSON.stringify(material.state.actions)
    ||rebuilt.cord!==material.cord){
    throw new RangeError('The saved material differs from the dock incoming material.');
  }
  const fresh=issueOrder(material);
  if(fresh.chosenStation!==record.chosenStation||!fresh.signed){
    throw new RangeError('The saved station is no longer the valid signed reading.');
  }
  const cable=loadCable({
    length:material.freeLength,
    height:material.anchorHeight,
    station:record.chosenStation,
    weight:clampWeight,
  });
  if(cable.lowest.y<orderFloor-EPS||cable.forceMax>orderForce+EPS){
    throw new RangeError('The reopened clamp no longer satisfies the work order limits.');
  }
  return {order:fresh,material,cable};
}
