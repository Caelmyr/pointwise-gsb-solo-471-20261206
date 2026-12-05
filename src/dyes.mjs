export const mixtures=Object.freeze(['single','mixed']);
export const phases=Object.freeze(['match','split']);
export const materials=Object.freeze({single:{Q:8,W:4},mixed:{Q:4,R:4,W:4}});
export const migration=Object.freeze({track:{Q:3,R:3,W:8},match:{Q:5,R:5,W:6},split:{Q:3,R:9,W:6}});
export const limit=12;
export function travel(dye,medium,front){
  if(!Object.hasOwn(migration,medium)||!Object.hasOwn(migration[medium],dye)||!Number.isInteger(front)||front<0||front>limit)throw new RangeError('Use an actual dye, phase and front.');
  return Math.floor(migration[medium][dye]*front/limit);
}
