import {maxLift,shortestFree,windingPitch} from './stock.mjs';
import {mount,operate,reading} from './rig.mjs';
import {width,height,plate,traceCsv} from './records.mjs';
import {save,reopen} from './archive.mjs';
import {mountShiftSheet} from './shift-panel.mjs';

const byId=id=>document.getElementById(id);
const format=value=>value.toFixed(3);
let state=mount('brack');

function draw(id,result,mode){
  const canvas=byId(id);
  canvas.getContext('2d').putImageData(new ImageData(plate(result,mode),width,height),0,0);
  return canvas;
}

function render(){
  const result=reading(state);
  draw('plot',result,byId('view').value);
  Object.entries({anchor:result.height,free:result.length,lifts:result.lift,wound:result.winds*windingPitch,
    low:result.minimum,force:result.anchorForce,'h-force':result.a,'v-force':result.down}).forEach(([id,value])=>{
    byId(id).textContent=id==='lifts'?value:format(value);
  });
  byId('stock').value=state.cord;
  byId('lift').disabled=state.lift===maxLift;
  byId('wind').disabled=result.length-windingPitch<shortestFree;
  const stamp=byId('pass');
  stamp.value=result.approved?'Clear':result.clearance<0?'Below sill':'Over load';
  stamp.dataset.approved=String(result.approved);
}

function download(blob,extension,tag){
  const href=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=href;
  link.download=`${state.cord}-${tag}.${extension}`;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(href),2000);
}

byId('view').addEventListener('change',render);
byId('mount').addEventListener('click',()=>{state=mount(byId('stock').value);render();byId('status').textContent='';});
for(const action of ['lift','wind']) byId(action).addEventListener('click',()=>{state=operate(state,action);render();});
for(const mode of ['old','live']) byId(mode).addEventListener('click',()=>{
  draw('native',reading(state),mode).toBlob(blob=>download(blob,'png',mode),'image/png');
});
byId('csv').addEventListener('click',()=>download(new Blob([traceCsv(reading(state))],{type:'text/csv'}),'csv','trace'));
byId('save').addEventListener('click',()=>download(new Blob([save(state)],{type:'application/json'}),'json','rig'));
byId('open').addEventListener('change',async event=>{
  const input=event.currentTarget;
  try{
    const file=input.files[0];
    if(!file) return;
    state=reopen(await file.text());
    render();
    byId('status').textContent='Rig opened.';
  }catch{
    byId('status').textContent='Could not open this rig.';
  }finally{
    input.value='';
  }
});
render();
mountShiftSheet(byId('shift-sheet'));
