// Same XY, in metres, as the architectural shell, room picker and walking grid.
// Measure at the separating wall axes. The two balconies, return and loggia
// belong to the flats. Nothing around the lift, landing or stairs is selectable.
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.NDLots=factory();
})(typeof window==='object'?window:this,function(){
  'use strict';
  // One numbering and one set of anchors in the project and in the viewer.
  const spots={
    A:[[5.55,7.10],[8.65,8.85],[9.73,11.02],[6.22,9.73],[2.23,9.88],[1.45,7.37],[1.98,2.95],[2,-1.23]],
    B:[[8.64,5.25],[5.16,5.58],[5.72,2.18],[9,-.9],[9.12,2.42],[12.52,2.44],[12.87,5.14]]
  };
  const roomViews={
    A:["entry","util","loggia","bed4","bed5","bath","living","balcony"],
    B:["entry","utility","living","balcony","bed1","bed2","bath"]
  };
  const footprints=[
    [[0,11.8],[11.17,11.8],[11.17,10.125],[9.325,10.125],[9.325,6.175],[3.875,6.175],[3.875,-1.65],[4.10,-1.65],[4.10,-2.10],[0,-2.10]],
    [[3.875,6.175],[14.20,6.175],[14.20,0],[10.98,0],[10.98,-1.65],[3.875,-1.65]]
  ];
  const parcels=[
    {k:"shop",name:"Магазин",full:"Магазин за промишлени стоки",area:55.31,mark:[4.72,8.35],base:.02},
    {k:"g1",name:"Гараж 1",full:"Гараж 1",area:23.23,mark:[2.03,1.56],base:.80},
    {k:"g2",name:"Гараж 2",full:"Гараж 2",area:22.51,mark:[5.66,1.65],base:.80},
    {k:"g3",name:"Гараж 3",full:"Гараж 3",area:19.89,mark:[9.12,1.65],base:.80},
    {k:"g4",name:"Гараж 4",full:"Гараж 4",area:18.09,mark:[12.44,2.95],base:.80}
  ];
  const ground=[
    [[0,11.8],[11.225,11.8],[11.225,10.075],[9.325,10.075],[9.325,5.075],[0,5.075]],
    [[0,5.075],[3.81,5.075],[3.81,-1.47],[4.10,-1.47],[4.10,-2.10],[0,-2.10]],
    [[3.81,5.075],[7.46,5.075],[7.46,-1.65],[4.10,-1.65],[4.1,-1.47],[3.81,-1.47]],
    [[7.46,5.075],[10.69,5.075],[10.69,.2],[10.98,.2],[10.98,-1.65],[7.46,-1.65]],
    [[10.69,6.175],[14.20,6.175],[14.20,0],[10.98,0],[10.98,.2],[10.69,.2]]
  ];
  const render={x:53,y:1233,sx:100,sy:100,w:1526,h:1496};
  const crop={x:86,y:1130,sx:86.6,sy:86.6,w:1420,h:1374};
  const sheet={...crop,x:166,y:1203,w:2296,h:1516};
  function point([x,y],ref){
    return [(x*ref.sx+ref.x).toFixed(2),(ref.y-y*ref.sy).toFixed(2)];
  }
  function position(x,y,ref=render){
    const p=point([x,y],ref);
    return 'left:'+(100*p[0]/ref.w).toFixed(3)+'%;top:'+(100*p[1]/ref.h).toFixed(3)+'%';
  }
  function sideAt(x,y,level=1){
    return 1+(level===0?ground:footprints).findIndex(poly=>{
      let inside=false;
      for(let i=0,j=poly.length-1;i<poly.length;j=i++){
        const [ax,ay]=poly[i],[bx,by]=poly[j];
        if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
      }
      return inside;
    });
  }
  function overlay(unit,{ref=render,viewer=false,both=false,statuses}={}){
    const active=(unit-1)%2,other=1-active,first=unit-active;
    let s=`<svg class="lot-map" viewBox="0 0 ${ref.w} ${ref.h}" preserveAspectRatio="none" aria-hidden="true" focusable="false">`;
    // Inactive first so a shared wall always has the selected stroke.
    for(const i of [other,active]){
      const n=first+i,selected=i===active;
      const pts=footprints[i].map(p=>point(p,ref).join(',')).join(' ');
      const tag=viewer?`data-cmd="apt" data-val="${n}"`:`data-act="unit" data-u="${n}"`;
      const status=statuses?.[n]?.status;
      const cls=status==='sold'||status==='reserved'?status:'';
      s+=`<g class="lot ${cls}${selected?' selected':''}" ${tag}><title>Апартамент ${n}</title><polygon class="lot-key" points="${pts}"/><polygon class="lot-tint" points="${pts}"/>`;
      if(!selected||both){
        const [x,y]=point(i===0?[2,3.54]:[5.90,1.9],ref);
        const scale=ref.sx/100;
        s+=`<g class="lot-number" transform="translate(${x} ${y}) scale(${scale})"><rect x="-124" y="-56" width="248" height="112" rx="26"/><text x="0" y="24">Ап. ${n}</text></g>`;
      }
      s+='</g>';
    }
    return s+'</svg>';
  }
  return {spots,roomViews,footprints,ground,parcels,position,point,overlay,sideAt,render,crop,sheet};
});
