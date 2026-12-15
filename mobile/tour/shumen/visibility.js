// Angular visibility from the actual wall sections. Cull distant geometry
// only when the entire projected span is hidden. An open door, window or
// stairwell always keeps the corresponding portion of the exterior visible.
import sections from './sections.json';
import {interior,apertures} from './building.json';
import {rooms} from './paths.js';
import {radians} from './lens';

const bins=224, arc=2*Math.PI/bins;
const angles=Array.from({length:bins},(_,i)=>(i+.5)*arc);
const unit=angles.map(a=>[Math.sin(a),Math.cos(a)]);
const sin=angles.map(a=>Math.sin(a-arc*.5));
const cos=angles.map(a=>Math.cos(a-arc*.5));
const reachX=unit.map(([x])=>Math.min(1,Math.abs(x)+arc*.5));
const reachY=unit.map(([,y])=>Math.min(1,Math.abs(y)+arc*.5));
// A shut leaf and its wall share an opaque horizontal line. Extend that
// line up to the next opening in the actual plan. Otherwise tiny gaps at
// angled junctions keep entire hidden bedrooms in the drawing queue.
function span(axis,pos,start,end){
  let changed;
  do{
    changed=false;
    for(const box of walls){
      const i=2*axis,j=2-i;
      if(box[i]>pos||box[i+1]<pos||box[j]>end+.00001||box[j+1]<start-.00001)continue;
      if(box[j]<start){start=box[j];changed=true}
      if(box[j+1]>end){end=box[j+1];changed=true}
    }
  }while(changed);
  return [axis,pos,start,end];
}
const walls=sections.residential.flatMap(highWindows);
const panels=Object.entries(interior).map(([id,{pivot,center,width}])=>{
  const axis=Number(Math.abs(center[0]-pivot[0])>Math.abs(center[1]-pivot[1]));
  return [id,...span(axis,center[axis],center[1-axis]-width*.5,center[1-axis]+width*.5)];
});
const slot=i=>i<0?i+bins:i>=bins?i-bins:i;
const az=(x,y)=>Math.atan2(x,y)/arc;
const near=(a,b)=>a-b>bins/2?a-bins:a-b< -bins/2?a+bins:a;

function merged(boxes){
  // Join contiguous wall faces, so a long straight wall does not have
  // a one-bin gap at each joint. Keep every architectural opening.
  const sides=new Map();
  function add(axis,pos,direction,a,b){
    const key=[axis,pos,direction].join('/');
    if(!sides.has(key))sides.set(key,{axis,pos,direction,edges:[]});
    sides.get(key).edges.push([a,b]);
  }
  for(const [x0,x1,y0,y1] of boxes){
    add(0,x0,-1,y0,y1);add(0,x1,1,y0,y1);
    add(1,y0,-1,x0,x1);add(1,y1,1,x0,x1);
  }
  const lines=[];
  for(const {axis,pos,direction,edges} of sides.values()){
    edges.sort((a,b)=>a[0]-b[0]);
    let [start,end]=edges[0];
    for(const [a,b] of edges.slice(1)){
      if(a<=end+.0001)end=Math.max(end,b);
      else{
        lines.push([axis,pos,direction,start,end]);
        start=a;end=b;
      }
    }
    lines.push([axis,pos,direction,start,end]);
  }
  return lines;
}
// The architectural section is cut at 1.273 m. Three 60 cm frosted panes
// begin at 1.65 m. Keep their openings for visibility, even though the
// printed outline correctly shows the full wall beneath the high sill.
function highWindows([x0,x1,y0,y1]){
  if(x1<=.351&&y0<=7.53&&y1>=8.13)
    return [[x0,x1,y0,7.53],[x0,x1,8.13,y1]];
  if(x0>=13.849&&y0<=4.2&&y1>=4.8)
    return [[x0,x1,y0,4.2],[x0,x1,4.8,y1]];
  if(y0>=9.949&&y1<=10.301&&x0<=8.53&&x1>=9.13)
    return [[x0,8.53,y0,y1],[9.13,x1,y0,y1]];
  return [[x0,x1,y0,y1]];
}
const floors=[merged(sections.ground),merged(walls)];

export class Visibility {
  constructor(){
    this.depth=new Float32Array(bins);
    this.facing=new Uint8Array(bins);
    this.left=new Float64Array(bins);this.right=new Float64Array(bins);
    this.lDepth=new Float32Array(bins);this.rDepth=new Float32Array(bins);
    this.open=true;
  }
  edge(axis,d,a,b){
    if(Math.abs(d)<.025)return;
    // A mirror sees from behind its wall. Clip edges to the reflecting
    // side so that the wall behind the glass never eclipses its view.
    if(this.clip){
      const offset=(axis?this.ny:this.nx)*d-this.distance;
      const slope=axis?this.nx:this.ny;
      if(Math.abs(slope)<.00001){if(offset<=0)return}
      else{
        const t=-offset/slope;
        if(slope>0)a=Math.max(a,t);
        else b=Math.min(b,t);
        if(b<=a)return;
      }
    }
    const t0=axis?az(a,d):az(d,a);
    const t1=near(axis?az(b,d):az(d,b),t0);
    const start=Math.min(t0,t1),end=Math.max(t0,t1);
    const dir=axis?cos:sin;
    for(let i=Math.floor(start);i<end;i++){
      const n=slot(i);
      if(!this.facing[n])continue;
      const nearest=Math.min(Math.abs(dir[n]),Math.abs(dir[(n+1)%bins]));
      if(nearest<.0001)continue;
      const far=Math.abs(d)/nearest+.08;
      if(start<=i&&end>=i+1){
        this.depth[n]=Math.min(this.depth[n],far);
        continue;
      }
      // Two walls meeting at a corner (or a shut door and its jamb)
      // can obscure a bin together. Only combine spans that actually
      // overlap. Even a narrow open crack must still show the next room.
      if(start<=i&&end-i>this.left[n]){
        this.left[n]=end-i;this.lDepth[n]=far;
      }
      if(end>=i+1&&start-i<this.right[n]){
        this.right[n]=start-i;this.rDepth[n]=far;
      }
      if(this.left[n]>=this.right[n])
        this.depth[n]=Math.min(this.depth[n],Math.max(this.lDepth[n],this.rDepth[n]));
    }
  }
  update(state,level,cam,mirror=null,insideHome=false){
    const {pitch,yaw,lift,doors}=state;
    let x=cam.position.x,y=-cam.position.z;
    let dx=Math.sin(yaw*radians),dy=Math.cos(yaw*radians);
    let mx=0,my=0,limit=-1.001;
    this.clip=!!mirror;
    if(mirror){
      const {normal,mesh,bounds}=mirror;
      const nx=this.nx=normal.x,ny=this.ny=-normal.z;
      const px=mesh.position.x,py=-mesh.position.z;
      const distance=nx*(x-px)+ny*(y-py);
      const facing=nx*dx+ny*dy;
      x-=2*distance*nx;y-=2*distance*ny;
      dx-=2*facing*nx;dy-=2*facing*ny;
      this.distance=distance+.018;
      // From the virtual eye all rays pass through the glass. Clip to its
      // angular aperture, conservatively including neighbouring bins.
      const d=Math.hypot(px-x,py-y);
      if(d>bounds.radius+.02){
        mx=(px-x)/d;my=(py-y)/d;
        limit=Math.cos(Math.asin((bounds.radius+.02)/d)+arc);
      }
    }
    this.x=x;this.y=y;
    const half=Math.tan(.5*cam.fov*radians);
    const forward=Math.cos(pitch*radians)-Math.abs(Math.sin(pitch*radians))*half;
    const aperture=forward<=0?Math.PI:
      Math.min(Math.PI,Math.atan2(cam.aspect*half,forward)+arc);
    const threshold=Math.cos(aperture);
    this.depth.fill(Infinity);
    this.left.fill(0);this.right.fill(1);
    for(let i=0;i<bins;i++){
      this.facing[i]=unit[i][0]*dx+unit[i][1]*dy>=threshold&&
        unit[i][0]*mx+unit[i][1]*my>=limit;
    }
    for(const [axis,pos,direction,start,end] of floors[+!!level]){
      const normal=axis?y:x,along=axis?x:y;
      if((normal-pos)*direction>.025)this.edge(axis,pos-normal,start-along,end-along);
    }
    if(level>0){
      if(insideHome)for(const [id,axis,pos,start,end] of panels){
        if(doors?.['f'+level+'_'+id])continue;
        const delta=pos-(axis?y:x);
        // A leaf sits up to 42 mm off the wall centre. Near the threshold
        // its front can lie inside the camera's 94 mm near-plane envelope.
        // Let the actual depth buffer resolve these close views.
        if(Math.abs(delta)<.16)continue;
        const along=axis?x:y;
        this.edge(axis,delta,start-along,end-along);
      }
      // Entry doors are set back further in the thicker structural walls.
      if(!doors?.['u'+(level*2-1)]&&Math.abs(9.3-x)>.28)this.edge(0,9.3-x,6.69-y,7.71-y);
      if(!doors?.['u'+level*2]&&Math.abs(6.2-y)>.28)this.edge(1,6.2-y,9.89-x,10.91-x);
    }
    if(lift?.level!==level||!lift?.gap)this.edge(1,8.05-y,9.44-x,11.1-x);
    this.open=false;
    for(let i=0;i<bins;i++){
      if(this.facing[i]&&this.depth[i]===Infinity){this.open=true;break}
    }
    return this.open;
  }
  // Returns true whenever any angular bin could see part of this box.
  visible(box){
    const x0=box.min.x-this.x,x1=box.max.x-this.x;
    const y0=-box.max.z-this.y,y1=-box.min.z-this.y;
    const dx=Math.max(0,x0,-x1),dy=Math.max(0,y0,-y1);
    const d=Math.hypot(dx,dy);
    if(d<.12)return true;
    const a=az(x0,y0),b=near(az(x0,y1),a),c=near(az(x1,y0),a),e=near(az(x1,y1),a);
    const start=Math.floor(Math.min(a,b,c,e));
    const end=Math.floor(Math.max(a,b,c,e));
    for(let i=start;i<=end;i++){
      const n=slot(i);
      if(!this.facing[n])continue;
      // Any ray reaching this box must advance far enough on both axes.
      const limit=this.depth[n]+.08;
      if(limit>=d&&limit*reachX[n]>=dx&&limit*reachY[n]>=dy)return true;
    }
    return false;
  }
}


// Perspective projection of an entire off-site bounding box onto one
// uninterrupted, opaque section of the building. A vertical rectangular wall
// hides the box only if it covers the projections of all eight corners.
// Bounds are inset slightly; keep boxes near window reveals and terraces.
function blocked(a,b,h,lo,hi,left,right,bottom,top,plane,start,end,floor,ceiling){
  const front=plane-a;
  if(front>0?lo<=plane+.08:hi>=plane-.08)return false;
  const close=front/((front>0?lo:hi)-a),far=front/((front>0?hi:lo)-a);
  return b+(left-b)*(b>left?close:far)>start&&b+(right-b)*(b<right?close:far)<end&&
    h+(bottom-h)*(h>bottom?close:far)>floor&&h+(top-h)*(h<top?close:far)<ceiling;
}
export function behindFacade({x,y,z},box){
  const x0=box.min.x,x1=box.max.x,y0=-box.max.z,y1=-box.min.z;
  const bottom=box.min.y,top=box.max.y;
  // Only for the landscape. The garage backs and the back wall of the
  // ground floor lobby are opaque. Do not mask the shop windows or vents.
  if(x>14.24&&x1<0){
    if(blocked(x,y,z,x0,x1,y0,y1,bottom,top,14.06,.40,11.38,.50,3.40))return true;
  }
  if(y<-.1&&y0>.35){
    if(blocked(y,x,z,y0,y1,x0,x1,bottom,top,.14,.12,14.04,.94,3.35))return true;
  }
  if(x<-.06&&x0>14.23){
    if(blocked(x,y,z,x0,x1,y0,y1,bottom,top,.15,-1.2,5.33,.92,3.40))return true;
  }
  if(y>11.87&&y1<0){
    if(blocked(y,x,z,y0,y1,x0,x1,bottom,top,11.59,9.25,14.11,.45,3.38))return true;
  }
  return false;
}


// Project a static room or another piece of architecture onto the intervening
// slabs. Only reject a complete box, and leave the shaft and both flights open.
// Dimensions and recesses match build_structure.build_slabs (metres).
export function behindSlab({x,y,z},box,levels){
  const z0=box.min.y,z1=box.max.y;
  if(z>z0-.10&&z<z1+.10)return false;
  for(let f=1;f<=3;f++){
    const plane=levels[f]-.10;
    if(z<plane?z0<=plane+.025:z1>=plane-.025)continue;
    const a=(plane-z)/(z0-z),b=(plane-z)/(z1-z);
    const near=Math.max(a,b),far=Math.min(a,b);
    const west=x+(box.min.x-x)*(box.min.x<x?near:far);
    const east=x+(box.max.x-x)*(box.max.x>x?near:far);
    if(west<.03||east>14.17)continue;
    const north=y+(-box.min.z-y)*(-box.min.z>y?near:far);
    if(north>11.77)continue;
    const south=y+(-box.max.z-y)*(-box.max.z<y?near:far);
    if(south<(east<4.07?-2.07:east<10.95?-1.62:.03))continue;
    if(east>9.42&&west<11.13&&south<9.98&&north>8.07)continue;
    if(east>11.32&&west<13.88&&south<11.48&&north>(f===1?7.98:8.54))continue;
    return true;
  }
  return false;
}


// With an interior door shut, furnishings in that room can be seen from
// the street only through one of its actual windows. Derive the aperture
// set from the plan, allowing for the 35 cm reveals. The two kitchens
// share their living-room glazing. Keep all openings for an open room.
const roomsWithWindows={
  APT3_LIVING:'a3_living',APT3_KITCHEN:'a3_living',APT3_BATH:'a3_bath',
  APT3_BED4:'a3_bed4',APT3_BED5:'a3_bed5',APT3_UTIL:'a3_util',
  APT4_LIVING:'a4_living',APT4_KITCHEN:'a4_living',APT4_BATH:'a4_bath',
  APT4_BED1:'a4_bed1',APT4_BED2:'a4_bed2',
};
// A continuous glazed wall may consist of a door and the window
// alongside it. A diagonal ray can cross one pane at the outer face
// and leave the reveal on the other side of the mullion.
const bays=[];
for(const [axis,sign,wall,lo,hi,bottom,top] of apertures){
  const bay=bays.find(a=>a[0]===axis&&a[1]===sign&&a[2]===wall&&
    a[3]<=hi+.001&&a[4]>=lo-.001);
  if(bay){
    bay[3]=Math.min(bay[3],lo);bay[4]=Math.max(bay[4],hi);
    bay[5]=Math.min(bay[5],bottom);bay[6]=Math.max(bay[6],top);
  }else bays.push([axis,sign,wall,lo,hi,bottom,top]);
}
const sightlines={};
for(const [layer,id] of Object.entries(roomsWithWindows)){
  const windows=bays.filter(([axis,sign,plane,l,r])=>rooms[id].some(bounds=>{
    const i=2*axis,j=2-i;
    return Math.abs(bounds[i+Number(sign<0)]-plane)<.435&&
      bounds[j]<r+.035&&bounds[j+1]>l-.035;
  }));
  if(windows.length)sightlines[layer]={id:id==='a3_living'?'a3_kitchen':id,windows};
}
export function openingsFor(layer,level,doors){
  const room=sightlines[layer];
  return !room||doors?.['f'+level+'_'+room.id]?bays:room.windows;
}

// An outside ray must cross the same opening at the external render and
// at the internal reveal. Clip the range of possible depths inside the
// object's box against both horizontal and vertical slopes together. At
// a grazing angle the side of a reveal can hide the whole of a bedroom.
export function throughWindow(state,box,base,openings){
  const {z}=state,x=state.x+(state.offsetX||0),y=state.y+(state.offsetY||0);
  const west=box.min.x,east=box.max.x,south=-box.max.z,north=-box.min.z;
  const bottom=box.min.y-z-.018,top=box.max.y-z+.018;
  for(const [axis,sign,plane,lo,hi,sill,head] of openings){
    const camera=axis?y:x,side=axis?x:y;
    const d=sign*(plane-camera);
    if(d<-.05)continue;
    if(d<.05)return true;
    const a=sign*((axis?south:west)-camera),b=sign*((axis?north:east)-camera);
    let near=Math.max(d-.03,Math.min(a,b)-.018),far=Math.max(a,b)+.018;
    if(far<near)continue;
    // The wall is .35 m thick. Include curtains and objects that may
    // extend into the reveal, plus the visible edge of each window frame.
    const inside=Math.min(d+.32,Math.max(near,d));
    const left=(lo-side-.035)/(lo-side>.035?d:inside);
    const right=(hi-side+.035)/(hi-side<-.035?d:inside);
    if(left>right)continue;
    const u=(axis?west:south)-side-.018,v=(axis?east:north)-side+.018;
    if(left>0)far=Math.min(far,v/left);
    else if(left<0)near=Math.max(near,v/left);
    else if(v<0)continue;
    if(right>0)near=Math.max(near,u/right);
    else if(right<0)far=Math.min(far,u/right);
    else if(u>0)continue;
    if(near>far)continue;
    // At street level every visible apartment is above eye height.
    if(top*d<(base+sill-z-.035)*near)continue;
    if(bottom*inside>(base+head-z+.035)*far)continue;
    return true;
  }
  return false;
}