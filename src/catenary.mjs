import {halfSpan} from './stock.mjs';

export function suspend(length,height){
  if(!Number.isFinite(length) || length<=2*halfSpan || !Number.isFinite(height)){
    throw new RangeError('The free cord must exceed the full anchor span.');
  }
  const target=length/(2*halfSpan);
  let low=0;
  let high=1;
  while(Math.sinh(high)/high<target) high*=2;
  // u = halfSpan/a. sinh(u)/u increases from 1 for u > 0.
  for(let iteration=0;iteration<64;iteration++){
    const middle=(low+high)/2;
    if(Math.sinh(middle)/middle<target) low=middle;
    else high=middle;
  }
  const a=halfSpan/((low+high)/2);
  const sag=2*a*Math.sinh(halfSpan/(2*a))**2;
  const minimum=height-sag;
  const down=length/2;
  const at=(x)=>{
    if(!Number.isFinite(x) || Math.abs(x)>halfSpan) throw new RangeError('Read inside the suspended span.');
    return minimum+2*a*Math.sinh(x/(2*a))**2;
  };
  return {a,sag,minimum,down,anchorForce:Math.hypot(a,down),at};
}
