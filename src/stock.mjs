export const halfSpan=4;
export const baseHeight=6;
export const liftPitch=.5;
export const windingPitch=.25;
export const maxLift=2;
export const shortestFree=8.25;
export const floor=4.25;
export const forceLimit=7;
const lengths={rill:8.75,brack:10};

export function original(name){
  if(!Object.hasOwn(lengths,name)) throw new RangeError('Choose a stock cord.');
  return lengths[name];
}
