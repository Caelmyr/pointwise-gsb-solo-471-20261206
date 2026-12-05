import {act,actions,allowed,spot} from './bench.mjs';
import {compare,frontPlate,height,stainPlate,width} from './plate.mjs';
import {forecast,read} from './readings.mjs';
import {csv,load,save} from './session.mjs';
const $=id=>document.getElementById(id);
let board=spot('single','match'),archive=[];
const name={horizontal:'First front',dry:'Plate dry',turn:'Turned 90°',vertical:'Second front'};
function node(tag,text=''){const el=document.createElement(tag);el.textContent=text;return el;}
function write(id,text,error=false){$(id).textContent=text;$(id).dataset.error=error;}
const selected=()=>$('record').value==='live'?board:archive[Number($('record').value)];
const renderPixels=(canvas,pixels)=>canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),0,0);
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
}
function work(fn,message){try{fn();render();if(message)write('notice',message);}catch(error){write('notice',error.message,true);}}
function file(id,fn){$(id).onchange=async event=>{const f=event.target.files[0];event.target.value='';if(!f)return;try{await fn(f);}catch(error){write('audit',error.message,true);}};}
function send(name,blob){const el=node('a');el.download=`cross-plate-${name}`;el.href=URL.createObjectURL(blob);document.body.append(el);el.click();el.remove();setTimeout(()=>URL.revokeObjectURL(el.href),3000);}
function buffer(name,data,type){send(name,new Blob([data],{type}));}
function raster(){const canvas=node('canvas');canvas.width=width;canvas.height=height;return canvas;}
function photo(name,render){const canvas=raster();renderPixels(canvas,render(selected()));canvas.toBlob(blob=>send(name,blob),'image/png');}
$('mount').onclick=()=>work(()=>{board=spot($('sample').value,$('phase').value);$('record').value='live';$('preview').replaceChildren();},'Original dye fixture spotted.');
for(const action of actions)$(action).onclick=()=>work(()=>{board=act(board,action);},`${name[action]} recorded.`);
for(const [id,both] of [['preview-first',false],['preview-both',true]])$(id).onclick=()=>work(()=>{
  $('preview').replaceChildren(...forecast($('phase').value,both).map(result=>node('li',`${result.sample==='single'?'Single fixture':'Mixture fixture'} · ${result.spots.map(p=>`(${p.x}, ${p.y}) × ${p.amount}`).join(' · ')}`)));
},'Preview left the plate in place.');
$('archive').onclick=()=>work(()=>{if(archive.length>=40)throw new RangeError('This shift already holds forty plates.');archive.push(structuredClone(board));},'Original plate kept.');
$('dye-png').onclick=()=>photo('dye.png',stainPlate);$('front-png').onclick=()=>photo('front.png',frontPlate);
$('csv').onclick=()=>buffer('development.csv',csv(selected()),'text/csv');
$('json').onclick=()=>buffer('plate.json',JSON.stringify(selected(),null,2)+'\n','application/json');
$('save').onclick=()=>buffer('shift.json',save(board,archive),'application/json');
file('open',async f=>{
  const state=load(await f.text());board=state.board;archive=state.archive;
  $('sample').value=board.sample;$('phase').value=board.phase;$('record').value='live';$('preview').replaceChildren();render();write('audit','Original Cross Plate shift reopened.');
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
