// The clamp work order. The original rig is reopened as the incoming material:
// a Brack cord with one real anchor lift and two real quarter-length winds,
// saved as a v1 work card first. One 2-unit vertical clamp is then offered to
// each physical arc station and the bench picks the station to hang from the
// real, non-dominated readings alone.
import {baseHeight,liftPitch,halfSpan} from './stock.mjs';
import {mount,operate,reading,lengthOf} from './rig.mjs';
import {loadCable} from './loaded.mjs';

export const stations=Object.freeze([2,3.5,4,4.5]);
export const clampWeight=2;
// Work order limits. They may be tightened, never loosened; the default order
// already matches the tightest achievable readings, so no tightening is needed.
export const orderFloor=4.09;
export const orderForce=8.05;

// Incoming material: Brack, one actual lift step and two actual winds, saved
// and reopened exactly like a normal rig handoff.
export function incomingMaterial(){
  const state=operate(operate(mount('brack'),'lift'),'wind');
  const again=operate(state,'wind');
  const base=reading(again);
  return {
    cord:'brack',
    lifts:again.lift,
    winds:again.winds,
    freeLength:lengthOf(again),
    anchorHeight:baseHeight+again.lift*liftPitch,
    state:again,
    baseReading:base,
  };
}

function evaluate(material,station){
  const cable=loadCable({
    length:material.freeLength,
    height:material.anchorHeight,
    station,
    weight:clampWeight,
  });
  const floorMargin=cable.lowest.y-orderFloor;
  const forceMargin=orderForce-cable.forceMax;
  return {
    station,
    cable,
    lowest:cable.lowest.y,
    forceMax:cable.forceMax,
    floorMargin,
    forceMargin,
    passes:floorMargin>=-1e-12 && forceMargin>=-1e-12,
  };
}

// A candidate is dominated when another candidate clears at least as much
// height while loading the larger anchor no more, and is strictly better on
// one of the two. Equal readings never dominate each other.
function dominated(candidate,all){
  return all.some(other=>other!==candidate
    && other.lowest>=candidate.lowest
    && other.forceMax<=candidate.forceMax
    && (other.lowest>candidate.lowest || other.forceMax<candidate.forceMax));
}

// Run the full order against a material and return the signed decision with
// every reading that justifies it. Nothing here mutates the incoming rig.
export function issueOrder(material=incomingMaterial()){
  const candidates=stations.map(station=>evaluate(material,station));
  const feasible=candidates.filter(c=>c.passes);
  const frontier=feasible.filter(c=>!dominated(c,feasible));
  // Deterministic choice among the non-dominated feasible stations. Both order
  // objectives are safety margins over fixed limits, so take the station whose
  // smaller remaining margin is largest (maximin), then break ties toward the
  // higher cable and finally the lower arc station.
  const chosen=frontier.slice().sort((a,b)=>{
    const gap=Math.min(b.floorMargin,b.forceMargin)-Math.min(a.floorMargin,a.forceMargin);
    if(gap!==0) return gap;
    const heightGap=b.lowest-a.lowest;
    if(heightGap!==0) return heightGap;
    return a.station-b.station;
  })[0];
  const signed=Boolean(chosen);
  return {
    material:{
      cord:material.cord,
      lifts:material.lifts,
      winds:material.winds,
      freeLength:material.freeLength,
      anchorHeight:material.anchorHeight,
      span:2*halfSpan,
      unloadedLowest:material.baseReading.minimum,
      unloadedForce:material.baseReading.anchorForce,
    },
    limits:{floor:orderFloor,force:orderForce},
    stations:stations.slice(),
    candidates:candidates.map(c=>({
      station:c.station,
      passes:c.passes,
      lowest:Number(c.lowest.toFixed(9)),
      forceMax:Number(c.forceMax.toFixed(9)),
      floorMargin:Number(c.floorMargin.toFixed(9)),
      forceMargin:Number(c.forceMargin.toFixed(9)),
      clamp:{x:Number(c.cable.clamp.x.toFixed(9)),y:Number(c.cable.clamp.y.toFixed(9))},
      dominated:dominated(c,feasible),
    })),
    frontierStations:frontier.map(c=>c.station),
    chosenStation:chosen?chosen.station:null,
    signed,
    rationale:chosen?buildRationale(chosen,candidates,frontier):null,
  };
}

function buildRationale(chosen,candidates,frontier){
  const other=frontier.find(c=>c!==chosen)??null;
  const lines=[
    `Station ${chosen.station} is hung because it is feasible and not Pareto-dominated: `
    +`lowest point ${chosen.lowest.toFixed(6)} (>= ${orderFloor}, margin ${chosen.floorMargin.toFixed(6)}) `
    +`and larger anchor resultant ${chosen.forceMax.toFixed(6)} (<= ${orderForce}, margin ${chosen.forceMargin.toFixed(6)}).`,
  ];
  for(const c of candidates){
    if(c===chosen) continue;
    const why=!c.passes
      ?`fails the order (lowest ${c.lowest.toFixed(6)}, force ${c.forceMax.toFixed(6)})`
      :c.dominated
        ?'dominated: another feasible station lifts the low point higher without raising the larger force'
        :'the other non-dominated trade-off on the Pareto frontier';
    lines.push(`Station ${c.station}: lowest ${c.lowest.toFixed(6)}, force ${c.forceMax.toFixed(6)} — ${why}.`);
  }
  if(other){
    lines.push(`The actual trade-off is station ${chosen.station} versus station ${other.station}: `
      +`${chosen.station} raises the whole cable by ${(chosen.lowest-other.lowest).toFixed(6)} height `
      +`at a larger-force cost of ${(chosen.forceMax-other.forceMax).toFixed(6)}. `
      +`Neither dominates the other; ${chosen.station} is taken by the maximin margin rule because its `
      +`smaller remaining safety margin (${Math.min(chosen.floorMargin,chosen.forceMargin).toFixed(6)}) `
      +`exceeds station ${other.station}'s (${Math.min(other.floorMargin,other.forceMargin).toFixed(6)}).`);
  }
  lines.push(`Anchor margins after hanging: left ${(orderForce-chosen.cable.leftAnchor.force).toFixed(6)}, `
    +`right ${(orderForce-chosen.cable.rightAnchor.force).toFixed(6)} against the ${orderForce} force cap; `
    +`floor margin ${chosen.floorMargin.toFixed(6)} against the ${orderFloor} height floor.`);
  return lines;
}

// Recompute the live cable for the one signed station. All later reads in the
// session must come through this function rather than any rejected station.
export function hungCable(order,material=incomingMaterial()){
  if(!order?.signed||!order.chosenStation){
    throw new RangeError('No clamp was successfully hung; the order cannot be read.');
  }
  return loadCable({
    length:material.freeLength,
    height:material.anchorHeight,
    station:order.chosenStation,
    weight:clampWeight,
  });
}
