import {COEFF_X,COEFF_Y,C_HOME,compositionSpots,contactFraction,fromRational} from './prep.mjs';
import {width,height} from './plate.mjs';

export const VIEW_SCALE=28;
// Dye teaching colors, distinct from the old single-channel photo red.
const DYE_COLOR={Q:[74,99,168],R:[192,57,61],W:[126,150,104]};
const BAND_FILL='rgba(233,186,79,0.42)';
const BAND_EDGE='#9c6b12';
const TOUCHED='rgba(40,34,66,0.55)';

// Plate raster pixel (x,y) -> canvas pixel (1+x, 14-y), then scaled.
const sx=x=>(1+x)*VIEW_SCALE;
const sy=y=>(14-y)*VIEW_SCALE;
const center=(x,y)=>({x:sx(x),y:sy(y)});

// Clip to the band polygon (separate path so fills and strokes reuse it).
function bandPath(ctx,c){
  const point=(k,x)=>{const y=(k-COEFF_X*x)/COEFF_Y;return [sx(x),sy(y)];};
  const polygon=[point(c,-1),point(c,17),point(c-9,17),point(c-9,-1)];
  ctx.beginPath();
  ctx.moveTo(polygon[0][0],polygon[0][1]);
  for(const p of polygon.slice(1))ctx.lineTo(p[0][0],p[0][1]);
  ctx.closePath();
}
function squarePath(ctx,x,y){
  const p=center(x,y);
  ctx.beginPath();
  ctx.rect(p.x-VIEW_SCALE/2,p.y-VIEW_SCALE/2,VIEW_SCALE,VIEW_SCALE);
}
function fillSpot(ctx,spot){
  for(const part of spot.components){
    const amount=fromRational(part.amount);
    const [cr,cg,cb]=DYE_COLOR[part.dye];
    const alpha=Math.min(0.95,0.28+0.67*Math.min(1,amount.valueOf()/4));
    ctx.fillStyle=`rgba(${cr},${cg},${cb},${alpha})`;
    squarePath(ctx,spot.x,spot.y);ctx.fill();
  }
}

// Main preparation canvas: real square spots, diagonal band, slanted contact
// edges, and after the press the actual remaining amounts in place.
export function drawPreparation(canvas,state,c,pressed){
  canvas.width=width*VIEW_SCALE;canvas.height=height*VIEW_SCALE;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#faf1cf';ctx.fillRect(0,0,canvas.width,canvas.height);
  // grid
  ctx.strokeStyle='rgba(120,100,40,0.18)';ctx.lineWidth=1;
  for(let i=0;i<=width;i++){ctx.beginPath();ctx.moveTo(i*VIEW_SCALE,0);ctx.lineTo(i*VIEW_SCALE,canvas.height);ctx.stroke();}
  for(let j=0;j<=height;j++){ctx.beginPath();ctx.moveTo(0,j*VIEW_SCALE);ctx.lineTo(canvas.width,j*VIEW_SCALE);ctx.stroke();}

  const spots=compositionSpots(state);
  if(pressed){
    // Remaining plate: each component keeps only its untouched fraction.
    for(const spot of pressed.spots){
      for(const part of spot.components){
        const left=fromRational(part.left);
        if(left.isZero)continue;
        const [cr,cg,cb]=DYE_COLOR[part.dye];
        const alpha=Math.min(0.95,0.28+0.67*Math.min(1,left.valueOf()/4));
        ctx.fillStyle=`rgba(${cr},${cg},${cb},${alpha})`;
        squarePath(ctx,spot.x,spot.y);ctx.fill();
      }
      ctx.save();bandPath(ctx,fromRational(pressed.c));ctx.clip();
      ctx.fillStyle=TOUCHED;squarePath(ctx,spot.x,spot.y);ctx.fill();
      ctx.restore();
    }
  }else{
    for(const spot of spots){
      fillSpot(ctx,spot);
      // Contact region preview geometry (no collection strip is shown before
      // the press — only where the band would touch).
      if(c){
        const f=contactFraction(spot.x,spot.y,c);
        if(!f.isZero){
          ctx.save();bandPath(ctx,c);ctx.clip();
          ctx.fillStyle='rgba(255,255,255,0.28)';squarePath(ctx,spot.x,spot.y);ctx.fill();
          ctx.restore();
        }
      }
    }
  }
  // The single fixed-width translatable band with its two slanted edges.
  if(c){
    ctx.save();
    bandPath(ctx,c);
    ctx.fillStyle=BAND_FILL;ctx.fill();
    ctx.restore();
    // stroke outside the clip so the full slanted contact edges stay visible
    ctx.lineWidth=2;ctx.strokeStyle=BAND_EDGE;
    for(const k of [c,c-9]){
      ctx.beginPath();
      const a=[sx(-1),sy((k-COEFF_X*-1)/COEFF_Y)],b=[sx(17),sy((k-COEFF_X*17)/COEFF_Y)];
      ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
    }
  }
}

// The actual handed-over strip: what the band lifted, with real transferred
// amounts per component. Drawn only after a real press; before that the canvas
// carries an explicit placeholder instead of any collection strip.
export function drawStrip(canvas,press){
  canvas.width=width*VIEW_SCALE;canvas.height=height*VIEW_SCALE;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#f6efd8';ctx.fillRect(0,0,canvas.width,canvas.height);
  if(!press){
    ctx.fillStyle='rgba(100,88,60,0.55)';
    ctx.font='20px system-ui, sans-serif';
    ctx.textAlign='center';
    ctx.fillText('No strip collected before the real press',canvas.width/2,canvas.height/2);
    return;
  }
  const c=fromRational(press.c);
  ctx.save();bandPath(ctx,c);ctx.clip();
  ctx.fillStyle=BAND_FILL;ctx.fillRect(0,0,canvas.width,canvas.height);
  for(const spot of press.spots){
    for(const part of spot.components){
      const taken=fromRational(part.taken);
      if(taken.isZero)continue;
      const [cr,cg,cb]=DYE_COLOR[part.dye];
      const alpha=Math.min(0.95,0.3+0.65*Math.min(1,taken.valueOf()/4));
      ctx.fillStyle=`rgba(${cr},${cg},${cb},${alpha})`;
      squarePath(ctx,spot.x,spot.y);ctx.fill();
    }
  }
  ctx.restore();
  // full slanted edges stroked outside the clip
  ctx.lineWidth=2;ctx.strokeStyle=BAND_EDGE;
  for(const k of [c,c-9]){
    ctx.beginPath();
    const a=[sx(-1),sy((k-COEFF_X*-1)/COEFF_Y)],b=[sx(17),sy((k-COEFF_X*17)/COEFF_Y)];
    ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  }
}
export {C_HOME};
