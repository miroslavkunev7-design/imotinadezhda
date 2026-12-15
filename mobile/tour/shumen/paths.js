// Distances in metres, headings clockwise from Blender +Y. Grid coordinates are
// only used to find a safe route. The camera moves continuously between them.
import data from './building.json';
import { nodes } from './coordinates.json';
import { clamp, ease, radians } from './lens';

export const distance = (a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export const mix = (a,b,t)=>a+(b-a)*t;
export const lerp = (a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
export const angle = (a,b)=>Math.atan2(b[0]-a[0],b[1]-a[1])/radians;
export const unitFor = (level,side)=>2*(level-1)+side;
export const inBox = (p,b,margin=0)=>p[0]>=b[0]-margin&&p[0]<=b[1]+margin&&p[1]>=b[2]-margin&&p[1]<=b[3]+margin;
export const eyeHeight=1.60;
export const planeZ=(level,p,exact=false)=>level?data.levels[level]:ground(p[0],p[1],exact);
const R=0.195, cell=.05;

// The three approach slabs are not planar. Match the diagonal used by
// the site mesh rather than bilinearly warping a rectangular height field.
// The corners are ordered SW, SE, NW, NE in the plan's coordinate system.
function slab(u,v,sw,se,nw,ne){
  return u>=v?sw+(se-sw)*u+(ne-se)*v:sw+(nw-sw)*v+(ne-nw)*u;
}
const east=y=>y< -1.20?Math.min(.795,.35+.445*(-1.20-y)/8.4):
  y<=4.4?.35-.215*(y+1.2)/5.6:.135-clamp(.065*(y-10)/3.3,0,.065);
const grade=y=>y<-.5?mix(.80,.35,clamp((y+8.5)/8,0,1)):
  y<4.5?mix(.35,.135,(y+.5)/5):mix(.135,.010,clamp((y-4.5)/4.6,0,1));

export function ground(x,y,exact=false){
  // The lobby ends at the rear wall, not above the pavement outside.
  if(x>=9.30&&x<14.20&&y>6.04&&y<11.80)return .25;
  if(x>=14.20){
    if(y<=-9.6)return .795;
    if(y<1.65&&x<16.35){
      const u=(x-14.20)/2.15;
      const a=y<-1.2?-9.60:y<0?-1.2:0;
      const b=y<-1.2?-1.20:y<0?0:1.65;
      const edge=t=>t<=0?.797-.005*(t+9.60)/9.60:east(t);
      return slab(u,(y-a)/(b-a),edge(a),east(a),edge(b),east(b));
    }
    const r=Math.hypot(x-14.2,y-7.15);
    if(r<2.77){
      // The head starts rising before the foot is on the 10 cm step.
      // Floor markers, by contrast, sit directly on the stone.
      const step=data.walk.step;
      if(y>step[2]&&y<step[3]&&x<step[1]+.23){
        const t=exact?Number(x<=step[1]+.00025):ease(clamp(.5+(step[1]-x)/.46,0,1));
        return mix(.15,step[4],t);
      }
      const t=exact?Number(r<=2.72):ease(clamp((2.77-r)/.15,0,1));
      return mix(east(y),.15,t);
    }
    return east(y);
  }
  if(x>=0){
    if(y>=11.80){
      if(x<=11.8)return .010+.002*(y-11.8)/2.55;
      const a=y<13.3?11.8:13.3,b=y<13.3?13.3:14.35;
      return slab((x-11.8)/2.4,(y-a)/(b-a),.010,east(a),.012,east(b));
    }
    if(y>=0)return .011;
    const end=x<4.10?-2.10:x<10.98?-1.65:0;
    return mix(.797,.792,clamp((y+9.60)/(9.60+end),0,1));
  }
  if(x< -4.4){
    if(x< -5.66&&y> -13.1&&y< -8.5){
      const u=clamp((x+7.05)/1.39,0,1);
      if(y< -12.50)return slab(u,(y+13.1)/.60,.80,.80,.70,.80);
      if(y> -9.10)return slab(u,(y+9.10)/.60,.70,.80,.80,.80);
      return .70+.10*u;
    }
    return grade(y);
  }
  if(y<=-9.6)return .795;
  if(y<-.5){
    const a=y< -8.5?-9.6:y< -2.1?-8.5:-2.1;
    const b=y< -8.5?-8.5:y< -2.1?-2.1:-.5;
    const west=t=>t<=-2.1?.797-.005*(t+9.6)/7.5:.348;
    return slab((x+4.4)/4.4,(y-a)/(b-a),grade(a),west(a),grade(b),west(b));
  }
  return grade(y)-.002;
}

// Clear areas from the original dimension chains. Door jambs are cut through
// the gaps separately. The shell and all door widths are shared by both modes.
export const rooms={
  a3_living:[[.35,3.75,-.15,6.18]],
  a3_entry:[[2.65,9.20,6.30,7.80]],
  a3_bath:[[.35,2.53,6.30,8.23]],
  a3_util:[[8.30,9.20,7.92,9.95]],
  a3_bed5:[[.35,4.23,8.35,11.45],[2.65,4.23,7.92,8.35]],
  a3_bed4:[[4.35,8.18,7.92,11.45]],
  a3_balcony:[[.085,3.65,-2.015,-.50],[3.65,4.015,-2.015,-1.65]],
  a3_loggia:[[8.53,11.,10.30,11.72]],
  a4_entry:[[6.30,11.85,4.55,6.05]],
  a4_living:[[4.,7.4,-1.3,4.43],[4.,6.18,4.43,5.03]],
  a4_utility:[[4.,6.18,5.15,6.05]],
  a4_balcony:[[7.75,10.88,-1.55,0]],
  a4_bed1:[[7.52,10.63,.35,4.43]],
  a4_bed2:[[10.75,13.85,.35,4.08],[10.75,11.85,4.08,4.43]],
  a4_bath:[[11.97,13.85,4.20,6.05]],
};
export function where(p,level){
  const [x,y]=p;
  if(!level){
    if(x>14.27&&x<17.45&&y>5.16&&y<9.5)return 'ext_entry';
    if(x>14.28&&y>10)return 'ext_yard';
    if(x>14.28&&y> -5.3)return 'ext_side';
    if(y>11.78)return 'ext_rear';
    if(x<0&&y>4)return 'ext_shop';
    if(x<0&&y> -4.8)return 'ext_cafe';
    if(y< -3||x<9.3||x>14.28||y<6.15)return x<.45?'ext_street':'ext_front';
    return x>11.7?'lobby_entry':'lobby_mid';
  }
  for(const [name,areas] of Object.entries(rooms)){
    if(areas.some(box=>inBox(p,box,.06))){
      if(name==='a3_living')return y>4.55?'a3_kitchen':y>2.7?'a3_dining':name;
      if(name==='a3_entry'&&x<6.05)return 'a3_corridor';
      if(name==='a4_living'&&y>1.92)return 'a4_kitchen';
      if(name==='a4_entry'&&x<9.5)return 'a4_hall';
      return name;
    }
  }
  if(y<-.1)return x<3.75?'a3_balcony':'a4_balcony';
  if(x>8.12&&y>10.25)return 'a3_loggia';
  if(y<6.20&&x>=3.9)return 'a4_entry';
  if(x<9.30)return 'a3_entry';
  return 'f'+level+'_hall';
}

export function doorsOn(level,furnished){
  const result=[];
  const add=(code,door,kind,role,thickness=.25)=>{
    const horizontal=Math.abs(door.pivot[0]-door.center[0])>Math.abs(door.pivot[1]-door.center[1]);
    const [x,y]=door.center;
    const c=horizontal?[0,1]:[1,0];
    const half=door.width*.5-(kind==='balcony'?.068:.035);
    const deep=thickness*.5+.035;
    const aperture=horizontal?[x-half,x+half,y-deep,y+deep]:[x-deep,x+deep,y-half,y+half];
    const radius=door.width-(kind==='balcony'?.14:0);
    const axis=horizontal?[Math.sign(x-door.pivot[0]),0]:[0,Math.sign(y-door.pivot[1])];
    const phi=door.degrees*radians;
    const end=[door.pivot[0]+radius*(Math.cos(phi)*axis[0]-Math.sin(phi)*axis[1]),
      door.pivot[1]+radius*(Math.sin(phi)*axis[0]+Math.cos(phi)*axis[1])];
    result.push({...door,code,kind,role,normal:c,aperture,end,level});
  };
  if(!level)add('entry',data.entry,'entry','entrance',.38);
  else{
    for(const n of [2*level-1,2*level])add('u'+n,data.units[n],'unit',n);
    for(const [code,d] of Object.entries(data.balconies)){
      if(Math.ceil(Number(code[1])/2)===level)add(code,d,'balcony',code.replace(/^a\d/,'a'+(Number(code[1])%2?3:4)),.35);
    }
    if(furnished)for(const [id,d] of Object.entries(data.interior))
      add('f'+level+'_'+id,d,'inside',id,.12);
  }
  return result;
}

export const side=(p,d)=>(p[0]-d.center[0])*d.normal[0]+(p[1]-d.center[1])*d.normal[1];
export const atDoor=(p,d)=>Math.abs((p[1]-d.center[1])*d.normal[0]-(p[0]-d.center[0])*d.normal[1]);
export function crossings(a,b,doors){
  const events=[];
  for(const door of doors){
    const from=side(a,door),to=side(b,door);
    if(from*to>0||Math.abs(from-to)<.00001)continue;
    const t=from/(from-to);
    if(atDoor(lerp(a,b,t),door)<door.width/2+.03)events.push({door,t});
  }
  return events.sort((p,q)=>p.t-q.t);
}
function inPoly(x,y,poly){
  let inside=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [a,b]=poly[i],[c,d]=poly[j];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
  }
  return inside;
}
export function pointLineDistance(x,y,[u,v],[p,q]){
  const a=p-u,b=q-v,k=clamp(((x-u)*a+(y-v)*b)/(a*a+b*b||1),0,1);
  return Math.hypot(x-u-k*a,y-v-k*b);
}
export const along=(door,depth,shift=0)=>[
  door.center[0]+door.normal[0]*depth+door.normal[1]*shift,
  door.center[1]+door.normal[1]*depth+door.normal[0]*shift,
];

class MinHeap {
  constructor(){this.ids=[];this.weights=[]}
  push(id,w){
    let i=this.ids.length;
    while(i>0){
      const p=(i-1)>>1;
      if(this.weights[p]<=w)break;
      this.weights[i]=this.weights[p];
      this.ids[i]=this.ids[p];
      i=p;
    }
    this.weights[i]=w; this.ids[i]=id;
  }
  pop(){
    const first=this.ids[0],id=this.ids.pop(),w=this.weights.pop();
    const length=this.ids.length;
    if(!length)return first;
    let i=0;
    while(i*2+1<length){
      let j=i*2+1;
      if(j+1<length&&this.weights[j+1]<this.weights[j])j++;
      if(this.weights[j]>=w)break;
      this.weights[i]=this.weights[j]; this.ids[i]=this.ids[j];
      i=j;
    }
    this.weights[i]=w;this.ids[i]=id;
    return first;
  }
}

// A similar field is shared by the three residential floors. The public walk
// stops at the pavement, the handrails and the walls of the elevator shaft.
// Long outdoor clicks can span most of the 5 cm grid. Use the visible
// corners around the building, fence, planting beds and entrance first.
// Every edge (including those from the visitor and to the exact clicked
// point) must be unobstructed. If a corner cannot be reached, the normal
// fine grid below remains available, including on the stairs and in the lift.
const outsideCorners=[
  [-6.20,-1.15],[-3.59,-1.21],[-3.60,5.20],[-6.05,5.19],
  [-.90,-2.87],[4.94,-2.59],[10.70,-2.55],[11.70,-.74],
  [15.93,-.82],[15.88,5.07],[15.89,6.98],[15.88,9.26],
  [15.97,12.44],[-.94,12.49],[12.55,7.15],[10.40,7.12],[15.89,-8.25]
];
function outsideRoute(field,start,end){
  const points=outsideCorners;
  const n=points.length;
  if(!field.visibility){
    const graph=field.visibility=points.map(()=>[]);
    for(let i=0;i<n;i++)for(let j=0;j<i;j++){
      if(!field.clear(points[i],points[j],false,58))continue;
      const length=distance(points[i],points[j]);
      graph[i].push([j,length]);graph[j].push([i,length]);
    }
  }
  // Shortest path on this small visibility graph. A slight cost per
  // bend avoids adding a turn to save just a few centimetres.
  const costs=new Float64Array(n).fill(Infinity);
  const previous=new Int8Array(n).fill(-1);
  const used=new Uint8Array(n);
  for(let i=0;i<n;i++)if(field.clear(start,points[i],false,43))costs[i]=distance(start,points[i]);
  let best=Infinity,last=-1;
  for(;;){
    let index=-1,value=best;
    for(let i=0;i<n;i++)if(!used[i]&&costs[i]<value){index=i;value=costs[i]}
    if(index<0)break;
    used[index]=1;
    const reach=value+distance(points[index],end);
    if(reach<best&&field.clear(points[index],end,false,43)){
      best=reach;last=index;
    }
    for(const [j,length] of field.visibility[index]){
      const cost=value+length+.10;
      if(cost<costs[j]){costs[j]=cost;previous[j]=index}
    }
  }
  if(last<0)return null;
  const result=[end];
  for(let i=last;i>=0;i=previous[i]){
    const p=points[i];
    if(distance(p,start)>.001&&distance(p,end)>.001)result.push(p);
  }
  result.push(start);
  return result.reverse();
}

// The production bundle includes compressed walkable areas, generated
// directly from this constructor by tools/tour/navigation.cjs. The source
// version stays usable without a preprocessing step in tests and tools.
const packedFields=typeof WALK_FIELDS==='undefined'?null:WALK_FIELDS;
function decodeField(index,bytes,width){
  const [base,encoded]=packedFields[index];
  const runs=atob(encoded);
  let cursor=0;
  for(let i=0;i<runs.length;){
    let n=0,shift=0,byte;
    do{
      byte=runs.charCodeAt(i++);
      n|=(byte&127)<<shift;
      shift+=7;
    }while(byte>=128);
    bytes.fill(runs.charCodeAt(i++),cursor,cursor+n);
    cursor+=n;
  }
  if(cursor!==bytes.length)throw Error('Navigation grid');
  for(let i=width;i<bytes.length;i++)bytes[i]^=bytes[i-width];
  if(base>=0){
    const parent=grid(Math.ceil(base/4),!!((base-1)&2),!!((base-1)&1));
    for(let i=0;i<bytes.length;i++)bytes[i]^=parent.clearance[i]|(parent.ok[i]===2?128:0);
  }
}

export class PathGrid {
  constructor(level,furnished,entryHeld){
    this.level=level;
    this.furnished=furnished;
    this.origin=level?[0,-2.5]:[-7.5,-13.6];
    this.stride=level?300:540;
    this.height=level?300:580;
    const count=this.stride*this.height;
    const ok=this.ok=new Uint8Array(count);
    this.doors=doorsOn(level,furnished);
    if(packedFields){
      const index=level?1+(level-1)*4+(furnished?2:0)+(entryHeld?1:0):0;
      const cells=this.clearance=new Uint8Array(count);
      decodeField(index,cells,this.stride);
      for(let i=0;i<count;i++){
        const v=cells[i];
        ok[i]=v===0?0:(v>>7)+1;
        cells[i]=v&127;
      }
      return;
    }
    const stamp=(box,value=1,test=null)=>{
      const x1=Math.max(0,Math.floor((box[0]-this.origin[0])/cell));
      const x2=Math.min(this.stride-1,Math.ceil((box[1]-this.origin[0])/cell));
      for(let j=Math.max(0,Math.floor((box[2]-this.origin[1])/cell));
            j<=Math.min(this.height-1,Math.ceil((box[3]-this.origin[1])/cell));j++){
        const y=this.origin[1]+j*cell;
        for(let i=x1;i<=x2;i++){
          const x=this.origin[0]+i*cell;
          if(x<box[0]-.0001||x>box[1]+.0001||y<box[2]-.0001||y>box[3]+.0001)continue;
          if(!test||test(x,y))ok[j*this.stride+i]=value;
        }
      }
    };
    for(const box of data.walk.halls[level?'F'+level:'G'])stamp(box);
    stamp(data.elevator.threshold);stamp(data.elevator.bounds);
    // The grab rail on the left and the outer edge of the skirting are
    // proud of the shaft lining. Leave room for a shoulder in the car.
    stamp([9.56,9.62,8.45,9.78],0);
    if(level){
      for(const list of Object.values(rooms))for(const box of list)stamp(box);
      for(const box of data.walk.thresholds)stamp(box);
      for(const d of doorsOn(level,true)){
        if(d.kind==='inside'||d.kind==='balcony')stamp(d.aperture);
      }
      // The lower window return of the loggia, the video intercom and
      // the folds at the exposed edges of the beds extend beyond the
      // rectangles measured at floor level in the architectural plan.
      stamp([8.55,11.03,10.30,10.355],0);
      if(furnished){
        stamp([11.12,11.36,6.01,6.06],0);
        for(const edge of [[1.05,2.65,9.35,9.43],[4.37,6.37,8.86,8.92],
                           [8.60,10.63,2.98,3.04],[11.82,13.85,1.60,1.67]])stamp(edge,0);
      }
      if(furnished)for(const f of data.furniture){
        if(f.rect)stamp(f.rect,0);
        else if(f.circle){
          const [x,y,r]=f.circle;
          stamp([x-r,x+r,y-r,y+r],0,(a,b)=>Math.hypot(a-x,b-y)<=r);
        }else if(f.poly){
          const x=f.poly.map(p=>p[0]),y=f.poly.map(p=>p[1]);
          stamp([Math.min(...x),Math.max(...x),Math.min(...y),Math.max(...y)],0,
            (a,b)=>inPoly(a,b,f.poly));
        }
      }
    }else{
      for(const rect of [[-6.94,18.76,-13.05,-2.15],[4.12,18.76,-2.16,-1.70],
         [11.,18.76,-1.71,-.08],[-6.94,-.06,-2.20,14.24],[-6.94,18.76,11.85,14.24],
         [14.25,18.76,-.15,14.24],data.walk.entry])stamp(rect);
      for(const r of [[14.23,15.25,0,4.5],[14.23,15.25,9.82,11.65],
          // The parked estate car occupies the southeast corner of the court.
          [16.36,18.57,-13.43,-8.81],[-5.62,-4.21,-.5,4.30],[-6.90,-6.55,4.5,4.78]])stamp(r,0);
      stamp([13.10,14.05,11.84,11.91],0);
      for(const y of [5.92,8.38])stamp([14.3,15.2,y-.46,y+.46],0,
        (a,b)=>Math.hypot(a-14.76,b-y)<.41);
    }
    // Reserve room for the opened leaves, including a hand's breadth by each handle.
    for(const d of this.doors){
      // A's front door swings towards the utility room. This leaf is managed
      // dynamically so the passage becomes available again when it closes.
      if(!entryHeld&&d.kind==='unit'&&d.role%2===1)continue;
      const [x,y]=d.pivot,[u,v]=d.end;
      if(d.kind==='unit'||d.kind==='entry'){
        // A lever projects beyond the plane of the open entrance leaf.
        const near=lerp(d.pivot,d.end,.69),far=lerp(d.pivot,d.end,.93);
        stamp([Math.min(x,u)-.14,Math.max(x,u)+.14,Math.min(y,v)-.14,Math.max(y,v)+.14],
          0,(a,b)=>pointLineDistance(a,b,near,far)<.115);
      }
      stamp([Math.min(x,u)-.06,Math.max(x,u)+.06,Math.min(y,v)-.06,Math.max(y,v)+.06],
        0,(a,b)=>pointLineDistance(a,b,d.pivot,d.end)<.039);
    }
    // Chamfer distance transform. Keep the centre of a person away from solid
    // geometry even at a concave corner or when two walls meet diagonally.
    const dist=this.clearance=new Uint16Array(count);
    const w=this.stride;
    for(let i=0;i<count;i++){
      if(ok[i])dist[i]=Math.min(110,dist[i-1]+10,dist[i-w]+10,dist[i-w-1]+14,dist[i-w+1]+14);
    }
    for(let i=count-1;i>=0;i--){
      if(!ok[i])continue;
      dist[i]=Math.min(dist[i],dist[i+1]+10,dist[i+w]+10,dist[i+w+1]+14,dist[i+w-1]+14);
      ok[i]=Number(dist[i]>=Math.round(R*10/cell));
      if(!ok[i])continue;
      // 1 = level floor, 2 = car and its threshold. Only the finite
      // rectangle of the shaft is conditional, never the rear walkway or
      // the loggia on the other side. Share the same mask with the route
      // search and the checks between its corners.
      const y=this.origin[1]+Math.floor(i/w)*cell;
      if(y<7.7||y>10.25)continue;
      const x=this.origin[0]+(i%w)*cell;
      if(insideLiftTrack(x,y))ok[i]=2;
      if(x>11.30&&y>landingEdge(level,[x,y])+.00001)ok[i]=0;
    }
    // A bit of floor behind a bed or planter may have enough clearance
    // locally but no path back to a door. Never place the visitor in an
    // isolated pocket when switching finishes or opening a shared link.
    if(level&&furnished){
      const queue=new Uint32Array(count);
      let end=0;
      const visit=i=>{
        if(ok[i]&&ok[i]<4){ok[i]|=4;queue[end++]=i}
      };
      visit(this.idx(data.elevator.center));
      // The store is temporarily separated by apartment A's open leaf.
      if(entryHeld)visit(this.idx(roomTarget('a3_util')));
      for(let j=0;j<end;j++){
        const i=queue[j];
        visit(i+1);visit(i-1);visit(i+w);visit(i-w);
      }
      for(let i=0;i<ok.length;i++)ok[i]=ok[i]&4?ok[i]&3:0;
    }
  }
  idx([x,y]){return Math.round((x-this.origin[0])/cell)+this.stride*Math.round((y-this.origin[1])/cell)}
  point(i){return [this.origin[0]+i%this.stride*cell,this.origin[1]+Math.floor(i/this.stride)*cell]}
  valid(p,cabin=false){
    if(p[0]<=this.origin[0]||p[0]>=this.origin[0]+this.stride*cell||
       p[1]<=this.origin[1]||p[1]>=this.origin[1]+this.height*cell)return false;
    const flag=this.ok[this.idx(p)];
    return !!flag&&(cabin||flag===1&&!insideLiftTrack(p[0],p[1]))&&p[1]<=landingEdge(this.level,p)+1e-6;
  }
  nearest(p,limit=1.1,cabin=false,test=null){
    if(this.valid(p,cabin)&&(!test||test(p)))return p;
    const center=this.idx(p);
    let best=null, dist=limit;
    const n=Math.ceil(limit/cell)+1;
    for(let dy=-n;dy<=n;dy++){
      for(let dx=-n;dx<=n;dx++){
        const id=center+dx+this.stride*dy;
        if(!this.ok[id])continue;
        const pos=this.point(id);
        const d=distance(p,pos);
        if(d<=dist&&this.valid(pos,cabin)&&(!test||test(pos))){
          best=pos;dist=d;
        }
      }
    }
    return best;
  }
  clear(a,b,cabin=false,minimum=39){
    const w=this.stride;
    const ax=(a[0]-this.origin[0])/cell, ay=(a[1]-this.origin[1])/cell;
    const bx=(b[0]-this.origin[0])/cell, by=(b[1]-this.origin[1])/cell;
    let x=Math.round(ax),y=Math.round(ay);
    const tx=Math.round(bx),ty=Math.round(by);
    const stepx=Math.sign(bx-ax),stepy=Math.sign(by-ay);
    const dx=stepx===0?Infinity:1/Math.abs(bx-ax);
    const dy=stepy===0?Infinity:1/Math.abs(by-ay);
    let nextX=stepx===0?Infinity:Math.abs(x+.5*stepx-ax)*dx;
    let nextY=stepy===0?Infinity:Math.abs(y+.5*stepy-ay)*dy;
    const check=(col,row)=>{
      const i=row*w+col;
      return this.clearance[i]>=minimum&&(this.ok[i]===1||cabin&&this.ok[i]===2);
    };
    // Exact grid traversal also catches grazing contacts shorter than one sample.
    while(true){
      if(!check(x,y))return false;
      if(x===tx&&y===ty)return true;
      if(x!==tx&&y!==ty&&Math.abs(nextX-nextY)<1e-8){
        if(!check(x+stepx,y)||!check(x,y+stepy))return false;
        x+=stepx;y+=stepy;nextX+=dx;nextY+=dy;
      }else if(y===ty||x!==tx&&nextX<nextY){
        x+=stepx;nextX+=dx;
      }else{y+=stepy;nextY+=dy}
    }
  }
  route(start,point,{cabin=false,limit=.9,test=null}={}){
    const a=this.nearest(start,.7,cabin),b=this.nearest(point,limit,cabin,test);
    if(!a||!b)return null;
    if(this.clear(a,b,cabin,44)||distance(a,b)<cell)return [a,b];
    if(!this.level&&!cabin&&distance(a,b)>4){
      const around=outsideRoute(this,a,b);
      if(around)return around;
    }
    const from=this.idx(a),to=this.idx(b),w=this.stride;
    const costs=new Float32Array(this.ok.length);
    const prev=new Int32Array(this.ok.length),done=new Uint8Array(this.ok.length);
    const heap=new MinHeap();
    const allows=i=>this.ok[i]===1||cabin&&this.ok[i]===2;
    heap.push(from,0);prev[from]=from;
    const offsets=[1,-1,w,-w,w+1,w-1,1-w,-1-w];
    while(heap.ids.length){
      const i=heap.pop();
      if(done[i])continue;
      if(i===to)break;
      done[i]=1;
      for(let d=0;d<8;d++){
        const id=i+offsets[d];
        if(done[id]||!allows(id))continue;
        if(d>=4&&(!allows(i+(d%2?-1:1))||!allows(i+(d>5?-w:w))))continue;
        const clearance=this.clearance[id];
        const score=costs[i]+(d>=4?1.414214:1)+Math.max(0,69-clearance)*.014;
        if(!prev[id]||score<costs[id]){
          prev[id]=i;
          costs[id]=score;
          heap.push(id,score+Math.hypot(id%w-to%w,Math.floor(id/w)-Math.floor(to/w)));
        }
      }
    }
    if(!prev[to])return null;
    const points=[b];
    for(let i=prev[to];i!==from;i=prev[i])points.push(this.point(i));
    points.push(a);
    const result=[a];
    // Pull a taut line across open floor. A small clearance preference prevents
    // grazing the jambs. Keep both sides of every narrow corner.
    for(let i=points.length-1;i>0;){
      let next=i-1;
      for(let j=0;j<i-1;j++){
        if(this.clear(points[i],points[j],cabin,42)){next=j;break}
      }
      result.push(points[next]);i=next;
    }
    return result;
  }
}

const cache=new Map();
export function grid(level,furnished,entryHeld=false){
  const key=level+'_'+(level&&furnished?1:0)+(entryHeld?'_open':'');
  if(!cache.has(key))cache.set(key,new PathGrid(level,!!level&&furnished,entryHeld));
  return cache.get(key);
}

export function roomTarget(id){
  // Take one extra step clear of the lift. The two apartment doors and
  // the control panel now fit into a single horizontal view.
  if(/^f[1-3]_hall$/.test(id))return [12.25,7.18];
  const pos=nodes[id];
  return pos?[pos[0],pos[1]]:null;
}
export function curve(points,field,cabin=false){
  if(points.length<3)return points;
  const smooth=[points[0]];
  for(let i=1;i<points.length-1;i++){
    const a=points[i-1],k=points[i],b=points[i+1];
    const r=Math.min(field.level?.44:1.24,distance(a,k)*.42,distance(k,b)*.42);
    const start=lerp(k,a,r/(distance(a,k)||1)),end=lerp(k,b,r/(distance(k,b)||1));
    const arc=[];
    let valid=true;
    const segments=r>.55?12:6;
    for(let j=0;j<=segments;j++){
      const t=j/segments,p=lerp(lerp(start,k,t),lerp(k,end,t),t);
      if(!field.valid(p,cabin)){valid=false;break}
      arc.push(p);
    }
    if(valid)smooth.push(...arc);else smooth.push(k);
  }
  smooth.push(points[points.length-1]);
  return smooth.some((p,i)=>i>0&&!field.clear(smooth[i-1],p,cabin))?points:smooth;
}

function insideLiftTrack(x,y){
  return x>9.39&&x<10.83&&y>7.8001&&y<10.02;
}
const joinY=7.65,cornerY=10.25,midX=12.60, radius=.645;
const leg=cornerY-joinY;
export const stepsLength=leg*2+radius*Math.PI;
// The last flat part of the landing is different for all four landings.
// Do not let a level path cut across a riser. Enter a flight only when the
// visitor is aligned with it, at the exact same x/y as the previous frame.
export function landingEdge(level,[x,y]){
  if(y<joinY||y>cornerY||x<11.32||x>13.89)return Infinity;
  const down=x>=midX;
  const f=data.stairs[level-Number(down)]?.flights[Number(down)];
  if(!f)return Infinity;
  return down?f.y0-f.n*f.t:f.y0-.135;
}
export function stairAt(level,p){
  const [x,y]=p;
  const down=x>=midX;
  const side=(x-midX)*(down?-1:1)+radius;
  if(Math.abs(side)>.3200001||!Number.isFinite(landingEdge(level,p)))return null;
  const d=down?stepsLength-(y-joinY):y-joinY;
  return {floor:level-Number(down),d,side};
}
export function stepPosition(floor,progress,lateral=0){
  const flight=data.stairs[floor];
  const d=clamp(progress,0,stepsLength), r=radius-lateral;
  const up=d<leg;
  if(up||d>=stepsLength-leg){
    const details=flight.flights[up?0:1];
    const y=joinY+(up?d:stepsLength-d);
    const fraction=clamp((up?y-details.y0+.135:details.y0-y)/(up?cornerY-details.y0+.135:details.t*details.n),0,1);
    const z=mix(details.z0,details.z1,fraction);
    return {p:[midX+(up?-r:r),y],z,yaw:up?0:180};
  }
  const theta=(d-leg)/radius;
  const z=mix(flight.winders[0],flight.winders[3],clamp((theta/Math.PI-.09)/.82,0,1));
  return {p:[midX-r*Math.cos(theta),cornerY+r*Math.sin(theta)],z,yaw:theta/radians};
}
export function projectStairs(p){
  const [x,y]=p;
  if(y<=cornerY)return x<midX?clamp(y-joinY,0,leg):stepsLength-clamp(y-joinY,0,leg);
  return leg+radius*Math.atan2(y-cornerY,midX-x);
}
// Inverse of stepPosition, including the three turning treads. The outer
// 32 cm on either side leave room for the wall and handrail.
export function stairOffset([x,y],d){
  const r=d<leg?midX-x:d>stepsLength-leg?x-midX:Math.hypot(x-midX,y-cornerY);
  return clamp(radius-r,-.32,.32);
}
export function heightLevel(z){
  return data.levels.reduce((best,h,i)=>Math.abs(z-h)<Math.abs(z-data.levels[best])?i:best,0);
}
