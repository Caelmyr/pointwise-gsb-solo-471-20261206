import {act,spot} from './bench.mjs';
import {stains} from './spots.mjs';
import {evaluateAt,fromRational} from './prep.mjs';
export function replay(s){
  if(!Array.isArray(s?.trail)||s.trail.length>10)throw new RangeError('Open a real plate history.');
  const result=s.trail.reduce((state,event)=>act(state,event.action),spot(s.sample,s.phase));
  // Reopen legacy shift files made before the preparation bench existed:
  // v1 plates simply had no press or pour fields.
  const v1=!('press'in s)&&!('pour'in s);
  const devKeys=Object.keys(result).filter(k=>k!=='press'&&k!=='pour');
  if(devKeys.some(k=>JSON.stringify(result[k])!==JSON.stringify(s[k])))throw new RangeError('Saved plate details disagree with real development.');
  if(!v1){
    if(s.press){
      const expected=evaluateAt(result,fromRational(s.press.c));
      const shape=JSON.stringify({c:expected.c.toJSON(),spots:expected.spots.map(spot=>({
        x:spot.x,y:spot.y,fraction:spot.fraction.toJSON(),
        components:spot.components.map(p=>({dye:p.dye,amount:p.amount.toJSON(),taken:p.taken.toJSON(),left:p.left.toJSON()})),
      })),totals:Object.fromEntries(Object.entries(expected.totals).map(([k,v])=>[k,v.toJSON()])),
      totalMass:expected.totalMass.toJSON(),purity:expected.purity.toJSON()});
      if(shape!==JSON.stringify(s.press))throw new RangeError('Saved press record disagrees with the band geometry.');
    }
    if(s.pour&&(typeof s.pour.boxId!=='string'||!s.pour.at||!s.pour.verdict))throw new RangeError('Saved transfer record is corrupt.');
  }
  return {...s,press:s.press??null,pour:s.pour??null};
}
export const save=(board,archive,receiving=null)=>JSON.stringify({
  schema:'cross-plate@2',board,archive,receiving,
},null,2)+'\n';
export function load(source){
  const saved=JSON.parse(source);
  if(!['cross-plate@1','cross-plate@2'].includes(saved?.schema)||!Array.isArray(saved.archive)||saved.archive.length>40)
    throw new RangeError('Open a Cross Plate shift.');
  return {board:replay(saved.board),archive:saved.archive.map(replay),receiving:saved.receiving??null};
}
export function csv(s){
  const start=spot(s.sample,s.phase);
  const frames=[{...start,action:'spot'},...s.trail];
  return ['step,action,front_x,front_y,dry,turned,spots',...frames.map((frame,n)=>[n,frame.action,frame.x,frame.y,Number(frame.dry),Number(frame.turned),stains({...s,...frame}).map(p=>`${p.x}:${p.y}:${p.amount}`).join('|')].join(','))].join('\n')+'\n';
}
// Handover document that restores the original development, the real press,
// the transfer out and every remaining amount, plus the current receiving call.
export function handover(board,archive,receiving,verdict){
  const lines=[];
  lines.push('# Cross Plate preparation handover');
  lines.push('');
  lines.push(`Sample: ${board.sample} · second phase: ${board.phase}`);
  lines.push(`Original development: first axis ${board.x}/12, second axis ${board.y}/12, dry ${board.dry}, turned ${board.turned}`);
  if(!board.press){
    lines.push('No strip pressed yet.');
  }else{
    const c=board.press.c.n+'/'+board.press.c.d;
    lines.push(`Pressed landing: c = ${c} (band c-9 <= 3x+4y <= c), one real press on this plate`);
    lines.push('');
    lines.push('spot | dye | original | contact fraction | transferred to strip | remaining on plate');
    for(const spot of board.press.spots)for(const part of spot.components){
      const fmt=v=>`${v.n}/${v.d}`;
      lines.push(`(${spot.x},${spot.y}) | ${part.dye} | ${fmt(part.amount)} | ${fmt(spot.fraction)} | ${fmt(part.taken)} | ${fmt(part.left)}`);
    }
    lines.push('');
    lines.push(`Strip totals: Q ${board.press.totals.Q.n}/${board.press.totals.Q.d}, R ${board.press.totals.R.n}/${board.press.totals.R.d}, W ${board.press.totals.W.n}/${board.press.totals.W.d}`);
    lines.push(`Strip R purity: ${board.press.purity.n}/${board.press.purity.d}`);
    if(board.pour){
      lines.push(`Transferred out into box ${board.pour.boxId} at ${board.pour.at}`);
    }else{
      lines.push('Not yet transferred out.');
    }
  }
  if(receiving){
    lines.push('');
    lines.push(`Active receiving box: ${receiving.activeBoxId}`);
    if(verdict){
      if(verdict.status==='pending')lines.push(`Receiving call: pending — ${verdict.reason}`);
      else lines.push(`Receiving call: ${verdict.release?'release':'hold'} — ${verdict.reason}`);
      if(verdict.totals){
        lines.push(`Box totals after pour would be Q ${verdict.totals.Q.n}/${verdict.totals.Q.d}, R ${verdict.totals.R.n}/${verdict.totals.R.d}, W ${verdict.totals.W.n}/${verdict.totals.W.d}; R purity ${verdict.purity}`);
      }
    }
  }
  return lines.join('\n')+'\n';
}
