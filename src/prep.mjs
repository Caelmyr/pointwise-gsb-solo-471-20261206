import {limit,materials,travel} from './dyes.mjs';
import {Rational,r} from './rational.mjs';

// The collection band is a fixed-width (width 9 along the 3x+4y direction)
// translatable diagonal strip: c-9 <= 3x+4y <= c.
export const BAND_WIDTH=9;
export const COEFF_X=3;
export const COEFF_Y=4;
export const C_MIN=89/2;   // 44.5
export const C_MAX=48;
export const C_STEP=1/2;
export const C_HOME=47;    // fixture rest position before the workbench chooses a landing
export const DYES=Object.freeze(['Q','R','W']);
export const NEW_R_MIN=r(5n,2n);   // newly collected R must reach 5/2
export const PURITY_MIN=r(4n,5n);  // R must be at least 4/5 of the take

export const cStops=()=>{
  const stops=[];
  for(let k=89;k<=96;k++)stops.push(r(BigInt(k),2n));
  return stops;
};
export const validC=c=>cStops().some(stop=>stop.cmp(c)===0);

// Each original spot lives on a unit square centered on its plate coordinate;
// the dye of every component is uniform over that square. L=3U+4V for
// U,V ~ U[0,1] has a trapezoid distribution with breakpoints 0, 3, 4, 7.
function cdf(t){
  if(t.cmp(Rational.zero())<=0)return Rational.zero();
  const three=r(3n),four=r(4n),seven=r(7n),twentyFour=r(24n);
  if(t.cmp(three)<0)return t.mul(t).div(twentyFour);
  if(t.cmp(four)<0)return t.mul(r(2n)).sub(r(3n)).div(r(8n));
  if(t.cmp(seven)<0){
    const tail=seven.sub(t);
    return Rational.of(1).sub(tail.mul(tail).div(twentyFour));
  }
  return Rational.of(1);
}
// Fraction of the unit square centered at (x,y) actually touched by the band.
// A tangent only (line contact) yields zero transfer, because the CDF at two
// equal bounds subtracts to zero.
export function contactFraction(x,y,c){
  const sMin=r(BigInt(COEFF_X*x+COEFF_Y*y)).sub(r(7n,2n)); // min of 3x+4y on the square
  return cdf(c.sub(sMin)).sub(cdf(c.sub(r(BAND_WIDTH)).sub(sMin)));
}

// Per-dye components in plate coordinates. Dyes ending on the same coordinate
// stay separate components of one spot; each keeps its real mass.
export function compositionSpots(state){
  const bins=new Map();
  for(const [dye,amount] of Object.entries(materials[state.sample])){
    const x=travel(dye,'track',state.x);
    const y=state.turned?travel(dye,state.phase,state.y):0;
    const key=`${x}:${y}`;
    if(!bins.has(key))bins.set(key,{x,y,components:[]});
    bins.get(key).components.push({dye,amount:Rational.of(amount)});
  }
  return [...bins.values()].sort((a,b)=>a.x-b.x||a.y-b.y);
}

function planAt(state,c){
  const spots=compositionSpots(state).map(spot=>{
    const fraction=contactFraction(spot.x,spot.y,c);
    const components=spot.components.map(({dye,amount})=>({
      dye,amount,
      fraction,
      taken:amount.mul(fraction),
      left:amount.mul(Rational.of(1).sub(fraction)),
    }));
    return {x:spot.x,y:spot.y,fraction,components};
  });
  const totals={Q:Rational.zero(),R:Rational.zero(),W:Rational.zero()};
  for(const spot of spots)for(const part of spot.components)totals[part.dye]=totals[part.dye].add(part.taken);
  const totalMass=DYES.reduce((sum,d)=>sum.add(totals[d]),Rational.zero());
  const purity=totalMass.isZero?Rational.zero():totals.R.div(totalMass);
  const deliverable=totals.R.cmp(NEW_R_MIN)>=0&&purity.cmp(PURITY_MIN)>=0;
  return {c,spots,totals,totalMass,purity,deliverable};
}

// Every half-grid landing, evaluated against a clean collection box.
export function evaluateStops(state){
  return cStops().map(c=>planAt(state,c));
}
export function evaluateAt(state,c){return planAt(state,c instanceof Rational?c:Rational.fromString(c));}

// A landing may only be chosen when no other landing is at least as good on
// both R yield and purity while strictly better on one of them, and it must
// itself be deliverable. With no shop-floor priority set, the bench takes the
// Pareto-efficient deliverable landing that contaminates least (lowest W),
// breaking ties toward less strip travel (lower c).
export function chooseLanding(state){
  const options=evaluateStops(state).filter(o=>o.deliverable);
  if(!options.length)return {landing:null,options,frontier:[]};
  const dominated=a=>options.some(b=>b!==a
    &&b.totals.R.cmp(a.totals.R)>=0&&b.purity.cmp(a.purity)>=0
    &&(b.totals.R.cmp(a.totals.R)>0||b.purity.cmp(a.purity)>0));
  const frontier=options.filter(o=>!dominated(o));
  const landing=frontier.slice().sort((a,b)=>
    a.totals.W.cmp(b.totals.W)||a.totals.R.sub(b.totals.R).n||a.c.cmp(b.c))[0];
  return {landing,options,frontier};
}

export function pressReady(state){
  return state.x===limit&&state.y===limit&&state.dry&&state.turned&&!state.press;
}

// One real press on the finished original plate. The plate cannot be pressed
// twice, and only a deliverable, half-grid landing is allowed.
export function press(state,c){
  if(!(state.x===limit&&state.y===limit&&state.dry&&state.turned))
    throw new RangeError('Both original axes must complete their full run before pressing.');
  if(state.press)throw new RangeError('This plate has already been pressed; its landing cannot be changed.');
  const stop=c instanceof Rational?c:Rational.fromString(c);
  if(!validC(stop))throw new RangeError('Choose a real half-grid stop between 89/2 and 48.');
  const plan=planAt(state,stop);
  if(!plan.deliverable)throw new RangeError('That landing cannot be handed over: it misses the new R or purity requirement.');
  // A landing that another landing matches on both measures while beating one
  // of them is a worse choice and may never be pressed.
  const dominated=evaluateStops(state).some(o=>o!==plan&&o.deliverable
    &&o.totals.R.cmp(plan.totals.R)>=0&&o.purity.cmp(plan.purity)>=0
    &&(o.totals.R.cmp(plan.totals.R)>0||o.purity.cmp(plan.purity)>0));
  if(dominated)throw new RangeError('A different landing is no worse on R and purity and better on one; this worse landing cannot be used.');
  return {...state,press:{
    c:stop.toJSON(),
    spots:plan.spots.map(spot=>({
      x:spot.x,y:spot.y,fraction:spot.fraction.toJSON(),
      components:spot.components.map(p=>({
        dye:p.dye,amount:p.amount.toJSON(),taken:p.taken.toJSON(),left:p.left.toJSON(),
      })),
    })),
    totals:Object.fromEntries(DYES.map(d=>[d,plan.totals[d].toJSON()])),
    totalMass:plan.totalMass.toJSON(),
    purity:plan.purity.toJSON(),
  }};
}
export const fromRational=v=>v instanceof Rational?v:Rational.fromJSON(v);
