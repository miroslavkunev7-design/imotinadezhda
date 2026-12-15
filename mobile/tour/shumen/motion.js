import data from './building.json';
import {leafVector} from './door-light';
import {views, floorOf, groupOf, hallFloor} from './scenes';
import {radians, delta, clamp} from './lens';
import {grid,angle,along,mix,lerp,side,atDoor,distance,inBox,crossings,curve,ground,
      where,roomTarget,planeZ,eyeHeight,stepPosition,stepsLength,projectStairs,landingEdge,stairAt,heightLevel,pointLineDistance} from './paths';

const walk=(p,opt={})=>({kind:'walk',p,...opt});
const face=(yaw,pitch=0,duration)=>({kind:'face',yaw,pitch,duration});
const wait=duration=>({kind:'wait',duration});
const doors=(code,open)=>({kind:'door',code,open});
const elevator=(level,travel=false)=>({kind:'lift',level,travel});
const floorName=n=>n?'Етаж '+n:'Партер';
const forScene=id=>walk(roomTarget(id),{endScene:id});
const entryAt=[15.89,6.98], lobbyAt=[12.56,7.18], callAt=[10.40,7.12];
const cabinAt=[9.98,9.12], cabinFront=[10.115,7.23];
// Both sets of sliding doors move within the sill. The camera must be
// completely inside the car before either track can start to close.
const insideCar=data.elevator.bounds[2]+.16;
const liftSill=[9.47,10.76,7.80,insideCar];
const stub=()=>{};
// 28 cm treads, with three wider winders halfway up each flight. Adjust the
// pace for the different number of risers above the taller ground floor.
const stairPace=floor=>floor===0?.627:.684;
// Keep a walking cadence even on the unobstructed approach to the
// entrance. With a 79 cm step, two heel strikes per second are enough.
const streetStep=.79;
const streetPace=streetStep*2;
function ramped({t,duration,ramp}){
  if(t>=duration)return 1;
  const rem=duration-t;
  const travel=t<ramp?t*t/(2*ramp):rem<ramp?duration-ramp-rem*rem/(2*ramp):t-ramp*.5;
  return travel/(duration-ramp);
}

// Staging is reserved for a guided visit. Direct interaction with a leaf
// never moves the observer out of its way.
function clearOfSwing(field,source,door,cabin=false){
  const sign=Math.sign(side(door.end,door));
  return field.nearest(along(door,sign*(door.width+.39)),1.28,cabin,q=>
    side(q,door)*sign>.48&&distance(q,door.pivot)>door.width+.23&&field.clear(source,q,cabin));
}

// Sweep the actual leaf, including its thickness. The camera may reach
// either reveal, so a radial distance test alone would reject side views.
function inSwing([x,y],door,from,to,margin=.17){
  const [a,b]=door.pivot,u=x-a,v=y-b;
  const r=door.width-(door.kind==='balcony'?.14:0);
  if(u*u+v*v>=(r+margin)*(r+margin))return false;
  // All hinges turn less than 180°. Test the exact swept sector and its
  // two radii, including the handle delay and the easing of the real mesh.
  const [sx,sy]=leafVector(door.code,door,from);
  const [ex,ey]=leafVector(door.code,door,to);
  const area=sx*ey-sy*ex;
  if(Math.abs(area)>1e-8&&(sx*v-sy*u)*area>=0&&(u*ey-v*ex)*area>=0)return true;
  return pointLineDistance(x,y,door.pivot,[a+sx,b+sy])<margin||
    pointLineDistance(x,y,door.pivot,[a+ex,b+ey])<margin;
}

// A second tap can be on the same side of the threshold, but in the
// path of the moving leaf. Wait only if this walk intersects its sweep.
// Releasing a held tap cancels the queued step, never the hinge itself.
function crossesSwing(points,door,from,to){
  const [x,y]=door.pivot;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(pointLineDistance(x,y,a,b)>door.width+.20)continue;
    const count=Math.max(1,Math.ceil(distance(a,b)/.04));
    for(let j=0;j<=count;j++)if(inSwing(lerp(a,b,j/count),door,from,to,.19))return true;
  }
  return false;
}

function routeProfile(points,doorList){
  const distances=[0],events=[];
  for(let i=1;i<points.length;i++){
    const [a,b]=[points[i-1],points[i]],len=distance(a,b);
    for(const {door,t} of crossings(a,b,doorList)){
      const mark=distances[i-1]+t*len;
      if(events.some(e=>e.door===door&&Math.abs(e.mark-mark)<.2))continue;
      const fromSwing=side(a,door)*side(door.end,door)>0;
      const waitAt=fromSwing?door.width+.25:.48;
      events.push({door,mark,fromSwing,waitAt,openAt:Math.max(0,mark-waitAt-.66)});
    }
    distances.push(distances[i-1]+len);
  }
  const length=distances[distances.length-1];
  function position(q){
    if(q>=length)return points[points.length-1];
    let i=1;
    while(distances[i]<q)i++;
    const amount=(q-distances[i-1])/(distances[i]-distances[i-1]||1);
    return lerp(points[i-1],points[i],amount);
  }
  return {events,position,length,points};
}

// A queue contains only actions the visitor selected. There is no timer, idle
// orbit or self-starting walk. Looking around never locks, even inside a lift.
export class Walker {
  constructor({unit=3,scene='ext_street',furnished=false,reduced=false,notice=stub,signal=stub}={}){
    this.state={doors:{},lift:{height:data.levels[0],level:0,gap:0,display:0,target:null},zoom:1};
    this.unit=unit;
    this.furnished=furnished;
    this.reduced=reduced;
    this.notice=notice;this.signal=signal;
    this.queue=[];this.tweens={};this.time=0;this.gait=0;
    this.location='';
    this.reset(scene);
  }
  reset(id='ext_street'){
    this.queue.length=0; this.action=null;this.stairs=null;
    this.leaveLift=null;this.openedFrom=null;this.obstacle=null;this.clearanceTarget=null;
    this.yawRate=0;this.pitchRate=0;
    this.tweens={};this.auto=false;this.manualLook=false; this.pop=false;
    const scene=views[id]||views.ext_street;
    this.level=scene.group?floorOf(this.unit):hallFloor(scene.id);
    if(scene.group)this.unit=(this.level-1)*2+scene.group;
    const p=roomTarget(scene.id);
    const safe=this.field.nearest(p,.9)||p;
    const l=this.state.lift;
    Object.assign(l,{level:0,height:data.levels[0],gap:0,display:0,target:null});
    Object.assign(this.state,{doors:{},offsetX:0,offsetY:0,x:safe[0],y:safe[1],z:planeZ(this.level,safe)+eyeHeight,
      yaw:scene.yaw,pitch:scene.pitch,zoom:1});
    this.mark=null;this.gait=0;
    if(/^stair_l/.test(id)){
      this.stairs={floor:Number(id.slice(-1))-1,d:projectStairs(p),side:0};
      this.level=this.stairs.floor;this.setStairPose(0);
    }
    if(id==='stair_g')this.state.yaw=0;
    this.describe();
  }
  get field(){return grid(this.level,this.furnished)}
  get p(){return [this.state.x,this.state.y]}
  get busy(){return !!(this.action||this.queue.length||Object.keys(this.tweens).length)}
  get animating(){return this.busy||this.leaveLift!=null&&this.leaveLift>=0}
  get locked(){return this.action?.kind==='lift'}
  get isInLift(){return !this.stairs&&this.state.y>=insideCar&&inBox(this.p,data.elevator.bounds)}
  get onLiftSill(){return this.liftHere&&!this.stairs&&!this.isInLift&&inBox(this.p,liftSill)}
  get liftHere(){return this.state.lift.level===this.level&&this.state.lift.gap>.97}
  get where(){return where(this.p,this.level)}
  get landmark(){return this.location}
  get target(){return this.mark}
  get doorList(){return this.field.doors}
  get inHall(){return !!hallFloor(this.location)||/^lobby_/.test(this.location)}
  get outdoors(){return this.location.startsWith('ext_')}
  get inApt(){return this.location.startsWith('a')}
  describe(){
    let id=this.where;
    if(this.stairs)id='stair_l'+(this.stairs.floor+1);
    else if(this.isInLift)id='lift';
    // Keep the lift open while the visitor is inside or in the doorway.
    // Once they step clear, it can close independently of their next action.
    if(this.isInLift||this.onLiftSill)this.leaveLift=-1;
    else if(this.leaveLift===-1&&!inBox(this.p,[9.36,10.84,7.44,10.14]))this.leaveLift=0;
    if(this.openedFrom&&!this.openThreshold)this.openedFrom=null;
    if(this.location!==id){
      this.location=id;
      const g=views[id]?.group;
      if(g&&this.level)this.unit=2*(this.level-1)+g;
      // Passing a landing on the way downstairs shouldn't select its flat.
      else if(hallFloor(id)&&!this.queue.some(op=>op.kind==='stairs'))
        this.unit=2*(this.level-1)+groupOf(this.unit);
      this.signal('place',id);
    }
  }
  setFurnished(value){
    if(value===this.furnished)return true;
    if(this.locked)return false;
    if(!this.stairs&&!this.isInLift){
      // Furniture can cover an otherwise walkable patch of screed. Ask the
      // visitor to step away instead of teleporting to another free cell.
      const field=grid(this.level,value);
      if(!field.valid(this.p,this.liftHere))return false;
      if(value)for(const d of field.doors){
        if(d.kind==='inside'&&Math.abs(side(this.p,d))<.32&&atDoor(this.p,d)<d.width/2+.06){
          this.state.doors[d.code]=1;
          delete this.tweens[d.code];
        }
      }
    }
    this.furnished=value;
    this.stop();
    this.describe();return true;
  }
  look(yaw,pitch){
    this.manualLook=true;
    this.state.yaw=yaw;
    this.state.pitch=clamp(pitch,-85,85);
    if(this.auto)this.stop();
  }
  stop(){
    if(this.queue.length&&hallFloor(this.location)&&!this.stairs)
      this.unit=2*(this.level-1)+groupOf(this.unit);
    this.queue.length=0;
    this.yawRate=this.pitchRate=0;
    // A cabin must always finish the physical trip to its landing.
    if(!this.locked)this.action=null;
    this.mark=null;this.auto=false;this.clearanceTarget=null;
    this.signal('stop');
  }
  go(list,{auto=false}={}){
    if(this.locked)return false;
    const previous=this.action,first=list[0];
    if(first?.kind==='stairs'&&first.manual&&previous?.kind==='stairs'&&previous.manual&&
       previous.floor===first.floor&&previous.ramp>0&&
       (first.to-this.stairs.d)*previous.direction>0){
      // Retargeting a step on the same flight keeps the current fraction
      // of the stride, including mid-acceleration and mid-braking.
      first.carry=clamp(Math.min(previous.t,previous.duration-previous.t)/previous.ramp,0,1);
    }
    this.stop();this.manualLook=false;this.auto=auto;
    this.queue.push(...list);
    this.next();
    this.signal('start');
    return true;
  }
  fail(message){
    this.stop();this.notice(message);
  }
  // A floor tap is a local request. It cannot select another room, summon
  // a lift, operate the doors or steer the visitor's gaze. The open A door
  // occupies a real strip of floor in front of the store.
  get walkingField(){
    return grid(this.level,this.furnished,!!(this.level&&this.state.doors['u'+(this.level*2-1)]>.02));
  }
  canStand(p,level=this.level){
    const field=level===this.level?this.walkingField:
      grid(level,this.furnished,!!(level&&this.state.doors['u'+(level*2-1)]>.02));
    return field.valid(p,this.liftHere&&level===this.level)&&field.doors.every(d=>
      (this.tweens[d.code]?.end??this.state.doors[d.code])>.98||
      atDoor(p,d)>d.width*.5+.08||Math.abs(side(p,d)-side(d.pivot,d))>.207);
  }
  stride(direction){
    if(this.locked||Math.abs(direction)!==1)return false;
    return this.go([{kind:'stride',direction,manual:true,duration:.56,ramp:.10}]);
  }
  move(p){
    if(this.locked)return false;
    if(this.stairs){
      if(p[1]>7.84&&p[0]>=11.3&&p[0]<14)return this.stairsTo(this.stairs.floor,projectStairs(p),true);
      return this.stepOff(this.endLevel(),p);
    }
    // A floor tap is a destination, not a hint. Snapping to a nearby
    // navigable cell can put the eye across a jamb or beside a chair.
    if(!this.canStand(p)){
      this.fail('Посочете свободно място на пода.');return false;
    }
    const target=[p[0],p[1]];
    const before=this.action;
    const result=this.go([walk(target,{manual:true,point:true})]);
    if(result&&this.action)this.mark=target;
    // Successive taps down a corridor extend a single stride. Keep only the
    // component of velocity along the new, collision-checked tangent. Never
    // carry momentum through an obstacle, a threshold wait or a U-turn.
    const next=this.action;
    if(before?.point&&before.speed>0&&next?.point){
      const a=before.profile.position(Math.min(before.q+.11,before.profile.length));
      const b=next.profile.position(Math.min(.11,next.profile.length));
      const [x,y]=this.p;
      const alignment=((a[0]-x)*(b[0]-x)+(a[1]-y)*(b[1]-y))/
        Math.max(1e-8,distance(a,this.p)*distance(b,this.p));
      next.speed=Math.min(next.pace,Math.sqrt(next.profile.length*5.4),before.speed*clamp(alignment,0,1));
    }
    return result&&(!!this.action||distance(this.p,target)<.008);
  }
  stepOff(level,p){
    if(!this.stairs||level<this.stairs.floor||level>this.stairs.floor+1)return false;
    if(!this.canStand(p,level)){
      this.fail('Посочете свободно място на площадката.');return false;
    }
    const to=level===this.stairs.floor?0:stepsLength;
    return this.go([{kind:'stairs',floor:this.stairs.floor,to,manual:true},walk(p,{manual:true,point:true})]);
  }
  swing(code,end){
    const from=this.state.doors[code]||0;
    if(Math.abs(from-end)<.01){
      if(this.tweens[code]?.end!==end)delete this.tweens[code];
      this.state.doors[code]=end;return;
    }
    if(this.tweens[code]?.end===end)return;
    this.tweens[code]={start:this.time,from,end,duration:(this.reduced?.33:.89)*Math.max(.26,Math.abs(end-from))};
    this.signal('sound',end?'latch':'close',code);
  }
  // A click on a leaf, handle or door marker only works the hinge. Do not
  // move, turn, choose a room, or cross the threshold on the visitor's behalf.
  door(code){
    if(this.locked)return false;
    const d=this.doorList.find(door=>door.code===code);
    if(!d)return false;
    this.stop();
    const from=this.state.doors[code]||0;
    const end=(this.tweens[code]?.end??from)>.5?0:1;
    if(inSwing(this.p,d,from,end)){
      const field=this.walkingField;
      const back=clearOfSwing(field,this.p,d,this.liftHere);
      if(back&&!inSwing(back,d,from,end)&&distance(back,this.p)<1.76&&side(back,d)*side(this.p,d)>0)
        this.clearanceTarget=back;
      this.notice(this.clearanceTarget?'Освободете място с „Отстъпи“ или посочете точка назад.':
        'Няма място за вратата. Отстъпете малко и натиснете отново.');
      return false;
    }
    if(end&&d.kind==='unit')this.unit=d.role;
    this.openedFrom=end?{code,dir:Math.sign(side(this.p,d))}:null;
    this.swing(code,end);
    return true;
  }
  get openThreshold(){
    const at=this.openedFrom;
    if(!at||!this.state.doors[at.code])return null;
    const d=this.doorList.find(d=>d.code===at.code);
    if(!d||this.stairs||this.isInLift||side(this.p,d)*at.dir<=0||distance(this.p,d.center)>3.96)return null;
    return d;
  }
  // An optional, separately labelled step through an already open door.
  // Never pick a camera pose or close the leaf behind the visitor.
  through(code){
    const d=this.doorList.find(d=>d.code===code);
    if(!d||this.state.doors[code]<.98||!this.state.doors[code])return false;
    const dir=side(this.p,d)>=0?1:-1;
    const to=this.walkingField.nearest(along(d,-dir*.66),.62,false,
      p=>side(p,d)*dir<-.25&&atDoor(p,d)<d.width*.48);
    return !!to&&this.move(to);
  }
  // Pressing a landing button calls the car without dragging the viewer
  // to a pre-recorded viewpoint. Enter only on a separate action.
  summon(){
    if(this.locked||this.stairs)return false;
    if(this.liftHere){this.stop();return true}
    return this.go([elevator(this.level)]);
  }
  call(enter=false){
    if(this.locked)return false;
    if(this.isInLift)return this.exitLift();
    if(this.onLiftSill)return enter?this.move([this.state.x,9.08]):true;
    // The car is waiting. Walking in from wherever we are standing should
    // not start by backing up to the call button or looking at it again.
    if(enter&&this.liftHere&&this.inHall&&!this.stairs)return this.go(this.enterPlan());
    const list=[];
    if(this.stairs)list.push(this.leaveStairs());
    const level=this.stairs?this.endLevel():this.level;
    list.push(walk(callAt),face(-3,-8),elevator(level));
    if(enter)list.push(...this.enterPlan());
    return this.go(list);
  }
  enterPlan(){
    return [walk(cabinAt,{cabin:true}),face(122,-28,.91)];
  }
  exitPlan(level){
    return [face(179,-7,.69),walk(cabinFront,{cabin:true}),
      walk(level?roomTarget('f'+level+'_hall'):[11.28,7.18]),face(level?-110:85,-7)];
  }
  exitLift(){
    if(!this.isInLift||this.locked)return false;
    return this.go([elevator(this.level),...this.exitPlan(this.level)]);
  }
  ride(level,exit=false){
    if(!Number.isInteger(level)||level<0||level>3||this.locked)return false;
    if(this.onLiftSill){
      this.notice('Влезте докрай в кабината, преди да изберете етаж.');
      return false;
    }
    if(!this.isInLift)return this.toLevel(level);
    return this.go([elevator(level,true),...(exit?this.exitPlan(level):[])]);
  }
  stairsTo(floor,to,manual=false,offset){
    if(floor<0||floor>2||this.locked)return false;
    if(!this.stairs&&this.level!==floor&&this.level!==floor+1)return false;
    if(this.stairs&&this.stairs.floor!==floor)return false;
    const list=[];
    if(this.isInLift){
      if(manual)return false;
      list.push(...this.exitPlan(this.level));
    }
    const from=manual&&!this.stairs&&stairAt(this.level,this.p);
    const aligned=from&&from.floor===floor;
    if(!this.stairs&&!aligned){
      const start=this.level===floor?0:stepsLength;
      const hit=stepPosition(floor,start);
      list.push(walk(hit.p,{manual,point:manual}));
      if(!manual)list.push(face(0,start?-18:9));
    }
    list.push({kind:'stairs',floor,to:clamp(to,0,stepsLength),manual,start:aligned?from:null,offset});
    if(!manual&&(to>=stepsLength-.001||to<=.001)){
      const upper=to>0;
      list.push(walk([11.59,7.18]),face(upper||floor>0?-106:23,-6));
    }
    return this.go(list);
  }
  climb(up){
    const floor=this.stairs?this.stairs.floor:(up?this.level:this.level-1);
    return this.stairsTo(floor,up?stepsLength:0);
  }
  endLevel(){return this.stairs.floor+Number(this.stairs.d>=stepsLength*.5)}
  leaveStairs(){return {kind:'stairs',floor:this.stairs.floor,to:this.stairs.d<stepsLength*.5?0:stepsLength}}
  travelPlan(to,via='lift'){
    const from=this.stairs?this.endLevel():this.level;
    const list=this.stairs?[this.leaveStairs()]:[];
    if(this.isInLift||this.onLiftSill){
      if(this.onLiftSill&&from!==to)list.push(walk(cabinAt,{cabin:true}));
      if(from!==to)list.push(elevator(to,true));
      return [...list,...this.exitPlan(to)];
    }
    if(from===to)return list;
    if(this.outdoors)list.push(walk(entryAt),face(-90,-4),doors('entry',1),walk(lobbyAt),doors('entry',0));
    if(via==='stairs'){
      const up=to>from;
      for(let f=from;f!==to;f+=up?1:-1){
        const floor=up?f:f-1;
        list.push(walk(stepPosition(floor,up?0:stepsLength).p),face(0,up?9:-18),
            {kind:'stairs',floor,to:up?stepsLength:0});
      }
      list.push(walk(to?roomTarget('f'+to+'_hall'):[11.49,7.18]),face(to?-110:65,-7));
    }else{
      list.push(walk(callAt),face(-9,-7),elevator(from),...this.enterPlan(),wait(.42),
          elevator(to,true),...this.exitPlan(to));
    }
    return list;
  }
  toLevel(level,via='lift'){
    if(!Number.isInteger(level)||level<0||level>3)return false;
    if(this.onLiftSill)return this.ride(level);
    const list=this.travelPlan(level,via);
    if(level>0)this.unit=2*(level-1)+groupOf(this.unit);
    if(!list.length)list.push(forScene(level?'f'+level+'_hall':'lobby_entry'));
    return this.go(list);
  }
  toScene(id,unit=this.unit){
    const target=views[id];
    if(!target)return false;
    if(id.startsWith('stair_l')) {
      const floor=Number(id.slice(-1))-1;
      if(this.stairs?.floor===floor)return this.stairsTo(floor,stepsLength/2);
      const source=this.level>floor?floor+1:floor;
      return this.go([...this.travelPlan(source,'stairs'),walk(stepPosition(floor,source===floor?0:stepsLength).p),
        {kind:'stairs',floor,to:stepsLength/2}]);
    }
    const level=target.group?floorOf(unit):hallFloor(id);
    if(target.group)this.unit=2*(level-1)+target.group;
    const plan=this.travelPlan(level);
    plan.push(forScene(id));
    return this.go(plan);
  }
  tour(){
    if(this.auto){this.stop();return}
    const chosen=this.unit;
    const a=groupOf(chosen)===1;
    // Walk through both corridors without a stop and a turn back to
    // the door. Their longer views remain available on the floor plan.
    const names=a?['a3_entry','a3_kitchen','a3_living','a3_balcony','a3_bed5',
        'a3_bath','a3_bed4','a3_loggia','a3_entry']:
        ['a4_entry','a4_kitchen','a4_living','a4_balcony','a4_bed1','a4_bed2','a4_bath','a4_entry'];
    const plan=this.travelPlan(floorOf(chosen));
    if(this.location==='ext_street')plan.unshift(forScene('ext_front'),wait(1.05),forScene('ext_side'));
    for(const id of names)plan.push(forScene(id),wait(1.7));
    plan.push(forScene('f'+floorOf(chosen)+'_hall'));
    return this.go(plan,{auto:true});
  }
  next(){
    while(!this.action&&this.queue.length){
      const op=this.queue.shift();
      this.action=op;
      op.t=0;
      this.yawRate=this.pitchRate=0;
      if(op.kind==='walk'){
        const source=this.p;
        const field=op.point?this.walkingField:this.field;
        const cabin=this.liftHere&&(op.cabin||op.point||this.isInLift||source[1]>7.8||op.p[1]>7.8);
        if(op.point&&!field.valid(source,cabin)){
          this.fail('Освободете прага, за да продължите.');
          return;
        }
        let points=field.route(source,op.p,{cabin,limit:op.point?0:(op.limit||.92)});
        if(!points){
          this.fail('Няма свободен път дотам. Опитайте по-близо до вратата.');
          return;
        }
        const profile=routeProfile(curve(points,field,cabin),field.doors);
        if(op.point){
          const closed=profile.events.find(({door})=>this.tweens[door.code]?.end===0||!(this.state.doors[door.code]>.98));
          if(closed){
            if(this.tweens[closed.door.code]?.end===1){
              this.queue.unshift(op);
              this.action=doors(closed.door.code,1);
              this.action.t=0;
              return;
            }
            this.fail('Първо отворете вратата с едно натискане.');return;
          }
          const waiting=field.doors.find(d=>this.tweens[d.code]&&
            crossesSwing(profile.points,d,this.state.doors[d.code]||0,this.tweens[d.code].end));
          if(waiting){
            this.queue.unshift(op);
            this.action={kind:'door',code:waiting.code,t:0};
            return;
          }
          if(profile.length>distance(source,op.p)*1.48+1.05){
            this.fail('Има препятствие. Посочете по-близко място на пода.');return;
          }
        }
        const fromA=this.level&&source[0]<9.2&&source[1]>6.15;
        const unitCode='u'+(this.level*2-1);
        const goingStorage=this.level&&inBox(op.p,[8.14,9.28,7.33,10.02]);
        const frontDoors=profile.events.filter(e=>e.door.kind==='unit');
        const enteringA=frontDoors[0]?.door.code===unitCode&&!fromA;
        // The odd-numbered entrance door temporarily blocks the store. Move
        // clear of the hinge, shut the front door, then approach the store.
        if(!op.point&&goingStorage&&!op.staged&&(enteringA||!frontDoors.length&&this.state.doors[unitCode]>.02)){
          this.queue.unshift(walk([8.04,7.20],{staged:true}),doors(unitCode,0),{...op,staged:true});
          this.action=null;continue;
        }
        if(!op.point&&frontDoors.length&&!op.staged){
          const d=frontDoors[0].door;
          const entering=side(source,d)>0;
          const odd=d.role%2===1;
          const staging=entering?(odd?[8.04,7.17]:[10.34,5.10]):(odd?[10.47,7.18]:[10.40,7.18]);
          // Approach the hinge side from the middle of the hall. A diagonal
          // shortcut from a bedroom can otherwise brush the opened handle.
          const align=odd?[8.04,7.17]:[10.40,4.90];
          const store=odd&&inBox(source,[8.25,9.21,7.53,10.02]);
          const lead=!entering&&(store||distance(source,d.center)>1.30)&&distance(source,align)>.18
            ?[walk(align,{staged:true,manual:op.manual})]:[];
          this.queue.unshift(...lead,walk(staging,{staged:true,manual:op.manual}),
            doors(d.code,0),{...op,staged:frontDoors.length<2});
          this.action=null;continue;
        }
        const conflict=profile.events.find(({fromSwing,door})=>fromSwing&&
          !(this.state.doors[door.code]>.9)&&distance(source,door.pivot)<door.width+.20&&
          op.adjusted!==door.code&&side(source,door)*side(door.end,door)>0);
        if(conflict){
          const d=conflict.door;
          const space=clearOfSwing(field,source,d,cabin);
          if(space){
            this.queue.unshift(walk(space,{manual:true,staged:true,adjusted:d.code}),doors(d.code,1),{...op,adjusted:d.code});
            this.action=null;continue;
          }
        }
        op.profile=profile;op.q=0;op.speed=0;op.level=this.level;
        op.pace=this.outdoors&&profile.length>5?streetPace:this.stairs?1.06:1.36;
        if(op.endScene){
          const dest=views[op.endScene];
          this.queue.unshift(face(dest.yaw,dest.pitch));
        }
        if(profile.length<.008){
          if(op.point){
            [this.state.x,this.state.y]=op.p;
            this.state.z=planeZ(this.level,op.p)+eyeHeight;
            this.state.offsetX=this.state.offsetY=0;
            this.describe();
          }
          this.action=null;continue;
        }
      } else if(op.kind==='face'){
        if(this.manualLook){this.action=null;continue}
        op.startYaw=this.state.yaw;op.change=delta(this.state.yaw,op.yaw);
        op.startPitch=this.state.pitch;
        // A short acceleration ramp either side of a constant-rate pan keeps
        // the peak angular velocity independent of the size of the turn.
        const span=Math.max(Math.abs(op.change)/102,Math.abs(op.pitch-op.startPitch)/54);
        op.ramp=clamp(span*.47,.11,.32);
        op.duration=Math.max(op.duration||0,span+op.ramp,.24);
      } else if(op.kind==='stairs'){
        this.stairs=this.stairs||op.start||{floor:op.floor,d:this.level===op.floor?0:stepsLength,side:0};
        op.from=this.stairs.d;
        op.fromSide=this.stairs.side;
        op.toSide=Number.isFinite(op.offset)?clamp(op.offset,-.32,.32):op.fromSide;
        const duration=Math.hypot(op.to-op.from,op.toSide-op.fromSide)/stairPace(op.floor);
        op.ramp=Math.min(duration,.21);
        op.duration=duration+op.ramp;
        op.direction=op.to>op.from?1:-1;
        if(op.carry&&op.ramp&&op.fromSide===op.toSide){
          // Start part-way through the speed ramp. Account for the already
          // travelled area under it without changing the real position.
          op.t=op.carry*op.ramp;
          const lead=.5*op.t*op.carry;
          op.from-=op.direction*lead*stairPace(op.floor);
          op.duration+=lead;
        }
      } else if(op.kind==='door'){
        this.swing(op.code,op.open);
        if(!this.tweens[op.code]){this.action=null;continue}
      } else if(op.kind==='lift'){
        if(op.travel&&!this.isInLift){
          this.fail('Влезте докрай в кабината, преди да изберете етаж.');return;
        }
        const l=this.state.lift;
        this.leaveLift=this.isInLift?-1:null;
        if(l.level===op.level&&l.gap===1){this.action=null;continue}
        op.from=l.height;op.to=data.levels[op.level];op.initial=l.gap;
        op.up=Math.abs(op.from-op.to);
        op.close=op.up>.01?l.gap*.97:0;
        op.reopen=op.up>.01?0:l.gap;
        // A 1.6 m/s car ramps up and slows down near each landing.
        op.ride=op.up>.01?1.26+op.up/1.6:0;
        op.duration=op.close+op.ride+1.12-op.reopen*1.03;
        l.target=op.level;
        this.signal('sound','button');
      }
    }
    if(!this.action){
      const finished=this.auto;
      this.auto=false;this.mark=null;
      this.signal('end',finished);
    }
  }
  aim(yaw,pitch,dt,rate=4.2,gain=1){
    if(this.manualLook)return;
    const s=this.state;
    const follow=(difference,velocity,limit)=>{
      const next=clamp(difference*rate,-limit,limit)*gain;
      return mix(velocity,next,1-Math.exp(-dt*11.5));
    };
    this.yawRate=follow(delta(s.yaw,yaw),this.yawRate,101);
    this.pitchRate=follow(pitch-s.pitch,this.pitchRate,51);
    s.yaw+=this.yawRate*dt;
    s.pitch=clamp(s.pitch+this.pitchRate*dt,-85,85);
  }
  setPoint(p,dt,progress=0,stairZ=null,remaining=Infinity){
    const s=this.state;
    s.x=p[0];s.y=p[1];
    const previous=this.gait;
    const z=stairZ??planeZ(this.level,p);
    const stride=stairZ==null?(this.outdoors?streetStep:.753):
      Math.abs(this.stairs.d-stepsLength*.5)<1.02?.53:.337;
    this.gait+=progress/stride;
    if(Math.floor(previous+.69)!==Math.floor(this.gait+.69)){
      const hard=this.inHall||this.isInLift||this.stairs||/bath|loggia|balcony/.test(this.location);
      this.signal('sound',hard?'tile':this.outdoors?'paving':this.furnished?'wood':'cement');
    }
    // The eyes settle just after each heel strike. Weight shifts from one
    // side to the other once per pair of steps. Keep the horizon level,
    // the viewing direction independent and the walking line unobstructed.
    const impact=this.gait-.31;
    // Settle into the last half-step. Keeping a fixed eye-height lag until
    // the very last tread causes an abrupt correction on high-refresh screens.
    const tail=clamp(remaining/.21,0,1);
    const fade=tail*tail*(3-2*tail);
    const strideWeight=this.reduced?0:fade*clamp((this.gait-previous)/Math.max(.001,dt)*.54,0,1);
    const bob=-Math.cos((impact-.09)*Math.PI*2)*.013*strideWeight;
    const sway=Math.sin(impact*Math.PI)*.010*strideWeight;
    const damping=1-Math.exp(-dt*(stairZ!=null?21:15)/Math.max(.033,tail));
    s.offsetX+=(Math.cos(s.yaw*radians)*sway-s.offsetX)*damping;
    s.offsetY+=(-Math.sin(s.yaw*radians)*sway-s.offsetY)*damping;
    s.z+=(z+eyeHeight+bob-s.z)*damping;
  }
  setStairPose(dt,step=0,remaining=Infinity){
    const st=this.stairs;
    const pose=stepPosition(st.floor,st.d,st.side);
    this.setPoint(pose.p,dt,step,pose.z,remaining);
    if(!dt)this.state.z=pose.z+eyeHeight;
    return pose;
  }
  walkFrame(op,dt){
    const {profile}=op;
    const left=profile.length-op.q;
    const ahead=profile.position(Math.min(op.q+.59,profile.length));
    const heading=angle(this.p,ahead);
    const align=!op.manual&&profile.length>.58&&left>.13;
    const turning=!align||this.manualLook?0:Math.abs(delta(this.state.yaw,heading));
    let pace=Math.min(op.pace,Math.sqrt(Math.max(0,left)*5.4))*clamp(1.5-turning/100,.06,1);
    if(op.manual)pace=Math.min(pace,2.1);
    for(const e of profile.events){
      if(op.q>=e.openAt-.01&&op.q<e.mark+.15){
        const progress=this.state.doors[e.door.code]||0;
        if(!op.point&&progress<.99)this.swing(e.door.code,1);
        const brake=e.mark-op.q-e.waitAt;
        if(progress<.91)pace=Math.min(pace,Math.max(0,brake)*1.75);
        if(progress<.78&&brake<=.095)pace=0;
      }
    }
    op.speed=clamp(pace,Math.max(0,op.speed-dt*5.7),op.speed+dt*3.76);
    const moved=Math.min(left,dt*op.speed);
    op.q+=moved;
    this.setPoint(profile.position(op.q),dt,moved,null,Math.sqrt(Math.max(0,2*(left-moved)/5.4)));
    if(!op.manual&&profile.length>.58)
      this.aim(heading,this.outdoors?1:-9,dt,4.2,clamp((left-.09)/.34,0,1));
    if(profile.length-op.q<.0001){
      const [x,y]=profile.position(profile.length);
      this.state.x=x;this.state.y=y;
      return true;
    }
  }
  liftFrame(op){
    const l=this.state.lift;
    if(op.t<op.close){
      l.gap=op.initial*(1-op.t/op.close);
    }else if(op.t<op.close+op.ride){
      l.gap=0;
      const amount=ramped({t:op.t-op.close,duration:op.ride,ramp:1.26});
      l.height=mix(op.from,op.to,amount);
      l.display=heightLevel(l.height);
      if(op.travel)this.state.z=l.height+eyeHeight;
    }else{
      if(!op.arrived){
        op.arrived=true;
        l.level=l.display=op.level;l.height=op.to;
        if(op.travel){
          if(op.level)this.unit=2*(op.level-1)+groupOf(this.unit);
          this.level=op.level;this.state.z=op.to+eyeHeight;
        }
        l.target=null;this.signal('sound','arrival');this.signal('landing',op.level);
      }
      l.gap=clamp(op.reopen+(op.t-op.close-op.ride-.09)/1.03,op.reopen,1);
    }
    if(op.t>=op.duration){l.gap=1;return true}
  }
  tick(dt){
    let closing=false;
    if(this.leaveLift!=null&&this.leaveLift>=0&&!this.locked){
      const car=this.state.lift;
      const atDoor=car.level===this.level&&inBox(this.p,[9.36,10.84,7.44,10.14]);
      if(atDoor||this.action?.cabin){
        car.gap=Math.min(1,car.gap+dt/1.03);
        closing=true;
        this.leaveLift=car.gap===1?-1:0;
      }else{
        this.leaveLift+=dt;
        if(this.leaveLift>1.82){
          car.gap=clamp(1-(this.leaveLift-1.82)/.97,0,1);
          closing=true;
          if(!car.gap)this.leaveLift=null;
        }
      }
    }
    if(!this.busy)return closing;
    const s=this.state;
    this.time+=dt;
    for(const [code,t] of Object.entries(this.tweens)){
      const k=clamp((this.time-t.start)/t.duration,0,1);
      s.doors[code]=mix(t.from,t.end,k);
      if(k===1){
        delete this.tweens[code];
        if(!t.end)this.signal('sound','shut',code);
      }
    }
    if(!this.action&&this.queue.length)this.next();
    const op=this.action;
    if(!op)return true;
    op.t+=dt;
    let done=false;
    if(op.kind==='walk')done=this.walkFrame(op,dt);
    else if(op.kind==='stride'){
      const progress=ramped(op);
      const step=(progress-(op.progress||0))*(op.duration-op.ramp);
      op.progress=progress;
      this.manual(0,op.direction,step,true);
      done=progress===1;
    }
    else if(op.kind==='lift')done=this.liftFrame(op);
    else if(op.kind==='wait')done=op.t>=op.duration;
    else if(op.kind==='door')done=!this.tweens[op.code];
    else if(op.kind==='face'){
      const k=ramped(op);
      if(!this.manualLook){
        s.yaw=op.startYaw+op.change*k;
        s.pitch=mix(op.startPitch,op.pitch,k);
      }
      done=k===1||this.manualLook;
    }else if(op.kind==='stairs'){
      const st=this.stairs,prev=st.d,priorSide=st.side;
      const k=ramped(op);
      st.d=mix(op.from,op.to,k);
      st.side=mix(op.fromSide,op.toSide,k);
      const pose=this.setStairPose(dt,Math.hypot(st.d-prev,st.side-priorSide),op.duration-op.t);
      const sight=stepPosition(st.floor,clamp(st.d+.175*op.direction,0,stepsLength));
      if(!op.manual)this.aim(sight.yaw+(op.direction<0?180:0),op.direction>0?4:-23,dt,6.6);
      if(k===1){
        done=true;
        if(st.d<=.001||st.d>=stepsLength-.001){
          this.level=st.floor+Number(st.d>stepsLength/2);this.stairs=null;
          s.z=data.levels[this.level]+eyeHeight;
        }else s.z=pose.z+eyeHeight;
      }
    }
    this.describe();
    if(done){
      if(op.kind==='walk'||op.kind==='stairs'||op.kind==='stride')s.offsetX=s.offsetY=0;
      this.action=null;
      this.next();
      if(!this.busy&&(op.kind==='walk'||op.kind==='stride')){
        if(this.stairs)this.setStairPose(0);
        else s.z=planeZ(this.level,this.p)+eyeHeight;
      }
    }
    return true;
  }
  manual(dx,dy,dt,singleStep=false){
    if(this.locked)return;
    const s=this.state;
    const a=s.yaw*radians;
    const vx=Math.sin(a)*dy+Math.cos(a)*dx,vy=Math.cos(a)*dy-Math.sin(a)*dx;
    if(this.clearanceTarget){this.clearanceTarget=null;this.signal('change')}
    if(!singleStep&&(this.action||this.queue.length))this.stop();
    if(!this.stairs&&vy>0&&s.y>7.54&&s.y+vy*dt*1.46>=landingEdge(this.level,this.p)-.04){
      this.stairs=stairAt(this.level,this.p);
    }
    if(this.stairs){
      const t=this.stairs;
      const h=stepPosition(t.floor,t.d).yaw*radians;
      const speed=(vx*Math.sin(h)+vy*Math.cos(h))*dt*stairPace(t.floor);
      t.d=clamp(t.d+speed,0,stepsLength);
      const lateral=(vx*Math.cos(h)-vy*Math.sin(h))*dt;
      t.side=clamp(t.side+lateral,-.32,.32);
      this.setStairPose(dt,Math.abs(speed));
      if(t.d<=0||t.d>=stepsLength){
        this.level=t.floor+Number(t.d>0);this.stairs=null;
        // Preserve the tail of the stride when crossing the last step. The
        // next flat-ground sample will settle the height without a snap.
      }
    }else{
      const speed=dt*(this.outdoors?streetPace:1.46);
      const n=Math.max(1,Math.ceil(speed/.035));
      const start=this.p;
      const field=this.walkingField, cabin=this.liftHere;
      const held='u'+(2*this.level-1);
      const exits=this.doorList;
      let blocked=null;
      const free=p=>{
        if(!field.valid(p,cabin))return false;
        for(const d of exits){
          const opening=this.tweens[d.code];
          if(opening&&inSwing(p,d,s.doors[d.code]||0,opening.end)){
            blocked='moving';return false;
          }
          if(!opening&&s.doors[d.code]>.98)continue;
          if(atDoor(p,d)>d.width*.5+.035)continue;
          const gap=Math.abs(side(p,d));
          // Stop short enough to work the handle from either side. Taking
          // a step backwards is always under the visitor's control.
          if(gap>=Math.abs(side(this.p,d))-.000001)continue;
          const pull=side(this.p,d)*side(d.end,d)>0;
          if(gap<(pull?Math.abs(side(d.end,d))+.226:.265)){
            blocked=opening?'moving':d.code;return false;
          }
        }
        return true;
      };
      for(let i=0;i<n;i++){
        const step=[s.x+vx*speed/n,s.y+vy*speed/n];
        if(free(step)){s.x=step[0];s.y=step[1]}
        else if(!singleStep&&Math.abs(vx)>.01&&free([step[0],s.y]))s.x=step[0];
        else if(!singleStep&&Math.abs(vy)>.01&&free([s.x,step[1]]))s.y=step[1];
        else{
          if(!blocked&&this.level&&s.doors[held]>.02&&this.field.valid(step,cabin))blocked='held';
          break;
        }
      }
      if(blocked&&blocked!=='moving'&&blocked!==this.obstacle)this.signal('obstacle',blocked);
      this.obstacle=blocked;
      this.setPoint(this.p,dt,distance(this.p,start));
    }
    this.describe();
  }
}
