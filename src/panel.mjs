import {maxLift,shortestFree,windingPitch} from './stock.mjs';
import {mount,operate,reading} from './rig.mjs';
import {width,height,plate,traceCsv} from './records.mjs';
import {save,reopen,saveOrder,reopenOrder} from './archive.mjs';
import {issueOrder,hungCable,incomingMaterial,orderFloor,orderForce} from './order.mjs';
import {receive,rails} from './bench.mjs';
import {loadedPlate,loadedCsv,benchCsv,railCsv} from './dockplate.mjs';

const byId=id=>document.getElementById(id);
const format=value=>value.toFixed(3);
let state=mount('brack');
// Session objects for the single real clamp order. Until the order is signed
// the bench reads no workpiece, and a failed run never replaces the rig state.
let order=null,material=null,cable=null,receipt=null;

function draw(id,result,mode){
  const canvas=byId(id);
  canvas.getContext('2d').putImageData(new ImageData(plate(result,mode),width,height),0,0);
  return canvas;
}

function drawLoaded(){
  const canvas=byId('plot');
  const buffer=loadedPlate(cable,{rails,receipts:receipt?receipt.results:[]});
  canvas.getContext('2d').putImageData(new ImageData(buffer,width,height),0,0);
}

function render(){
  const result=reading(state);
  if(!cable) draw('plot',result,byId('view').value);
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

function renderOrder(){
  const stamp=byId('order-stamp');
  if(!order||!order.signed){
    stamp.value='Not hung';stamp.dataset.approved='false';
    ['save-order','order-png','order-csv','scan','rail-csv'].forEach(id=>byId(id).disabled=true);
    return;
  }
  stamp.value='Hung and signed';stamp.dataset.approved='true';
  byId('hung-station').textContent=order.chosenStation.toFixed(2);
  byId('hung-clamp').textContent=`(${cable.clamp.x.toFixed(3)}, ${cable.clamp.y.toFixed(3)})`;
  byId('hung-low').textContent=`${cable.lowest.y.toFixed(3)} at x ${cable.lowest.x.toFixed(3)} (${cable.lowest.kind})`;
  byId('hung-forces').textContent=`${cable.leftAnchor.force.toFixed(3)} / ${cable.rightAnchor.force.toFixed(3)}`;
  byId('hung-force-margin').textContent=(orderForce-cable.forceMax).toFixed(3);
  byId('hung-floor-margin').textContent=(cable.lowest.y-orderFloor).toFixed(3);
  byId('rationale').innerHTML=order.rationale.map(line=>`<li>${line}</li>`).join('');
  ['save-order','order-png','order-csv','scan'].forEach(id=>byId(id).disabled=false);
  drawLoaded();
}

function renderReceipt(){
  const stamp=byId('bench-stamp');
  if(!receipt){stamp.value='No workpiece';stamp.dataset.approved='false';return;}
  stamp.value=receipt.allAccepted?'Both rails clear':'Rail returned';
  stamp.dataset.approved=String(receipt.allAccepted);
  byId('rail-results').innerHTML=receipt.results.map(r=>`
    <div class="rail ${r.accepted?'ok':'bad'}">
      <dt>${r.railId} · top ${r.rail.top.toFixed(2)}</dt>
      <dd>${r.accepted?'ACCEPTED':'RETURNED'} — min gap ${r.minimum?r.minimum.gap.toFixed(2):'—'} at bench x ${r.minimum?r.minimum.benchX.toFixed(2):'—'} (need ≥ 0.05); ${r.reason}</dd>
    </div>`).join('');
  byId('rail-csv').disabled=!receipt.results.every(r=>r.probes.length>0);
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
byId('mount').addEventListener('click',()=>{
  state=mount(byId('stock').value);
  order=material=cable=receipt=null;
  byId('rationale').innerHTML='';byId('rail-results').innerHTML='';
  renderOrder();renderReceipt();render();
  byId('status').textContent='';
});
for(const action of ['lift','wind']) byId(action).addEventListener('click',()=>{
  state=operate(state,action);
  // Manual adjustments belong to the original rig only. The signed workpiece
  // and its saved material are separate objects and are never mutated, so the
  // span view returns to the live rig while the order card stays readable.
  if(cable){
    byId('view').value='live';
    draw('plot',reading(state),'live');
    byId('status').textContent='The original rig changed; the hung clamp workpiece and its archive are untouched. Reopen its order to view it again.';
  }
  render();
});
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

// The single ordinary-entry execute request: build the real incoming material,
// evaluate every physical station, and hang the one valid non-dominated clamp.
byId('issue').addEventListener('click',()=>{
  try{
    material=incomingMaterial();
    const decision=issueOrder(material);
    if(!decision.signed||!decision.chosenStation){
      order=material=cable=receipt=null;
      renderOrder();renderReceipt();
      byId('status').textContent='No clamp station satisfied the order; nothing was hung and the material is unchanged.';
      return;
    }
    order=decision;
    cable=hungCable(order,material);
    receipt=null;
    renderOrder();renderReceipt();
    byId('status').textContent=`Clamp hung at arc station ${order.chosenStation.toFixed(2)} on the reopened Brack material.`;
  }catch(error){
    order=material=cable=receipt=null;
    renderOrder();renderReceipt();
    byId('status').textContent=`Order failed without changing the rig: ${error.message}`;
  }
});

byId('save-order').addEventListener('click',()=>{
  if(!order?.signed) return;
  download(new Blob([saveOrder(order,material)],{type:'application/json'}),'json','clamp-order');
});
byId('open-order').addEventListener('change',async event=>{
  const input=event.currentTarget;
  try{
    const file=input.files[0];
    if(!file) return;
    const reopened=reopenOrder(await file.text());
    order=reopened.order;material=reopened.material;cable=reopened.cable;
    state=material.state;
    receipt=null;
    render();renderOrder();renderReceipt();
    byId('status').textContent='Hung order reopened into the same actual workpiece.';
  }catch(error){
    byId('status').textContent=`Could not open the hung order: ${error.message}`;
  }finally{
    input.value='';
  }
});
byId('order-png').addEventListener('click',()=>{
  if(!cable) return;
  const canvas=byId('native');
  canvas.getContext('2d').putImageData(
    new ImageData(loadedPlate(cable,{rails,receipts:[]}),width,height),0,0);
  canvas.toBlob(blob=>download(blob,'png','clamp'),'image/png');
});
byId('order-csv').addEventListener('click',()=>{
  if(!cable) return;
  download(new Blob([loadedCsv(cable,order)],{type:'text/csv'}),'csv','clamp-trace');
});
byId('scan').addEventListener('click',()=>{
  if(!cable) return;
  receipt=receive(cable);
  renderReceipt();drawLoaded();
  byId('status').textContent=receipt.allAccepted
    ?'Both guide rails cleared the shared workpiece.'
    :'At least one rail was returned for insufficient clearance; the upstream workpiece is unchanged.';
});
byId('rail-csv').addEventListener('click',()=>{
  if(!receipt) return;
  const text=benchCsv(receipt)+'\n'+receipt.results.map(railCsv).join('\n');
  download(new Blob([text],{type:'text/csv'}),'csv','rails');
});
render();
