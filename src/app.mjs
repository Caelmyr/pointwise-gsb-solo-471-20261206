import {act,actions,allowed,spot} from './bench.mjs';
import {compare,frontPlate,height,stainPlate,width} from './plate.mjs';
import {forecast,read} from './readings.mjs';
import {csv,handover,load,save} from './session.mjs';
import {C_HOME,DYES,chooseLanding,evaluateAt,evaluateStops,press as pressPlate,pressReady} from './prep.mjs';
import {Rational} from './rational.mjs';
import {defaultBoxes,hasReadings,makeBox,pour as pourOut,review} from './receiving.mjs';
import {drawPreparation,drawStrip} from './prepview.mjs';
const $=id=>document.getElementById(id);
let board=spot('single','match'),archive=[];
let receiving={boxes:defaultBoxes(),activeBoxId:'shift'};
let selectedC=Rational.of(C_HOME);
const name={horizontal:'First front',dry:'Plate dry',turn:'Turned 90°',vertical:'Second front'};
function node(tag,text=''){const el=document.createElement(tag);el.textContent=text;return el;}
function write(id,text,error=false){$(id).textContent=text;$(id).dataset.error=error;}
const selected=()=>$('record').value==='live'?board:archive[Number($('record').value)];
const activeBox=()=>receiving.boxes.find(b=>b.id===receiving.activeBoxId)??receiving.boxes[0];
const renderPixels=(canvas,pixels)=>canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),0,0);
const fmt=v=>v instanceof Rational?v.format(4):Rational.fromJSON(v).format(4);
const frac=v=>v instanceof Rational?v.toString():`${v.n}/${v.d}`;

function render(){
  const r=read(board);
  write('fronts',`First ${board.x} · second ${board.y}`);
  write('state',board.turned?'Plate turned':board.dry?'Plate dry':r.firstReady?'First axis complete':'First-axis development');
  write('reading',`${r.spotCount} spots · total ${r.total} · ${r.sample==='single'?'Single dye identified':r.sample==='mixed'?'Mixture identified':'Composition unresolved'}`);
  for(const action of actions)$(action).disabled=!allowed(board,action);
  renderPixels($('view'),stainPlate(board));
  $('xfront').style.left=`${(1.5+board.x)/width*100}%`;
  $('yfront').style.top=`${(14.5-board.y)/height*100}%`;
  $('spots').replaceChildren(...r.readings.map(entry=>{
    const row=node('tr');row.append(...[entry.x,entry.y,entry.amount,entry.rfX?.toFixed(2)??'—',entry.rfY?.toFixed(2)??'—'].map(v=>node('td',v)));return row;
  }));
  $('history').replaceChildren(...(board.trail.length?board.trail.map(e=>node('li',`${name[e.action]} · ${e.x}, ${e.y}`)):[node('li','Initial spot recorded.')]));
  const prev=$('record').value;
  $('record').replaceChildren(new Option('Current','live'),...archive.map((entry,i)=>new Option(`Plate ${i+1} · ${entry.x}, ${entry.y}`,String(i))));
  if([...$('record').options].some(option=>option.value===prev))$('record').value=prev;
  renderPrep();
  renderReceiving();
}

function renderPrep(){
  const developed=board.x===12&&board.y===12&&board.dry&&board.turned;
  // c selector: stops every half grid; after a press the chosen landing is locked.
  const stops=[];
  for(let k=89;k<=96;k++)stops.push(Rational.of(k,2));
  const chosen=board.press?Rational.fromJSON(board.press.c):selectedC;
  $('c-stop').replaceChildren(...stops.map(c=>new Option(`c = ${c}`,c.toString())));
  $('c-stop').value=chosen.toString();
  $('c-stop').disabled=!!board.press||!developed;
  $('press').disabled=!pressReady(board);

  if(!developed){
    write('prep-status','The preparation sheet stays blank: no collection strip can appear until both original axes complete their full runs (12/12 each, dried and turned). Previews and reopened mid-development plates never show a strip.');
    write('prep-rationale','');
    drawPreparation($('prep-view'),board,null,false);
    drawStrip($('strip-view'),null);
    $('stop-table').replaceChildren();$('reconcile').replaceChildren();
    return;
  }
  if(board.press){
    const c=Rational.fromJSON(board.press.c);
    write('prep-status',`Pressed once at c = ${frac(board.press.c)}. This plate’s landing is locked; it cannot be repressed elsewhere.`);
    drawPreparation($('prep-view'),board,c,board.press);
    drawStrip($('strip-view'),board.press);
  }else{
    write('prep-status','Both axes fully developed. Choose a half-grid landing and make the single real press.');
    drawPreparation($('prep-view'),board,chosen,false);
    drawStrip($('strip-view'),null);
  }

  const decision=chooseLanding(board);
  const rows=evaluateStops(board).map(plan=>{
    const tr=node('tr');
    const cells=[`c = ${plan.c}`,fmt(plan.totals.R),fmt(plan.totals.Q),fmt(plan.totals.W),fmt(plan.purity),
      plan.deliverable?'Deliverable':'Rejected'];
    tr.append(...cells.map((v,i)=>{const td=node('td',v);if(i===5&&!plan.deliverable)td.dataset.error=true;if(decision.landing&&plan.c.cmp(decision.landing.c)===0)td.dataset.chosen=true;return td;}));
    return tr;
  });
  $('stop-table').replaceChildren(...rows);

  if(!board.press){
    if(decision.landing){
      const L=decision.landing;
      const frontierText=decision.frontier.map(o=>`c=${o.c} (R ${fmt(o.totals.R)}, purity ${fmt(o.purity)}, W ${fmt(o.totals.W)})`).join('; ');
      write('prep-rationale',
        `Workbench landing: c = ${L.c}. It collects ${fmt(L.totals.R)} new R at R purity ${fmt(L.purity)} (Q ${fmt(L.totals.Q)}, W ${fmt(L.totals.W)}). `+
        `Only c = 45.5, 46, 46.5 are deliverable; none dominates another (more R always costs more W and lower purity), so none may be dropped. With no preset priority the bench takes the Pareto-efficient landing with the least W contamination — the 5/2 new R requirement is met exactly on the line. Pareto frontier: ${frontierText}.`);
    }else{
      write('prep-rationale','No half-grid landing meets both handover limits on this plate.',true);
    }
  }else{
    write('prep-rationale',`Recorded press at c = ${frac(board.press.c)}: new R ${fmt(board.press.totals.R)}, R purity ${fmt(board.press.purity)}.`);
  }

  // Reconciliation on the real plate (planned rows before press, actual rows after).
  const shown=board.press?{spots:board.press.spots}:evaluateAt(board,chosen).spots;
  $('reconcile').replaceChildren(...shown.flatMap(spot=>spot.components.map(part=>{
    const amount=Rational.fromJSON(part.amount),taken=Rational.fromJSON(part.taken),left=Rational.fromJSON(part.left);
    const check=taken.add(left).cmp(amount)===0?'✓ strip + plate = original':'✗ mismatch';
    const tr=node('tr');
    tr.append(...[`(${spot.x},${spot.y})`,part.dye,fmt(amount),frac(spot.fraction),fmt(taken),fmt(left),check].map(v=>node('td',v)));
    return tr;
  })));
}

function renderReceiving(){
  const box=activeBox();
  const prev=receiving.activeBoxId;
  $('box-select').replaceChildren(...receiving.boxes.map(b=>new Option(b.label+(b.poured?' (poured)':hasReadings(b)?'':' · readings missing'),b.id)));
  $('box-select').value=prev;
  for(const [dye,id] of [['Q','box-q'],['R','box-r'],['W','box-w']]){
    $(id).value=hasReadings(box)?frac(box.readings[dye]):'';
    $(id).disabled=!!box.poured;
  }
  $('box-save').disabled=!!box.poured;
  $('pour').disabled=!board.press||!!board.pour||!!box.poured;
  if(!board.press){
    write('receiving-status','No finished strip yet: select the box first and enter its own empty-box Q, R, W readings; the review will appear once the strip is pressed.');
    $('receiving-table').replaceChildren();
    return;
  }
  const verdict=review(board,box);
  if(verdict.status==='pending'){
    write('receiving-status',`Box “${box.label}”: ${verdict.reason} A photo match or an earlier shift’s pass does not qualify this box.`,true);
  }else{
    write('receiving-status',`Box “${box.label}” — ${verdict.release?'RELEASE':'HOLD'}: ${verdict.reason} Newly collected R counts the strip only; the box’s own R stays in the real mixed purity.`,!verdict.release);
  }
  const rows=DYES.map(dye=>{
    const own=hasReadings(box)?Rational.fromJSON(box.readings[dye]):null;
    const bring=Rational.fromJSON(board.press.totals[dye]);
    const total=verdict.totals?Rational.fromJSON(verdict.totals[dye]):null;
    const tr=node('tr');
    tr.append(...[dye,own?fmt(own):'pending',fmt(bring),total?fmt(total):'—'].map(v=>node('td',v)));
    return tr;
  });
  $('receiving-table').replaceChildren(...rows);
}

function work(fn,message,target='notice'){try{fn();render();if(message)write(target,message);}catch(error){write(target,error.message,true);}}
function file(id,fn){$(id).onchange=async event=>{const f=event.target.files[0];event.target.value='';if(!f)return;try{await fn(f);}catch(error){write('audit',error.message,true);}};}
function send(name,blob){const el=node('a');el.download=`cross-plate-${name}`;el.href=URL.createObjectURL(blob);document.body.append(el);el.click();el.remove();setTimeout(()=>URL.revokeObjectURL(el.href),3000);}
function buffer(name,data,type){send(name,new Blob([data],{type}));}
function raster(){const canvas=node('canvas');canvas.width=width;canvas.height=height;return canvas;}
function photo(name,render){const canvas=raster();renderPixels(canvas,render(selected()));canvas.toBlob(blob=>send(name,blob),'image/png');}
$('mount').onclick=()=>work(()=>{board=spot($('sample').value,$('phase').value);selectedC=Rational.of(C_HOME);$('record').value='live';$('preview').replaceChildren();},'Original dye fixture spotted.');
for(const action of actions)$(action).onclick=()=>work(()=>{board=act(board,action);},`${name[action]} recorded.`);
for(const [id,both] of [['preview-first',false],['preview-both',true]])$(id).onclick=()=>work(()=>{
  $('preview').replaceChildren(...forecast($('phase').value,both).map(result=>node('li',`${result.sample==='single'?'Single fixture':'Mixture fixture'} · ${result.spots.map(p=>`(${p.x}, ${p.y}) × ${p.amount}`).join(' · ')}`)));
},'Preview left the plate in place. No preparation strip is shown.');
$('archive').onclick=()=>work(()=>{if(archive.length>=40)throw new RangeError('This shift already holds forty plates.');archive.push(structuredClone(board));},'Original plate kept.');
$('dye-png').onclick=()=>photo('dye.png',stainPlate);$('front-png').onclick=()=>photo('front.png',frontPlate);
$('csv').onclick=()=>buffer('development.csv',csv(selected()),'text/csv');
$('json').onclick=()=>buffer('plate.json',JSON.stringify(selected(),null,2)+'\n','application/json');
$('save').onclick=()=>buffer('shift.json',save(board,archive,receiving),'application/json');

// Preparation sheet wiring.
$('c-stop').onchange=()=>work(()=>{if(!board.press)selectedC=Rational.fromString($('c-stop').value);});
$('press').onclick=()=>work(()=>{
  const decision=chooseLanding(board);
  const wanted=selectedC;
  if(decision.landing&&wanted.cmp(decision.landing.c)!==0)
    throw new RangeError('The chosen landing is dominated or not deliverable; the bench cannot press a worse position.');
  board=pressPlate(board,wanted);
},`Strip pressed once at c = ${selectedC}. The plate and landing are now locked.`,'prep-status');

// Receiving wiring.
$('box-select').onchange=()=>{receiving.activeBoxId=$('box-select').value;render();};
$('box-add').onclick=()=>work(()=>{
  const id='box-'+Date.now();
  receiving.boxes.push(makeBox(id,`Box ${receiving.boxes.length+1}`,null));
  receiving.activeBoxId=id;
},'New box selected; enter its independent empty-box readings.','receiving-status');
$('box-save').onclick=()=>work(()=>{
  const box=activeBox();
  const readings=Object.fromEntries(DYES.map(d=>[d,Rational.fromString($('box-'+d.toLowerCase()).value)]));
  if(Object.values(readings).some(v=>v.isNegative))throw new RangeError('Empty-box readings cannot be negative.');
  box.readings=Object.fromEntries(DYES.map(d=>[d,readings[d].toJSON()]));
},`Independent readings saved for “${box.label}”. Switching boxes requires a fresh review.`,'receiving-status');
$('box-import').onclick=()=>$('box-file').click();
file('box-file',async f=>{
  const data=JSON.parse(await f.text());
  work(()=>{
    const box=activeBox();
    if(!data||typeof data!=='object'||!DYES.every(d=>d in data))throw new RangeError('Import JSON with this box’s own Q, R, W readings, e.g. {"Q":0,"R":0,"W":"1/2"}.');
    box.readings=Object.fromEntries(DYES.map(d=>[d,Rational.fromString(data[d]).toJSON()]));
  },'Independent box readings imported.','receiving-status');
});
function reviewPreset(boxId){
  work(()=>{
    const box=receiving.boxes.find(b=>b.id===boxId);
    if(!board.press)throw new RangeError('Press the strip before reviewing it against a box.');
    receiving.activeBoxId=boxId;
    const verdict=review(board,box);
    let message;
    if(verdict.status==='pending')message=verdict.reason;
    else if(verdict.release)
      message=`RELEASE. Totals Q ${frac(verdict.totals.Q)}, R ${frac(verdict.totals.R)}, W ${frac(verdict.totals.W)}; purity ${frac(verdict.purity)}.`;
    else
      message=`HOLD by purity gap ${frac(verdict.shortfalls.purity)} (need 4/5, have ${frac(verdict.purity)}).`;
    write('receiving-status',`Preset review — box “${box.label}”: ${message}`,verdict.status!=='pending'&&!verdict.release);
  });
}
$('review-clean').onclick=()=>reviewPreset('clean');
$('review-half').onclick=()=>reviewPreset('w-half');
$('pour').onclick=()=>work(()=>{
  const box=activeBox();
  const result=pourOut(board,box,new Date().toISOString());
  board=result.plate;
  receiving.boxes=receiving.boxes.map(b=>b.id===box.id?result.box:b);
},`Strip transferred into “${box.label}” and recorded on the handover.`,'receiving-status');
$('handover').onclick=()=>work(()=>{
  const verdict=board.press?review(board,activeBox()):null;
  buffer('handover.md',handover(board,archive,receiving,verdict),'text/markdown');
},'Handover document exported.');

file('open',async f=>{
  const state=load(await f.text());
  board=state.board;archive=state.archive;
  if(state.receiving){receiving=state.receiving;if(!receiving.boxes?.length)receiving.boxes=defaultBoxes();}
  $('sample').value=board.sample;$('phase').value=board.phase;$('record').value='live';$('preview').replaceChildren();
  selectedC=board.press?Rational.fromJSON(board.press.c):Rational.of(C_HOME);
  render();write('audit','Cross Plate shift reopened; the pressed landing and remaining plate were replayed and checked.');
});
file('compare',async f=>{
  const image=await createImageBitmap(f);
  try{
    if(image.width!==width||image.height!==height)throw new RangeError('Use a native 16 × 16 plate original.');
    const context=raster().getContext('2d');context.drawImage(image,0,0);
    const expected=$('role').value==='front'?frontPlate:stainPlate;
    const result=compare(expected(selected()),context.getImageData(0,0,width,height).data);write('audit',result,result.includes('disagrees'));
  }finally{image.close();}
});
render();
