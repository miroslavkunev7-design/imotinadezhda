/* NODE_PATH=/tmp/nd-tour/node_modules node --test tests/virtual-walk.cjs
   Uses the same esbuild and three as tools/build-tour.js. No browser, network or GPU. */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=path.resolve(__dirname,'../mobile/tour/shumen');
const built=require('esbuild').buildSync({
  stdin:{contents:"export * from './paths'; export * from './motion'; export {RoomAudio} from './room-audio'; export * from './scenes'; export * from './pick'; export * from './bookmark'; export * from './orbit'; export {throughWindow,openingsFor,Visibility} from './visibility'; export {prepareRaycast,trimStatic} from './raycast'", resolveDir:src},
  nodePaths:process.env.NODE_PATH?.split(path.delimiter)||[],
  write:false,bundle:true,platform:'node',format:'cjs'
});
const m={exports:{}};
require('node:vm').runInThisContext('(function(module,exports){'+built.outputFiles[0].text+'\n})')(m,m.exports);
const {Walker,views,doorsOn,grid,distance,along,side,stepPosition,stepsLength,planeZ,eyeHeight,linksFor,
  hallFloor,groupOf,floorOf,readScene,readUnit,pick,floorButton}=m.exports;
const b=require(path.join(src,'building.json'));
const {nodes}=require(path.join(src,'coordinates.json'));
const create=opts=>new Walker({...opts,notice:msg=>assert.fail(msg)});
const close=(v,w,eps=.001)=>Math.abs(v-w)<eps;
const range=[1,2,3,4,5,6];
function checkLeaves(w,tag) {
  for(const d of w.doorList){
    const hinge=d.pivot;
    if(distance(hinge,w.p)>1.2)continue;
    let a=Math.max(0,Math.min(1,((w.state.doors[d.code]||0)-.12)/.88));
    a=a*a*(3-2*a);
    const phi=(a-1)*Math.PI*d.degrees/180;
    const vx=d.end[0]-hinge[0],vy=d.end[1]-hinge[1];
    const x=vx*Math.cos(phi)-vy*Math.sin(phi),y=vx*Math.sin(phi)+vy*Math.cos(phi);
    const dx=w.state.x-hinge[0],dy=w.state.y-hinge[1];
    const t=Math.max(0,Math.min(1,(dx*x+dy*y)/(x*x+y*y)));
    const clearance=Math.hypot(dx-x*t,dy-y*t);
    if(clearance<.125)assert.fail(tag+' crosses swinging door '+d.code+' at '+w.p);
  }
}
function finish(w,tag=''){
  let time=0,last=[...w.p,w.state.z];
  while(w.busy&&time<180){
    w.tick(.04);
    time+=.04;
    const s=w.state,d=Math.hypot(s.x-last[0],s.y-last[1],s.z-last[2]);
    assert.ok(d<.182,tag+' discontinuity at '+time);
    last=[s.x,s.y,s.z];
    if(s.lift.gap>0)assert.ok(close(b.levels[s.lift.level],s.lift.height));
    if(!w.stairs){
      assert.ok(w.field.valid(w.p,w.liftHere||w.isInLift),tag+' invalid position at '+w.p);
      checkLeaves(w,tag);
    }
  }
  assert.ok(time<180,tag+' did not finish');
  return time;
}
test('Започва от фасадата по БДС. Невалидни връзки и имена на прототипи',()=>{
  const w=create();
  assert.equal(w.location,'ext_street');
  assert.equal(w.furnished,false);
  assert.equal(w.busy,false);
  assert.equal(w.tick(2),false);
  assert.equal(readScene('__proto__'),'ext_street');
  assert.equal(readUnit(9),3);
  assert.equal(readUnit('6'),6);
  assert.equal(w.toLevel(4),false);
  assert.equal(w.toScene('constructor'),false);
});
test('Етикетите в разходката не пускат маршрут. Свободната фасада не вика асансьора',()=>{
  const {mainAction,backAction,pinsFor}=m.exports;
  for(const furnished of [false,true])for(const unit of [1,2,3,4,5,6]){
    const w=create({unit,furnished});
    for(const z of [4,7,10]){
      const wall={part:'shell',p:[4.44,-1.69,z],distance:13,norm:[0,-1,0]};
      assert.equal(pick(w,{hits:[wall]}),null);
    }
    assert.deepEqual(pinsFor(w).map(p=>p.action),[['level',3],['level',2],['level',1]]);
    for(const view of Object.values(views)){
      if(view.group&&view.group!==groupOf(unit))continue;
      w.reset(view.id);
      const original=structuredClone(w.state);
      for(const pin of pinsFor(w)){
        assert.ok(['level','door','summon'].includes(pin.action[0]),view.id+' '+pin.label);
      }
      assert.ok(['stride','door','summon'].includes(mainAction(w)[1]),view.id);
      assert.deepEqual(backAction(w).slice(1),['stride',-1]);
      assert.equal(w.auto,false);assert.equal(w.busy,false);
      w.tick(120);
      assert.deepEqual(w.state,original);
    }
  }
});

test('Крачка напред и назад по посока на погледа, без довършване на маршрут',()=>{
  for(const fps of [15,25,60,120]){
    const w=create();
    const dt=1/fps;
    w.look(52,16);
    const eye=w.p;
    for(const direction of [1,-1]){
      const point=w.p;
      assert.ok(w.stride(direction));
      const frames=Math.ceil(.56*fps);
      for(let j=0;j<=frames;++j)w.tick(dt);
      assert.ok(close(distance(point,w.p),.46*1.58));
      assert.equal(w.state.yaw,52);assert.equal(w.state.pitch,16);
      assert.equal(w.busy,false);
      const done=structuredClone(w.state);w.tick(90);
      assert.deepEqual(w.state,done);
    }
    assert.ok(distance(eye,w.p)<.00001);
    w.tour();for(let j=0;j<fps;j++)w.tick(dt);
    const target=[-2.77,-7.41],yaw=w.state.yaw,pitch=w.state.pitch;
    assert.ok(w.move(target));finish(w);
    assert.equal(w.auto,false);assert.deepEqual(w.p,target);
    assert.equal(w.state.yaw,yaw);assert.equal(w.state.pitch,pitch);
    assert.deepEqual(w.state.doors,{});
    const end=structuredClone(w.state);
    for(let i=0;i<300;i++)w.tick(dt);
    assert.deepEqual(w.state,end);
  }
});

test('Невалидна точка прекъсва движението, без приближаване до съседна клетка',()=>{
  for(const furnished of [false,true])for(let f=1;f<=3;f++){
    const messages=[];
    const w=new Walker({unit:2*f-1,scene:'a3_entry',furnished,notice:m=>messages.push(m)});
    const yaw=w.state.yaw,pitch=w.state.pitch;
    assert.ok(w.move([3.17,7.23]));
    for(let j=0;j<8;j++)w.tick(.04);
    const at=w.p;
    assert.ok(w.busy);
    const invalid=[9.325,7.15]; // the closed apartment entrance
    assert.ok(!w.canStand(invalid));
    assert.equal(w.move(invalid),false);
    assert.equal(w.busy,false);assert.equal(w.target,null);
    for(let i=0;i<50;i++)w.tick(.04);
    assert.deepEqual(w.p,at);
    assert.ok(messages.length===1);
    for(const point of [[7.284,7.154],[5.304,7.227],[4.121,7.093]]){
      assert.ok(w.move(point));finish(w);
      assert.deepEqual(w.p,point);
      assert.equal(w.state.yaw,yaw);assert.equal(w.state.pitch,pitch);
      assert.deepEqual(w.state.doors,{});
      assert.equal(w.target,null);assert.equal(w.tick(9),false);
    }
  }
});

test('Избраното стъпало запазва и страната на стъпване, включително на завоя',()=>{
  const {stairOffset,projectStairs}=m.exports;
  for(let floor=0;floor<3;floor++)for(const order of [1,-1]){
    const w=create({scene:'stair_l'+(floor+1)});
    w.look(136,-24);
    const steps=[.87,1.76,3.04,3.59,4.27,5.86,6.37];
    if(order<0)steps.reverse();
    for(const [i,d] of steps.entries()){
      const off=i%2?.21:-.23;
      const q=stepPosition(floor,d,off);
      assert.ok(close(projectStairs(q.p),d));
      assert.ok(close(stairOffset(q.p,d),off));
      const action=pick(w,{hits:[{part:'core',p:[...q.p,q.z],norm:[0,0,1]}]});
      assert.equal(action[0],'steps');
      assert.equal(action[1],floor);
      assert.ok(w.stairsTo(action[1],action[2],true,action[3]));
      finish(w);
      assert.ok(distance(w.p,q.p)<.0001);
      assert.equal(w.state.yaw,136);assert.equal(w.state.pitch,-24);
      assert.equal(w.tick(40),false);
    }
  }
});

test('Трите етажа са по разреза, а всяко стъпало се изминава в двете посоки',()=>{
  assert.deepEqual(b.levels,[.25,3.6,6.5,9.4]);
  let rises=0;
  b.stairs.forEach((s,f)=>{
    rises+=s.flights[0].n+s.flights[1].n+3;
    let last=stepPosition(f,0);
    assert.ok(close(last.z,b.levels[f]));
    for(let i=1;i<=200;i++){
      const n=stepPosition(f,stepsLength*i/200);
      assert.ok(n.z-last.z<.065&&n.z>=last.z-.001);
      assert.ok(distance(last.p,n.p)<.05);
      last=n;
    }
    assert.ok(close(last.z,b.levels[f+1]));
  });
  assert.equal(rises,54);
  for(const via of ['stairs','lift'])for(const furnished of [false,true]){
    const w=create({furnished});
    for(const level of [3,0,1,2,0]){
      assert.ok(w.toLevel(level,via));
      finish(w,via+' to '+level);
      assert.equal(w.level,level);
      assert.equal(w.isInLift,false);
    }
  }
});
test('Повикване, влизане, бутон в кабината, движение, излизане и защита на шахтата',()=>{
  const w=create({scene:'lobby_mid'});
  const inside=[10.11,9.04];
  assert.ok(!w.field.valid(inside));
  assert.ok(w.call());finish(w);
  assert.ok(w.liftHere&&!w.isInLift);
  assert.ok(w.call(true));finish(w);
  assert.ok(w.isInLift);
  for(const level of [1,3,2,0]){
    const button={node:b.elevator.buttons[level]};
    assert.equal(floorButton(button,w.state),level);
    const p=[10.63,level%2?8.749:8.881,w.state.lift.height+(level>1?1.14:1.005)];
    assert.equal(floorButton({node:'',p},w.state),level);
    const h=w.state.lift.height+(level>1?1.137:1.005);
    for(const dy of [-.063,.063])for(const dz of [-.063,.063])
      assert.equal(floorButton({p:[10.643,p[1]+dy,h+dz]},w.state),level);
    assert.equal(floorButton({p:[10.643,8.815,h]},w.state),-1);
    assert.equal(floorButton({p:[10.643,p[1],w.state.lift.height+1.071]},w.state),-1);
    assert.ok(w.ride(level));
    w.tick(.07);
    assert.ok(w.locked);
    assert.equal(w.move([11,7]),false);
    assert.equal(w.exitLift(),false);
    w.stop();
    w.look(77,29);
    finish(w);
    assert.ok(w.isInLift);
    assert.equal(w.level,level);
    assert.equal(w.state.lift.gap,1);
    assert.equal(w.state.lift.display,level);
  }
  assert.ok(w.exitLift());finish(w);
  assert.ok(!w.isInLift);
});
test('Свободно ходене и оглеждане, прекъсване и подновяване на стълбите',()=>{
  const w=create();
  assert.equal(w.move([-3.12,-6]),true);
  w.tick(.05);w.look(-45,-21);finish(w);
  assert.ok(distance(w.p,[-3.12,-6])<.01);
  assert.equal(w.state.yaw,-45);
  assert.ok(w.toScene('stair_g'));finish(w);
  assert.ok(w.stairsTo(0,stepsLength*.42));finish(w);
  assert.ok(w.stairs);
  w.look(176,-26);
  w.climb(true);w.tick(.04);w.stop();
  assert.ok(w.stairs&&!w.busy);
  assert.ok(w.climb(false));finish(w);
  assert.equal(w.level,0);
  assert.ok(!w.stairs);
});
test('Двата режима споделят отвори, размери и позиция върху видимия под',()=>{
  for(const unit of range){
    const level=floorOf(unit),scene=unit%2?'a3_living':'a4_living';
    const w=create({unit,scene});
    const before=w.p;
    assert.ok(w.setFurnished(true));
    assert.ok(distance(before,w.p)<.02);
    assert.equal(w.level,level);
    assert.ok(w.setFurnished(false));
    assert.ok(close(w.state.z,planeZ(level,w.p)+eyeHeight));
    const a=doorsOn(level,false),both=doorsOn(level,true);
    for(const d of a){
      const other=both.find(e=>e.code===d.code);
      assert.equal(d.width,other.width);
      assert.ok(distance(d.center,other.center)<.0001);
    }
  }
});
test('Вратите се отварят в двете посоки, без камерата да преминава през крилото',()=>{
  for(const furnished of [false,true])for(const unit of range){
    const level=floorOf(unit),group=unit%2?3:4;
    for(const d of doorsOn(level,furnished).filter(d=>d.kind==='unit'?unit===d.role:d.role.startsWith('a'+group+'_'))){
      for(const sign of [1,-1]){
        const w=create({unit,scene:'f'+level+'_hall',furnished});
        const pull=sign*side(d.end,d)>0;
        const p=w.field.nearest(along(d,sign*(pull?1.19:.90)),1.0,false,
          q=>side(q,d)*sign>.36&&(!pull||distance(q,d.pivot)>distance(d.end,d.pivot)+.18));
        assert.ok(p,d.code);
        w.state.x=p[0];w.state.y=p[1];w.describe();
        const before=[...w.p,w.state.z,w.state.yaw,w.state.pitch];
        const node={node:d.node,part:d.kind==='inside'?'interior':'shell',level:w.level,p:d.center,norm:[1,0,0]};
        assert.deepEqual(pick(w,{hits:[node]}),['door',d.code]);
        assert.ok(w.door(d.code));
        finish(w,'door '+d.code);
        assert.deepEqual([...w.p,w.state.z,w.state.yaw,w.state.pitch],before,d.code);
        assert.ok(w.state.doors[d.code]===1);
        assert.ok(w.through(d.code),d.code);
        finish(w,'step '+d.code);
        assert.ok(side(w.p,d)*sign<-.1,d.code);
        assert.equal(w.state.doors[d.code],1);
        assert.equal(w.state.yaw,before[3]);
        assert.equal(w.state.pitch,before[4]);
      }
    }
  }
});
test('Всеки маршрут между стаи, тераси и площадка и всяка автоматична обиколка',()=>{
  const ids=Object.keys(nodes).filter(id=>id.startsWith('a')).concat(['f2_hall']);
  for(const furnished of [false,true]){
    for(const src of ids)for(const id of ids){
      const w=create({furnished,unit:3,scene:src});
      assert.ok(w.toScene(id));
      finish(w,src+' to '+id);
      // In continuous 3D the landing includes the extra stride needed to
      // see both front doors as well as the lift (the panorama is fixed).
      const target=id==='f2_hall'?[12.25,7.18]:nodes[id];
      assert.ok(distance(w.p,target)<.14,id);
      // The b views are two more camera angles within the same bedrooms.
      assert.equal(w.location,id.replace(/^(a3_bed[45])b$/,'$1'));
      // A route to the utility room in the other unit must also wait for
      // both front doors. It must not bypass closing the first door.
      if(src.startsWith('a')&&id.startsWith('a')&&src[1]!==id[1]){
        for(const code of ['u3','u4'])assert.equal(w.state.doors[code],0,src+' to '+id+' '+code);
      }
    }
    for(const unit of range){
      const w=create({furnished,unit});
      w.tour();finish(w,'tour '+unit);
      assert.equal(w.location,'f'+floorOf(unit)+'_hall');
      assert.equal(w.auto,false);
    }
  }
});
test('Панорамните преходи водят към съществуващи гледни точки на правилния етаж',()=>{
  assert.equal(Object.keys(views).length,Object.keys(nodes).length);
  for(const unit of range)for(const [id,view] of Object.entries(views)){
    if(view.group&&view.group!==groupOf(unit))continue;
    const links=linksFor(view,unit);
    assert.ok(links.length);
    for(const l of links){
      if(l.to==='lift')continue;
      assert.ok(views[l.to]&&Number.isFinite(l.yaw)&&Number.isFinite(l.pitch),id+' to '+l.to);
      if(view.group&&hallFloor(l.to))assert.equal(floorOf(unit),hallFloor(l.to));
    }
  }
});

test('С клавишите ходиш само докато натискаш. Вратата изчаква отделно действие и свободен праг',()=>{
  let checked=0;
  for(const furnished of [false,true])for(const level of [0,2]){
    const scene=level?'f2_hall':'ext_entry';
    const notices=[];
    const w=new Walker({furnished,unit:3,scene,notice:msg=>notices.push(msg)});
    for(const d of w.doorList)for(const dir of [1,-1])for(const shift of [-.08,0,.08]){
      w.reset(scene);
      const p=along(d,dir*.37,shift);
      assert.ok(w.field.valid(p),d.code);
      const yaw=m.exports.angle(p,along(d,0,shift));
      Object.assign(w.state,{x:p[0],y:p[1],yaw});
      w.describe();
      for(let j=0;j<30;j++){
        w.manual(0,1,.04);
        w.tick(.04);
        checkLeaves(w,d.code);
        assert.equal(w.busy,false);
        assert.ok(!w.state.doors[d.code]);
        assert.ok(dir*side(w.p,d)>.18);
      }
      const at=w.p;
      if(!w.door(d.code)){
        assert.deepEqual(w.p,at);
        assert.match(notices.pop(),/Отстъпи/);
        const [label,verb,pos]=m.exports.mainAction(w);
        assert.equal(label,'Отстъпи');assert.equal(verb,'point');
        assert.ok(w.move(pos));finish(w);
        assert.ok(w.door(d.code));
        w.look(m.exports.angle(w.p,along(d,-dir*.23,shift)),0);
      }
      const start=w.p;
      finish(w);
      assert.deepEqual(w.p,start);
      for(let j=0;j<125&&dir*side(w.p,d)>-.18;j++){
        w.manual(0,1,.04);
        w.tick(.04);
        checkLeaves(w,d.code);
      }
      assert.ok(dir*side(w.p,d)<-.17,d.code);
      assert.equal(w.state.doors[d.code],1);
      const stop=w.p;
      for(let j=0;j<70;j++)w.tick(.04);
      assert.deepEqual(w.p,stop);
      checked++;
    }
    assert.equal(notices.length,0);
  }
  assert.equal(checked,144);
});

test('Споделен изглед пази позицията, посоката, отворените врати и кабината',()=>{
  function reopen(w){
    const scene=w.isInLift?(w.level?'f'+w.level+'_hall':'lobby_entry'):w.location;
    const q=new URLSearchParams({scene});
    m.exports.writePosition(q,w);
    const copy=create({scene,unit:w.unit,furnished:w.furnished});
    m.exports.readPosition(new URLSearchParams(q.toString()),copy,scene);
    assert.equal(copy.location,w.location,q.toString());
    assert.equal(copy.level,w.level);
    assert.ok(distance(copy.p,w.p)<.003,q.toString());
    assert.ok(close(copy.state.z,w.state.z,.008));
    assert.ok(close(copy.state.zoom,w.state.zoom));
    assert.ok(close(copy.state.pitch,w.state.pitch,.051));
    assert.ok(close(Math.sin((copy.state.yaw-w.state.yaw)*Math.PI/360),0,.0006));
    return copy;
  }
  for(const furnished of [false,true])for(const unit of [1,4,5,6]){
    const w=create({furnished,unit});
    assert.ok(w.move([-2.77,-7.41]));finish(w);
    w.look(451.35,-8.056);w.state.zoom=1.164;
    reopen(w);
    w.call(true);finish(w);
    let at=reopen(w);
    assert.ok(at.isInLift&&at.liftHere);
    assert.ok(at.ride(floorOf(unit)));finish(at);
    at=reopen(at);
    assert.ok(at.isInLift&&at.liftHere);
    assert.ok(at.exitLift());finish(at);
    assert.ok(at.door('u'+unit));finish(at);
    assert.equal(reopen(at).state.doors['u'+unit],1);
    const start=at.level-1;
    assert.ok(at.stairsTo(start,stepsLength*.634));finish(at);
    at.stairs.side=.13;at.setStairPose(0);
    at=reopen(at);
    assert.ok(at.climb(false));finish(at);
    assert.equal(at.level,start);
  }
  for(const xy of ['x=9.925&y=9','x=9&y=-Infinity','x=-33&y=5','x=NaN&y=0']){
    const w=create({scene:'f2_hall'});
    const p=w.p;
    m.exports.readPosition(new URLSearchParams('scene=f2_hall&open=wrong&'+xy),w,'f2_hall');
    assert.deepEqual(w.p,p);
    assert.deepEqual(w.state.doors,{});
  }
});


test('Избраното жилище следва етажа и се запазва при връщане на партера',()=>{
  for(const via of ['stairs','lift'])for(const group of [1,2]){
    const w=create({scene:group===1?'a3_living':'a4_living',unit:group+2});
    for(const level of [3,0,1,2,3,1]){
      const chosen=w.unit;
      assert.ok(w.toLevel(level,via));
      finish(w,via+' to '+level);
      assert.equal(w.unit,level?(level-1)*2+group:chosen);
    }
  }
});
test('Вратите на кабината остават отворени на прага и се затварят след излизане',()=>{
  const w=create({scene:'lobby_mid'}),car=w.state.lift;
  const wait=sec=>{for(let i=0;i<sec*50;i++)w.tick(.02)};
  w.call(true);finish(w);
  w.ride(2);finish(w);
  assert.ok(w.isInLift&&car.gap===1&&!w.animating);
  wait(5);
  assert.equal(car.gap,1);
  w.exitLift();
  while(w.state.y>7.93&&w.busy)w.tick(.01);
  w.stop();wait(5);
  assert.equal(car.gap,1);
  assert.ok(w.move([11.28,7.18]));finish(w);
  assert.ok(w.animating&&!w.busy);
  wait(4);
  assert.ok(!w.animating&&!w.liftHere&&car.gap===0);
  assert.ok(w.call(true));finish(w);
  assert.ok(w.isInLift);
  assert.ok(w.move([10.11,7.23]));finish(w);
  for(let n=0;n<200&&w.animating&&car.gap>.65;n++)w.tick(.02);
  assert.ok(car.gap>0&&car.gap<.7);
  w.call(true);finish(w);
  assert.ok(w.isInLift&&car.gap===1&&!w.animating);
});


test('Отворената входна врата на тип А прегражда пътя до килера, докато посетителят не я затвори',()=>{
  for(const unit of [1,3,5])for(const furnished of [true,false]){
    const w=create({unit,scene:'a3_entry',furnished});
    const code='u'+unit;
    w.state.doors[code]=1;
    Object.assign(w.state,{x:8.67,y:7.21,yaw:0});
    w.describe();
    for(let i=0;i<80;i++){
      w.manual(0,1,.04);
      w.tick(.04);
      checkLeaves(w,'Врата '+unit);
      assert.equal(w.state.x,8.67);
      assert.equal(w.state.doors[code],1);
      assert.equal(w.busy,false);
    }
    assert.ok(w.state.y<7.6);
    assert.ok(w.move([8.04,7.17]));finish(w);
    assert.ok(w.door(code));finish(w);
    assert.equal(w.state.doors[code],0);
    if(furnished){
      assert.ok(w.door('f'+w.level+'_a3_util'));finish(w);
    }
    assert.ok(w.move([8.75,8.54]));finish(w);
    assert.equal(w.location,'a3_util');
    assert.equal(w.state.doors[code],0);
  }
});

test('Натискането на входа работи само с крилото. Подът определя точната следваща крачка',()=>{
  const pose=w=>[...w.p,w.state.z,w.state.yaw,w.state.pitch];
  for(const furnished of [false,true]){
    const w=create({scene:'ext_entry',furnished});
    w.look(-86.81,-35.52);
    const start=pose(w);
    const hit=node=>({node,p:[14.03,6.9,1.58],part:'core',norm:[1,0,0]});
    for(const node of [b.entry.node,b.entry.handle?.node].filter(Boolean)){
      assert.deepEqual(pick(w,{hits:[hit(node)]}),['door','entry']);
      assert.ok(w.door('entry'));
      for(let j=0;j<100;j++){
        w.tick(.012);
        assert.deepEqual(pose(w),start);
      }
      assert.equal(w.state.doors.entry,1);
      assert.equal(w.busy,false);
      assert.ok(w.door('entry'));finish(w);
      assert.equal(w.state.doors.entry,0);
      assert.deepEqual(pose(w),start);
    }
    w.door('entry');w.tick(.04);
    // A quick second tap on the visible floor must wait for the leaf,
    // without initiating an automatic tour of the lobby.
    const dest=[13.17,6.96];
    assert.ok(w.move(dest));finish(w);
    assert.ok(distance(w.p,dest)<.005);
    assert.equal(w.state.pitch,start[4]);
    assert.equal(w.state.yaw,start[3]);
    assert.equal(w.state.doors.entry,1);
    assert.equal(w.tick(2),false);
    assert.ok(w.move([10.4,7.18]));
    for(let i=0;i<20;i++)w.tick(.02);
    w.stop();
    const at=pose(w);
    for(let i=0;i<50;i++)w.tick(.02);
    assert.deepEqual(pose(w),at);
    assert.ok(w.move([10.4,7.18]));
    w.look(-1,-18);finish(w);
    const preLift=pose(w);
    w.summon();finish(w);
    assert.ok(w.liftHere&&!w.isInLift);
    assert.deepEqual(pose(w),preLift);
    assert.ok(w.move([10.08,9.12]));finish(w);
    assert.ok(w.isInLift);
    w.look(121,-26);
    const cabin=pose(w);
    w.ride(3);finish(w);
    assert.deepEqual([...w.p,w.state.yaw,w.state.pitch],[cabin[0],cabin[1],cabin[3],cabin[4]]);
    assert.ok(w.isInLift&&w.liftHere);
    assert.ok(w.move([10.08,7.27]));finish(w);
    assert.ok(w.inHall&&!w.isInLift);
  }
});


test('Repeated floor taps preserve the stride and free gaze until a turn or a stop',()=>{
  for(const fps of [25,30,60,120]){
    const w=create({scene:'a3_entry'});
    const dt=1/fps;
    w.look(109,28);
    w.move([5,7.12]);
    for(let i=0;i<Math.ceil(fps*.51);i++)w.tick(dt);
    const speed=w.action.speed,eye=w.state.z,gait=w.gait,pos=w.p;
    assert.ok(speed>1.3);
    w.move([3.80,7.12]);
    assert.deepEqual(w.p,pos);assert.equal(w.state.z,eye);assert.equal(w.gait,gait);
    assert.ok(close(w.action.speed,speed));
    for(let i=0;i<10;i++){
      const x=w.state.x;
      w.move([3.05,7.12]);
      w.tick(dt);
      assert.ok(close((x-w.state.x)/dt,speed));
      assert.ok(close(w.state.z,planeZ(w.level,w.p)+eyeHeight,.013));
    }
    const here=w.p;
    w.move([8.46,7.12]);
    assert.ok(w.action.speed<.01);
    w.tick(dt);
    assert.ok(w.state.x>here[0]&&w.state.x-here[0]<dt*.2);
    w.stop();
    const resting=w.p;
    for(let i=0;i<fps;i++)w.tick(dt);
    assert.deepEqual(w.p,resting);assert.equal(w.state.yaw,109);assert.equal(w.state.pitch,28);
  }
});


test('Първата и последната крачка на стълбите остават в същата следа',()=>{
  let traversals=0;
  for(const floor of [0,1,2])for(const direction of [1,-1]){
    const level=floor+Number(direction<0);
    const scene=level?'f'+level+'_hall':'stair_g';
    const center=direction===1?11.955:13.245;
    for(const fps of [15,25,60,120])for(const shift of [-.32,-.17,0,.17,.32]){
      const dt=1/fps;
      const w=create({scene,unit:floor*2+1});
      Object.assign(w.state,{x:center+shift,y:7.46,z:b.levels[level]+eyeHeight,yaw:0});
      w.describe();
      let entered=false;
      for(let tick=0;tick<fps*15;tick++){
        const p=w.p,z=w.state.z;
        if(w.stairs){
          const pose=stepPosition(w.stairs.floor,w.stairs.d,w.stairs.side);
          w.look(pose.yaw+(direction===1?0:180),-19);
        }
        w.manual(0,1,dt);w.tick(dt);
        assert.ok(distance(p,w.p)<1.47*dt);
        assert.ok(Math.abs(z-w.state.z)<.65*dt);
        if(w.stairs&&!entered){
          assert.ok(close(w.state.x,center+shift,.00001));
          entered=true;
        }
        if(!w.stairs&&entered)break;
      }
      assert.ok(entered&&!w.stairs);
      assert.equal(w.level,level+direction);
      traversals++;
    }
    const w=create({scene,unit:floor*2+1});
    // Standing near the first tread and tapping further ahead must not cause
    // an automatic step backwards or sideways towards the centre of the lane.
    Object.assign(w.state,{x:center-.192,y:7.715,z:b.levels[level]+eyeHeight,yaw:2,pitch:-19});
    w.describe();
    const start=w.p;
    assert.ok(w.stairsTo(floor,direction===1?.93:stepsLength-.93,true));
    for(let i=0;i<200&&w.busy;i++){
      const before=w.p;
      w.tick(.012);
      assert.ok(close(w.state.x,start[0],.00001));
      assert.ok(w.state.y>=before[1]-.00001);
      assert.equal(w.state.yaw,2);
      assert.equal(w.state.pitch,-19);
    }
    assert.ok(!w.busy&&w.stairs);
  }
  assert.equal(traversals,120);
});

test('Изборът на етаж изисква отделна крачка след двата водача на асансьора',()=>{
  let checked=0;
  for(const level of [0,1,2,3]){
    const warnings=[];
    const w=new Walker({unit:level?level*2:2,scene:level?'f'+level+'_hall':'lobby_mid',
      notice:message=>warnings.push(message)});
    assert.equal(w.level,level);
    const target=level===3?0:level+1;
    assert.ok(w.summon());finish(w);
    for(const y of [7.95,8.05,8.115,8.19,8.275,8.36,8.48,8.515]){
      assert.ok(w.move([10.12,y]));finish(w);
      assert.ok(w.onLiftSill&&!w.isInLift);
      const old=structuredClone(w.state);
      assert.equal(w.ride(target),false);
      assert.equal(w.toLevel(target),false);
      for(let i=0;i<320;i++)w.tick(.025);
      assert.deepEqual(w.state,old);
      assert.equal(w.state.lift.gap,1);
      assert.ok(!w.busy);
      assert.match(warnings.at(-1),/докрай/);
      checked++;
    }
    const {x,yaw,pitch}=w.state;
    assert.ok(w.call(true));
    while(w.busy){
      w.tick(.04);
      assert.ok(close(w.state.x,x));
      assert.ok(w.state.y>=8.51);
      assert.equal(w.state.yaw,yaw);
      assert.equal(w.state.pitch,pitch);
      assert.equal(w.state.lift.gap,1);
    }
    assert.ok(w.isInLift&&!w.onLiftSill);
    const position=w.p;
    assert.ok(w.ride(target));
    let samples=0;
    while(w.busy&&samples++<1100){
      const car=w.state.lift;
      const before=car.height;
      w.tick(.02);
      assert.ok(w.isInLift);assert.deepEqual(w.p,position);
      assert.equal(w.state.yaw,yaw);assert.equal(w.state.pitch,pitch);
      assert.ok(Math.abs(car.height-before)<.0321);
      assert.ok(close(w.state.z,car.height+eyeHeight));
      if(Math.abs(car.height-before)>.00001)assert.equal(car.gap,0);
    }
    assert.ok(!w.busy&&w.isInLift&&w.liftHere);
    assert.equal(w.level,target);
    assert.ok(w.move([10.06,7.24]));finish(w);
    assert.ok(!w.onLiftSill&&!w.isInLift);
  }
  assert.equal(checked,32);
});

test('Пълен обход около фасадата и свободен проход от двете страни на лоджията',()=>{
  const circuit=['ext_street','ext_front','ext_side','ext_entry','ext_yard','ext_rear','ext_shop','ext_cafe','ext_street'];
  for(const furnished of [false,true]){
    const w=create({furnished});
    for(const id of circuit.slice(1)){
      const dest=nodes[id].slice(0,2);
      assert.ok(w.move(dest));finish(w,id);
      assert.ok(distance(w.p,dest)<.005);
      assert.equal(w.level,0);
      assert.ok(!w.stairs&&!w.isInLift);
    }
    for(const unit of [1,3,5]){
      const a=create({scene:'a3_loggia',unit,furnished});
      const p=[9.98,11.06];
      const field=a.field;
      assert.ok(!field.valid([10.11,8.4]));
      assert.ok(field.valid([10.11,8.4],true));
      assert.ok(field.clear(a.p,p));
      assert.ok(a.move(p));finish(a,'лоджия');
      assert.ok(distance(a.p,p)<.005);
      assert.ok(!a.isInLift&&a.location==='a3_loggia');
      assert.ok(a.setFurnished(!furnished));
      assert.ok(distance(a.p,p)<.005);
    }
  }
  const w=create({scene:'a3_bed4',unit:3,furnished:false});
  assert.ok(w.move([5,10.8]));finish(w);
  const position=w.p;
  assert.equal(w.setFurnished(true),false);
  assert.deepEqual(w.p,position);
  assert.ok(w.move([7.02,9.14]));finish(w);
  assert.ok(w.setFurnished(true));
});

test('The waiting lift can be entered directly, without backing up to the call button',()=>{
  let checked=0;
  for(let floor=0;floor<=3;floor++)for(const [x,y] of [[10.11,7.77],[9.83,7.56],[10.61,7.67],[12.72,7.39]]){
    const w=create({unit:floor?floor*2:2,scene:floor?'f'+floor+'_hall':'lobby_mid'});
    assert.ok(w.move([x,y]));finish(w);
    const original=w.p;
    assert.ok(w.summon());finish(w);
    assert.deepEqual(w.p,original);
    assert.ok(w.inHall&&w.liftHere&&!w.onLiftSill);
    assert.ok(w.call(true));
    let samples=0;
    while(w.busy&&samples++<420){
      const last=w.p;
      w.tick(.035);
      assert.ok(w.state.y>=original[1]-.001);
      assert.ok(distance(last,w.p)<.066);
      assert.ok(w.walkingField.valid(w.p,true));
      assert.equal(w.state.lift.gap,1);
    }
    assert.ok(!w.busy&&w.isInLift&&!w.onLiftSill);
    checked++;
  }
  assert.equal(checked,16);
});

test('Рампи, входен праг и обход зад стълбището следват котите на настилката',()=>{
  const field=grid(0,false);
  // Survey points on both sides of the triangulated sloping aprons.
  for(const [x,y,z] of [[-6.5,-9.10,.740],[-2.20,-5.30,.796],[-2.20,-1.30,.394],
                         [15.28,-5.40,.5735],[15.45,.95,.472],[9.90,11.98,.010],[11.50,11.99,.010]]){
    assert.ok(field.valid([x,y]));
    assert.ok(close(planeZ(0,[x,y]),z,.002));
  }
  // Eye height eases over a physical 10 cm step. The pointer remains on
  // its actual top. A side step past the rear wall never enters the lobby.
  assert.ok(close(planeZ(0,[14.55,7.0],true),.25));
  assert.ok(close(planeZ(0,[14.55,7.0]),.20));
  for(let i=0;i<100;i++){
    const x=14+i*.01,y=11.98+i*.01;
    assert.ok(Math.abs(planeZ(0,[x,7])-planeZ(0,[x+.01,7]))<.004);
    assert.ok(Math.abs(planeZ(0,[10,y])-planeZ(0,[10,y+.01]))<.002);
  }
});

test('Посочване на пода от страната на пантите изчаква крилото или отменя стъпката',()=>{
  for(const cancel of [false,true]){
    const w=create({scene:'f2_hall',furnished:true});
    const code='f2_a4_bed1',start=[8.44,3.38],target=[8.82,4.27];
    const yaw=m.exports.angle(start,target);
    Object.assign(w.state,{x:start[0],y:start[1],yaw});
    w.describe();
    assert.ok(w.door(code));
    w.tick(.04);
    assert.ok(w.move(target));
    for(let i=0;i<21;i++){
      w.tick(.04);
      checkLeaves(w,'same side');
      assert.deepEqual(w.p,start);
      if(i===8&&cancel)w.stop();
    }
    finish(w,'door swing');
    assert.equal(w.state.doors[code],1);
    assert.deepEqual(w.p,cancel?start:target);
    assert.equal(w.state.yaw,yaw);
  }
});

test('По диагонал с клавишите не се преминава през затваряща се врата',()=>{
  const w=create({scene:'f2_hall',furnished:true});
  const code='f2_a3_bed5',start=[3.05,8.54],target=[3.81,8.06];
  Object.assign(w.state,{x:start[0],y:start[1],yaw:m.exports.angle(start,target)});
  w.state.doors[code]=1;
  w.describe();
  assert.ok(w.door(code));
  w.tick(.04);
  for(let i=0;i<18;i++){
    w.manual(0,1,.04);
    checkLeaves(w,'diagonal');
    w.tick(.04);
    checkLeaves(w,'diagonal swing');
  }
  const stop=w.p;
  finish(w,'diagonal stop');
  assert.deepEqual(w.p,stop);
  assert.ok(distance(start,stop)>.2);
  assert.equal(w.state.doors[code],0);
});

test('При завъртане на 360° моделът остава видим, а номерата остават в избраните обекти',()=>{
  const {ModelView,planLabels}=m.exports;
  const {parcels}=require(path.join(src,'lot-plan.js'));
  const corners=[[0,-2.10],[4.10,-2.10],[10.98,-1.65],[14.2,0],[14.2,11.8],[0,11.8]];
  for(const [width,height,above,below,edge] of [[320,480,153,325,55],[390,844,181,680,12],
    [660,660,71,559,59],[844,390,63,353,61],[1280,720,87,653,94]]){
    const frame={top:above/height,bottom:below/height,side:edge/width};
    for(const level of [null,0,1,2,3])for(const pitch of [-8,-22,-67,-89]){
      const view=new ModelView({level,pitch});
      for(let yaw=-180;yaw<180;yaw+=5){
        view.yaw=yaw;
        const s=view.pose({offsetX:.005,offsetY:.002},width/height,frame);
        assert.ok(!s.offsetX&&!s.offsetY);
        const a=yaw*Math.PI/180,p=s.pitch*Math.PI/180;
        const project=(x,y,z)=>{
          const u=Math.cos(a)*(x-s.x)-Math.sin(a)*(y-s.y);
          const v=Math.sin(a)*(x-s.x)+Math.cos(a)*(y-s.y);
          const d=(Math.cos(p)*v+Math.sin(p)*(z-s.z))*2*s.lens;
          return [width/2+height*u/d,height*(.5+(v*Math.sin(p)-(z-s.z)*Math.cos(p))/d)];
        };
        for(const pt of corners)for(const z of [-.3,Math.min(s.cut,13.08)]){
          const [x,y]=project(...pt,z);
          assert.ok(x>edge-1&&x<width-edge+1&&y>=above-1&&y<=below+1);
        }
        if(level!==0||pitch!==-67||![-20,35].includes(yaw))continue;
        const markers=parcels.map((o,i)=>({action:['lot',i+1],caption:i?'Г'+i:'Магазин',
          at:[...o.mark,1.58],style:'parcel'}));
        const base=planLabels(markers,project,frame,width,height,level);
        assert.equal(base.size,parcels.length);
        for(const pin of markers){
          pin.active=true;
          assert.deepEqual(planLabels(markers,project,frame,width,height,level),base);
          pin.active=false;
        }
      }
    }
  }
});

test('При изкачване долният скосен ръб принадлежи на стъпалото',()=>{
  const w=create({scene:'stair_l1'});
  const at=norm=>pick(w,{hits:[{part:'core',p:[13.244,8.02,3.43],distance:2.9,norm}]});
  const edge=at([0,Math.SQRT1_2,-Math.SQRT1_2]);
  assert.equal(edge[0],'steps');
  assert.equal(edge[1],0);
  assert.ok(edge[2]>stepsLength-.4&&edge[2]<stepsLength);
  assert.deepEqual(edge,at([0,1,0]));
  assert.equal(at([0,0,-1]),null);
  assert.equal(at([0,.516,-.856]),null);
  const before=[w.state.yaw,w.state.pitch];
  assert.ok(w.stairsTo(edge[1],edge[2],true));
  for(let k=0;w.busy&&k<500;k++)w.tick(.035);
  assert.equal(w.busy,false);
  assert.ok(close(w.stairs.d,edge[2]));
  assert.deepEqual([w.state.yaw,w.state.pitch],before);
});


test('Повторно натискане на следващо стъпало запазва скоростта и посоката на погледа',()=>{
  for(let floor=0;floor<3;floor++)for(const dir of [-1,1]){
    for(const hz of [24,60,120]){
      const w=create({scene:'stair_l'+(floor+1)});
      w.look(117,-32);
      const dt=1/hz;
      const start=w.stairs.d;
      assert.ok(w.stairsTo(floor,start+dir*1.49,true));
      for(let i=0;i<hz*.6;i++)w.tick(dt);
      for(let i=0;i<9;i++){
        const d=w.stairs.d;
        w.tick(dt);
        const prev=w.stairs.d;
        assert.ok(w.stairsTo(floor,start+dir*(1.80+i*.13),true));
        assert.equal(w.stairs.d,prev);
        w.tick(dt);
        assert.ok(close(w.stairs.d-prev,prev-d,.00001));
        assert.ok((w.stairs.d-prev)*dir>0);
      }
      const level=floor+Number(dir>0);
      const before=w.stairs.d;
      assert.ok(w.stepOff(level,[12.20,7.04]));
      w.tick(dt);
      assert.ok((w.stairs.d-before)*dir>.61*dt);
      for(let i=0;w.busy&&i<hz*25;i++)w.tick(dt);
      assert.equal(w.stairs,null);
      assert.equal(w.level,level);
      assert.ok(distance(w.p,[12.20,7.04])<.02);
      assert.deepEqual([w.state.yaw,w.state.pitch],[117,-32]);
    }
  }
});


test('В края на стъпалото погледът спира плавно и остава на нивото на очите',()=>{
  for(const hz of [24,60,120])for(let floor=0;floor<3;floor++){
    for(let d=.49;d<stepsLength;d+=.315){
      const w=create({scene:'stair_l'+(floor+1)});
      if(Math.abs(d-w.stairs.d)<.25)continue;
      w.stairsTo(floor,d,true);
      let prev;
      for(let i=0;w.busy&&i<hz*15;i++){
        prev=w.state.z;
        w.tick(1/hz);
      }
      assert.equal(w.busy,false);
      const target=stepPosition(floor,d).z+eyeHeight;
      assert.ok(close(w.state.z,target,.0001));
      assert.ok(hz*Math.abs(w.state.z-prev)<.13,'Последна стъпка при '+hz+' Hz, '+d.toFixed(2)+' m');
    }
  }
});

test('Кос поглед от улицата минава през общия отвор на прозореца и балконската врата',()=>{
  const {throughWindow,openingsFor}=m.exports;
  const state={x:22.40572,y:-4.80568,z:2.14102};
  const box={min:{x:7.882,y:4.32,z:-.443},max:{x:7.902,y:4.33,z:-.424}};
  const openings=openingsFor('APT4_BED1',1,{});
  assert.ok(throughWindow(state,box,3.6,openings));
  assert.ok(!throughWindow({x:13.64,y:-.1,z:1.86},box,3.6,openings));
});

test('Изгледите от три етажа споделят буфер, но имат независими видими участъци',()=>{
  const {prepareRaycast,trimStatic}=m.exports;
  for(const n of [12,13,15,16,17,19,25,63,65,126,257]){
    const stride=32*3, length=n*stride-(n===12?0:6);
    const geo={
      index:{array:Uint32Array.from({length},(_,i)=>Math.floor(i/stride)),count:length},
      attributes:{position:{array:Float32Array.from({length:n*3},(_,i)=>i%3===0?i/3:0)}},
      setDrawRange(first,count){this.range=[first,count]}
    };
    prepareRaycast(geo);
    const objects=[-2.9,0,2.9].map(y=>({geometry:geo,userData:{},visible:true,parent:{position:{y}}}));
    for(const [i,obj] of objects.entries()){
      const first=i===2?n-1:i,last=i===0?1:n-1;
      trimStatic(obj,b=>Math.abs(b.min.y-obj.parent.position.y)<.001&&b.min.x<=last&&b.max.x>=first);
    }
    objects[0].onBeforeRender();
    assert.deepEqual(geo.range,[0,2*stride]);
    objects[2].onBeforeRender();
    assert.deepEqual(geo.range,[(n-1)*stride,length-(n-1)*stride]);
    objects[1].onBeforeRender();
    assert.deepEqual(geo.range,[stride,length-stride]);
    trimStatic(objects[1],null);
    objects[1].onBeforeRender();
    assert.deepEqual(geo.range,[0,length]);
    trimStatic(objects[1],()=>false);
    assert.equal(objects[1].visible,false);
  }
});

test('Пеша от улицата до фасадата със същата посока на погледа и равномерен ритъм',()=>{
  for(const hz of [24,60,120])for(const keyboard of [false,true]){
    const w=create({});
    const start=w.p,goal=[1.35,-4.42];
    const yaw=m.exports.angle(start,goal);
    w.look(yaw,1);
    if(!keyboard)assert.ok(w.move(goal));
    let peak=0;
    for(let i=0;i<6*hz;i++){
      const before=w.p,gait=w.gait;
      if(keyboard)w.manual(0,1,1/hz);
      w.tick(1/hz);
      const pace=distance(w.p,before)*hz;
      peak=Math.max(peak,pace);
      assert.ok(pace<=1.61,'Твърде бързо ходене');
      assert.ok((w.gait-gait)*hz<=2.05,'Твърде бързи стъпки');
      assert.equal(w.state.yaw,yaw);
      assert.equal(w.state.pitch,1);
    }
    assert.ok(peak>1.45&&distance(start,w.p)>8.5);
  }
});


test('Една заявка за модел при отваряне, нов опит само за повредения файл',async()=>{
  const log=[];
  const build=require('esbuild').buildSync({
    entryPoints:[path.join(src,'assets.js')],bundle:true,write:false,platform:'node',format:'cjs'
  });
  const env={
    module:{exports:{}},window:{WebGL2RenderingContext:{}},navigator:{onLine:true},
    async fetch(file,options){
      log.push({file,...options});
      options.signal.throwIfAborted();
      const corrupt=file.includes('shell.bin')&&!file.includes('retry=');
      const missing=file.includes('bds.bin')&&!file.includes('retry=');
      return {ok:!missing,status:missing?503:200,arrayBuffer:async()=>new ArrayBuffer(corrupt?1:6)};
    }
  };
  require('node:vm').runInNewContext(build.outputFiles[0].text,env);
  const {asset,buffer,startModels}=env.module.exports;
  const control=new AbortController();
  const names=['site','shell','core','bds'];
  const read=(name,signal)=>buffer(asset('models/'+name+'.bin'),signal,bytes=>{
    if(bytes.byteLength<6)throw Error('Твърде малко данни');
    return bytes.byteLength;
  });
  startModels(names,control.signal);
  assert.equal(log.length,4);
  assert.deepEqual(await Promise.all(names.map(n=>read(n,control.signal))),[6,6,6,6]);
  assert.equal(log.length,6);
  assert.ok(log.slice(4).every(o=>o.file.endsWith('&retry=1')&&o.cache==='reload'));
  assert.deepEqual(log.slice(4).map(o=>o.file.split('?')[0]).sort(),['models/bds.bin','models/shell.bin']);

  env.navigator.connection={saveData:true};
  startModels(names,new AbortController().signal);
  assert.equal(log.length,6);
  env.navigator.connection.saveData=false;
  const cancelled=new AbortController();
  cancelled.abort();
  startModels(['site'],cancelled.signal);
  await assert.rejects(read('site',cancelled.signal),e=>e.name==='AbortError');
  assert.equal(log.length,7);
});


test('В панорамния режим балконите и лоджиите имат отделни изгледи за всеки етаж',()=>{
  const {panoramaId}=m.exports;
  const ids=new Set();
  for(let f=1;f<=3;f++)for(const unit of [2*f-1,2*f]){
    for(const [id,actual] of [['a3_balcony','a'+(2*f-1)+'_balcony'],
      ['a3_loggia','a'+(2*f-1)+'_loggia'],['a4_balcony','a'+(2*f)+'_balcony']]){
      assert.equal(panoramaId(id,unit),actual);
      ids.add(actual);
    }
    for(const id of ['ext_entry','f1_hall','a3_bed5','a4_kitchen'])assert.equal(panoramaId(id,unit),id);
  }
  assert.equal(ids.size,9);
});


test('Крилото изрязва видимостта само след близката равнина на камерата',()=>{
  const cover=new m.exports.Visibility();
  function visible(x,from,to,doors={}){
    const camera={position:{x,z:-from},fov:69,aspect:1.6};
    cover.update({pitch:0,yaw:0,lift:{level:0,gap:0},doors},2,camera,null,true);
    return cover.visible({min:{x:x-.018,z:-to-.018},max:{x:x+.018,z:-to+.018}});
  }
  assert.ok(!visible(11.3,3.65,5.18));
  assert.ok(visible(11.3,3.65,5.18,{f2_a4_bed2:1}));
  assert.ok(visible(11.3,4.41,5.18));
  assert.ok(!visible(10.4,5.42,7.1));
  assert.ok(visible(10.4,5.42,7.1,{u4:1}));
  assert.ok(visible(10.4,6.10,7.1));
});


test('Посочване на пода по време на отварянето изчаква вратата и пази посоката на погледа',()=>{
  const deltas=[1/120,1/60,1/25,.085];
  for(const furnished of [false,true])for(let level=0;level<=3;level++){
    const scene=level?'f'+level+'_hall':'ext_entry';
    for(const d of doorsOn(level,furnished))for(const sign of [-1,1]){
      const w=create({furnished,scene});
      const pull=sign*side(d.end,d)>0;
      const from=w.field.nearest(along(d,sign*1.35),1.04,false,p=>side(p,d)*sign>.36&&
        (!pull||distance(p,d.pivot)>distance(d.pivot,d.end)+.20));
      const to=grid(level,furnished,d.kind==='unit'&&d.role%2===1)
        .nearest(along(d,-sign*.6),.68,false,p=>sign*side(p,d)<-.25);
      assert.ok(from&&to,d.code);
      const yaw=m.exports.angle(from,to),pitch=-24;
      Object.assign(w.state,{x:from[0],y:from[1],yaw,pitch,z:planeZ(level,from)+eyeHeight});
      w.describe();
      assert.ok(w.door(d.code),d.code);
      let sent=false,t=0;
      for(let i=0;w.busy&&t<8;i++){
        const p=w.p,dt=deltas[i%deltas.length];
        if(!sent&&w.state.doors[d.code]>.56){
          assert.ok(w.move(to),d.code);
          sent=true;
        }
        w.tick(dt);t+=dt;
        if(w.state.doors[d.code]<1)assert.deepEqual(w.p,from,d.code);
        assert.ok(distance(w.p,p)<=1.58*dt+.0001,d.code);
        assert.equal(w.state.yaw,yaw);
        assert.equal(w.state.pitch,pitch);
        assert.equal(w.level,level);
      }
      assert.ok(sent&&!w.busy&&distance(w.p,to)<.001,d.code);
      assert.equal(w.state.doors[d.code],1);
    }
  }
});

test('Пантите и стъпките се чуват от правилната страна и изчакват първата крачка',()=>{
  const audio=new m.exports.RoomAudio(),cues=[];
  const w=create({scene:'ext_entry',signal:(kind,name,code)=>{
    if(kind==='sound')audio.recordedCue(name,w,code);
  }});
  audio.sample=(...args)=>cues.push(args);
  assert.equal(audio.recordedCue('latch',w,'entry'),false);
  audio.samples={duration:11.5};
  const before=w.p;
  w.look(0,0);
  assert.ok(w.door('entry'));
  finish(w);
  assert.deepEqual(w.p,before);
  assert.equal(cues.length,1);
  assert.equal(cues[0][0],17);
  assert.ok(cues[0][2]<0);
  w.look(180,0);
  assert.ok(w.door('entry'));
  finish(w);
  assert.equal(cues.length,3);
  assert.equal(cues[2][0],20);
  assert.ok(cues[2][2]>0);
  assert.deepEqual(w.p,before);
  for(const [material,first] of [['tile',0],['wood',4],['paving',8],['cement',12]]){
    const series=[];
    for(let n=0;n<4;n++){
      assert.ok(audio.recordedCue(material,w));
      const [slot,volume,pan,speed]=cues.at(-1);
      assert.ok(Number.isInteger(slot)&&slot>=first&&slot<first+4&&volume>0&&speed>0);
      assert.equal(pan<0,n%2===0);
      series.push(slot);
    }
    assert.equal(new Set(series).size,4);
  }
});

test('Звукът на релсата спира на последния кадър и моторът не се рестартира при оглеждане',()=>{
  const audio=new m.exports.RoomAudio(),events=[];
  Object.defineProperty(audio,'active',{value:true});
  audio.startDrive=state=>{events.push(state);audio.motion=state};
  audio.layer=()=>{};
  audio.follow({gap:0,height:.25});
  for(const gap of [.2,.45,.83,1])audio.follow({gap,height:.25});
  assert.equal(audio.motion,'');
  for(const gap of [.9,.74,.16,0])audio.follow({gap,height:.25});
  for(let n=1;n<100;n++)audio.follow({gap:0,height:.25+n*.04});
  audio.follow({gap:0,height:4.21});
  for(const gap of [.1,.5,.62,.99,1])audio.follow({gap,height:4.21});
  assert.equal(audio.motion,'');
  assert.deepEqual(events,['track','track','motor','track']);
});
