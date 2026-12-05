import {DYES,NEW_R_MIN,PURITY_MIN,fromRational} from './prep.mjs';
import {Rational} from './rational.mjs';

// A collection box is selected first; its independently measured empty-box
// readings are entered afterward. The box's own R never counts as newly
// collected R, but its original dye still enters the real mixed purity.
export function makeBox(id,label,readings=null){
  return {id,label,
    readings:readings?Object.fromEntries(DYES.map(d=>[d,Rational.fromString(readings[d]??0).toJSON()])):null,
    poured:null};
}
export function defaultBoxes(){
  return [
    makeBox('clean','Clean box this shift',{Q:0,R:0,W:0}),
    makeBox('w-half','Box with W remainder 1/2',{Q:0,R:0,W:'1/2'}),
    makeBox('shift','Current shift box',null),
  ];
}
export function hasReadings(box){return box.readings!==null;}
export function reading(box,dye){return hasReadings(box)?fromRational(box.readings[dye]):Rational.zero();}

// Reviewing the same finished strip against a selected box, before any pour.
export function review(plate,box){
  if(!plate.press)throw new RangeError('No pressed strip exists to review yet.');
  if(!hasReadings(box))return {status:'pending',reason:'Missing this box’s own empty-box Q, R, W readings.',
    totals:null,purity:null,newR:null,shortfalls:null};
  const taken=Object.fromEntries(DYES.map(d=>[d,fromRational(plate.press.totals[d])]));
  const totals=Object.fromEntries(DYES.map(d=>[d,reading(box,d).add(taken[d])]));
  const totalMass=DYES.reduce((s,d)=>s.add(totals[d]),Rational.zero());
  const purity=totalMass.isZero?Rational.zero():totals.R.div(totalMass);
  const newR=taken.R; // box's original R is excluded from the new collection
  const rGap=NEW_R_MIN.sub(newR);
  const pGap=PURITY_MIN.sub(purity);
  const shortfalls={newR:rGap.isPositive?rGap:Rational.zero(),purity:pGap.isPositive?pGap:Rational.zero()};
  const release=newR.cmp(NEW_R_MIN)>=0&&purity.cmp(PURITY_MIN)>=0;
  const gaps=[];
  if(shortfalls.newR.isPositive)gaps.push(`new R is ${shortfalls.newR.format(5)} below 5/2`);
  if(shortfalls.purity.isPositive)gaps.push(`R purity ${purity.format(5)} is below 4/5 by ${shortfalls.purity.format(5)}`);
  return {status:release?'release':'hold',release,
    reason:release?'Meets the clean-box new R and R-purity handover limits.':
      gaps.join('; ')+'.',
    readings:box.readings,taken:Object.fromEntries(DYES.map(d=>[d,taken[d].toJSON()])),
    totals:Object.fromEntries(DYES.map(d=>[d,totals[d].toJSON()])),
    totalMass:totalMass.toJSON(),purity,newR,shortfalls,
  };
}

// The strip can only actually leave the bench when the selected box passes.
export function pour(plate,box,now){
  const verdict=review(plate,box);
  if(verdict.status==='pending')throw new RangeError(verdict.reason);
  if(!verdict.release)throw new RangeError('This box must be held: '+verdict.reason);
  if(plate.pour)throw new RangeError('This strip has already been transferred out.');
  return {
    plate:{...plate,pour:{boxId:box.id,at:now,verdict:{
      totals:verdict.totals,purity:verdict.purity.toJSON(),newR:verdict.newR.toJSON()}}},
    box:{...box,poured:{at:now,
      totals:verdict.totals,totalMass:verdict.totalMass,purity:verdict.purity.toJSON()}},
  };
}
