// Point-loaded inextensible cable: two catenary pieces joined at a clamp.
//
// World frame: left anchor A=(-halfSpan,height), right anchor B=(halfSpan,height).
// A clamp of weight `weight` hangs from a fixed arc station `station` measured
// along the free cable from the left anchor. The clamp does not slip, so the
// left/right arc lengths sL/sR stay fixed while the clamp itself moves with the
// cable. The cable is inextensible with unit weight per unit arc length.
//
// Sign convention. Along the +x direction a catenary has a signed vertical
// tension t(x) whose difference across a segment equals that segment's arc
// length. pL and pR are the upward vertical pulls the two pieces exert on the
// clamp, so pL+pR=weight. The left piece runs with t in [-(pL+sL), -pL] and
// the right piece with t in [pR, pR+sR].
import {halfSpan} from './stock.mjs';

const EPS=1e-13;

function asinh(x){return Math.log(x+Math.sqrt(x*x+1));}

// sqrt(1+z^2)-1 evaluated exactly for small z via the rationalized identity;
// the naive square root loses the +1 once z exceeds 1/sqrt(eps).
function sqrt1pm1(z){
  const q=z*z;
  if(q<0.5) return q/(1+Math.sqrt(1+q));
  return Math.sqrt(1+q)-1;
}

// v^m - u^m in factored form (v-u)(v^(m-1)+v^(m-2)u+...+u^(m-1)) so the
// difference never cancels when v and u are nearly equal.
function powerGap(v,u,m){
  let sum=0;
  for(let k=0;k<m;k++) sum+=v**(m-1-k)*u**k;
  return (v-u)*sum;
}

// asinh(v)-asinh(u) with no near-equal subtraction. When the two arguments
// are close, the standard asinh series asinh z = sum a_n z^(2n+1) with
// a_{n+1}/a_n = -(2n+1)^2/((2n+2)(2n+3)) is evaluated through factored power
// gaps. When they are well separated the ordinary subtraction is itself exact.
function asinhDiff(v,u){
  if(Math.abs(v-u)>0.25){
    const direct=asinh(v)-asinh(u);
    if(Number.isFinite(direct)) return direct;
  }
  if(Math.abs(v)<=1&&Math.abs(u)<=1){
    let sum=0,a=1;
    for(let n=0;n<80;n++){
      const term=a*powerGap(v,u,2*n+1);
      sum+=term;
      if(Math.abs(term)<=1e-18*(Math.abs(sum)+1e-300)) break;
      a*=-((2*n+1)**2)/((2*n+2)*(2*n+3));
    }
    return sum;
  }
  const su=Math.sqrt(1+u*u);
  const gap=sqrt1pm1(v)-sqrt1pm1(u);
  return asinh((v-u)*su-u*gap);
}

// Horizontal projection d and vertical rise h of a catenary segment of arc s
// whose along-+x signed vertical tension starts at t0 (so it ends at t0+s).
export function segment(a,t0,s){
  const t1=t0+s;
  const d=a*asinhDiff(t1/a,t0/a);
  const h=a*(sqrt1pm1(t1/a)-sqrt1pm1(t0/a));
  return {d,h,t1};
}

function closure(a,pL,sL,sR,weight){
  const pR=weight-pL;
  const left=segment(a,-pL-sL,sL);
  const right=segment(a,pR,sR);
  return {
    span:left.d+right.d-2*halfSpan,
    height:left.h+right.h,
    left,right,pR,
  };
}

// For a fixed pL the span residual G(a) rises strictly monotonically: negative
// at small tension (the cable cannot span its supports) toward a positive
// straight-cord limit as a -> infinity. The single zero therefore sits at
// moderate tension, and bisection is confined to a finite band below the
// large-tension plateau where floating point can no longer resolve the limit.
const TENSION_MIN=1e-4;
const TENSION_MAX=50;

function horizontalTension(pL,sL,sR,weight){
  const value=a=>closure(a,pL,sL,sR,weight).span;
  let low=TENSION_MIN;
  if(!Number.isFinite(value(low))||value(low)>=0){
    while((!Number.isFinite(value(low))||value(low)>=0)&&low<1) low*=2;
  }
  let high=TENSION_MAX;
  if(value(high)<=0){
    high=Math.max(low*2,2);
    while(value(high)<=0&&high<TENSION_MAX) high*=2;
  }
  if(!(value(low)<0&&value(high)>0)){
    throw new RangeError('Loaded cable tension bracket does not straddle the span.');
  }
  for(let i=0;i<200;i++){
    const middle=Math.sqrt(low*high);
    if(value(middle)<0) low=middle;
    else high=middle;
    if(high/low<1+1e-14) break;
  }
  return Math.sqrt(low*high);
}

// At the span-closing tension, the equal-anchor-height residual F(pL) is
// strictly decreasing in pL. A clamp set close to one anchor can push the
// other piece past its own vertex, so pR=weight-pL is allowed to be negative
// and the search band is widened on both sides until the sign changes.
function solveTensions(sL,sR,weight){
  let low=weight*1e-6,high=weight*(1-1e-6);
  const fAt=pL=>closure(horizontalTension(pL,sL,sR,weight),pL,sL,sR,weight).height;
  let guard=0;
  while(fAt(low)<=0){
    low-=weight;
    if(++guard>64) throw new RangeError('The loaded cable has no equilibrium inside the span.');
  }
  guard=0;
  while(fAt(high)>=0){
    high+=weight;
    if(++guard>64) throw new RangeError('The loaded cable has no equilibrium inside the span.');
  }
  for(let i=0;i<200;i++){
    const middle=(low+high)/2;
    if(fAt(middle)>0) low=middle;
    else high=middle;
    if(high-low<1e-13) break;
  }
  const pL=(low+high)/2;
  const a=horizontalTension(pL,sL,sR,weight);
  const closed=closure(a,pL,sL,sR,weight);
  if(![closed.span,closed.height].every(v=>Math.abs(v)<1e-9)){
    throw new RangeError('The loaded cable did not close on its supports.');
  }
  return {a,pL,pR:weight-pL};
}

// Full reading of a cable of free length `length` between equal anchors at
// `height`, carrying one clamp of `weight` at arc `station` from the left end.
export function loadCable({length,height,station,weight}){
  if(![length,height,station,weight].every(Number.isFinite)
    || length<=2*halfSpan || weight<=0 || station<=0 || station>=length){
    throw new RangeError('The loaded cable parameters are outside the span.');
  }
  const sL=station,sR=length-station;
  const {a,pL,pR}=solveTensions(sL,sR,weight);
  const left=segment(a,-pL-sL,sL);
  const right=segment(a,pR,sR);
  const clamp={x:-halfSpan+left.d,y:height+left.h};
  // Support reactions follow the actual cable tension at each anchor.
  const leftAnchor={x:-halfSpan,y:height,horizontal:-a,vertical:pL+sL,
    force:Math.hypot(a,pL+sL)};
  const rightAnchor={x:halfSpan,y:height,horizontal:a,vertical:pR+sR,
    force:Math.hypot(a,pR+sR)};
  // Vertex of each piece: the point where its signed tension is zero.
  // Left piece tension at the clamp is -pL, so its vertex lies to the right
  // by a*asinh(pL/a); right piece tension at the clamp is pR, so its vertex
  // lies to the left by a*asinh(pR/a) (to the right when pR is negative).
  const leftVertex={x:clamp.x+a*asinh(pL/a),
    y:clamp.y-a*sqrt1pm1(pL/a)};
  const rightVertex={x:clamp.x-a*asinh(pR/a),
    y:clamp.y-a*sqrt1pm1(pR/a)};
  // A catenary piece reads y=yv+a(cosh((x-xv)/a)-1) relative to its vertex.
  const at=x=>{
    if(!Number.isFinite(x)||Math.abs(x)>halfSpan+EPS) throw new RangeError('Read inside the suspended span.');
    if(x<=clamp.x){
      return leftVertex.y+a*(Math.cosh((x-leftVertex.x)/a)-1);
    }
    return rightVertex.y+a*(Math.cosh((x-rightVertex.x)/a)-1);
  };
  // The global low point is the clamp plus any vertex that actually lies
  // inside its own piece (signed tension changes sign across that segment).
  const candidates=[{x:clamp.x,y:clamp.y,kind:'clamp'}];
  if(-pL-sL<0 && -pL>0 && leftVertex.x>=-halfSpan-EPS && leftVertex.x<=clamp.x+EPS){
    candidates.push({x:leftVertex.x,y:leftVertex.y,kind:'left-vertex'});
  }
  if(pR<0 && pR+sR>0 && rightVertex.x>=clamp.x-EPS && rightVertex.x<=halfSpan+EPS){
    candidates.push({x:rightVertex.x,y:rightVertex.y,kind:'right-vertex'});
  }
  const lowest=candidates.reduce((m,q)=>q.y<m.y?q:m,candidates[0]);
  // Slopes at the two sides of the clamp differ whenever weight is attached.
  const slopeLeft=-pL/a,slopeRight=pR/a;
  return {a,length,height,station,weight,sL,sR,pL,pR,clamp,leftAnchor,rightAnchor,
    leftVertex,rightVertex,
    forceMax:Math.max(leftAnchor.force,rightAnchor.force),
    forceMin:Math.min(leftAnchor.force,rightAnchor.force),
    lowest,slopeLeft,slopeRight,kink:slopeRight-slopeLeft,at,candidates};
}
