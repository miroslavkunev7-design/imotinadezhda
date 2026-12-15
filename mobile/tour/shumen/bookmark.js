// A shared link contains only the visitor's view. Every coordinate must be
// valid for this room, floor and furniture layout before it can move the camera.
import {levels} from './building.json';
import {delta,clamp} from './lens';
import {where,eyeHeight,planeZ,side,atDoor,distance,stepsLength} from './paths';

const read=(params,key,lo,hi,def)=>{
  const raw=params.get(key);
  return raw!==null&&raw.trim()!==''&&Number.isFinite(+raw)?clamp(+raw,lo,hi):def;
};

export function writePosition(q,w,lite=false){
  const s=w.state;
  if(!lite){
    if(w.stairs){
      // The sign records which landing we left, including when descending.
      q.set('step',((w.level===w.stairs.floor?1:-1)*w.stairs.d).toFixed(4));
      q.set('offset',w.stairs.side.toFixed(3));
    }else{
      q.set('x',s.x.toFixed(4));q.set('y',s.y.toFixed(4));
      if(w.isInLift||w.liftHere)q.set('lift','1');
    }
    const opened=w.doorList.filter(d=>s.doors[d.code]>.5);
    if(opened.length)q.set('open',opened.map(d=>d.code).join('.'));
  }
  q.set('yaw',delta(0,s.yaw).toFixed(1));
  q.set('pitch',s.pitch.toFixed(1));
  q.set('zoom',s.zoom.toFixed(3));
}

export function readPosition(params,w,start,lite=false){
  if(!params.has('scene')||params.get('orbit')==='1')return;
  const s=w.state;
  if(!lite){
    if(w.stairs){
      const d=read(params,'step',.001-stepsLength,stepsLength-.001,w.stairs.d);
      w.level=w.stairs.floor+Number(d<0);
      w.stairs.d=Math.max(.001,Math.abs(d));
      w.stairs.side=read(params,'offset',-.32,.32,0);
      w.setStairPose(0);
    }else if(params.has('x')&&params.has('y')){
      const p=[params.get('x'),params.get('y')].map(t=>t.trim()===''?NaN:Number(t));
      const cabin=params.get('lift')==='1';
      // Mobile buttons can be pressed in mid-ride. Reopen at a complete
      // landing with the cabin at the correct height, never in the shaft.
      const place=where(p,w.level);
      const lobby=!w.level&&cabin&&start==='lobby_entry'&&place==='lobby_mid';
      if(p.every(Number.isFinite)&&w.field.valid(p,cabin)&&(place===start||lobby)){
        if(cabin)Object.assign(s.lift,{height:levels[w.level],level:w.level,display:w.level,gap:1});
        s.x=p[0];s.y=p[1];s.z=planeZ(w.level,p)+eyeHeight;
      }
    }
    const open=new Set((params.get('open')||'').slice(0,384).split('.'));
    for(const d of w.doorList){
      const inFrame=Math.abs(side(w.p,d))<.32&&atDoor(w.p,d)<d.width/2+.06;
      // Do not open the entrance across a visitor standing in the utility doorway.
      const inLeaf=d.kind==='unit'&&d.role%2===1&&distance(w.p,d.pivot)<d.width+.16&&
        side(w.p,d)<0&&Math.abs(w.p[1]-d.pivot[1])<.17;
      if(inFrame||open.has(d.code)&&!inLeaf)s.doors[d.code]=1;
    }
    w.describe();
  }
  s.yaw=read(params,'yaw',-360,360,s.yaw);
  s.pitch=read(params,'pitch',-85,85,s.pitch);
  s.zoom=read(params,'zoom',.78,2.4,s.zoom);
}
