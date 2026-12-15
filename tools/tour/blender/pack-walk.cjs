/* Compile a Blender/Cycles export into independently streamable indexed meshes.
 * node pack-walk.cjs <dir> <web-dir> bds core shell interior site
 * Positions are quantized in metres on export only. Parent transforms use the
 * unchanged survey coordinates, including when a landing is above ground.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const finishStyle = require('./pack-finish.cjs');
const zlib = require('node:zlib');
const {spawnSync} = require('node:child_process');
const {MeshoptEncoder} = require('meshoptimizer');
const [base, dest, ...names] = process.argv.slice(2);
// Store local panel coordinates, independent of world position and slope.
// Separate the parked cars from the district to apply the clear-coat shader
// only to visible cars, without another texture or draw call.
const vehicles=new Map(require('./vehicles.json').map(v=>{
  const angle=v.yaw*Math.PI/180, rake=Math.atan(v.slope||0);
  return ['SITE_car_'+v.name,{...v,cos:Math.cos(angle),sin:Math.sin(angle),
    pitch:Math.sin(rake),rise:Math.cos(rake),rgb:Buffer.from(v.color.slice(1),'hex')}];
}));
const trims={SITE_auto_window:37,SITE_auto_black:98,SITE_auto_rim:99,SITE_auto_lens:100,
             SITE_auto_red:101,SITE_auto_rubber:102,SITE_auto_plate:103};
const clamp = (x, max=255)=>Math.max(0, Math.min(max,Math.round(x)));
const read = (file, C=Float32Array)=>{
  const raw = fs.readFileSync(file);
  return new C(raw.buffer, raw.byteOffset, raw.byteLength/C.BYTES_PER_ELEMENT);
};
function writeMesh(location, name, directory){
  const load=(key,C)=>read(path.join(location,key+'.bin'),C);
  const consolidated = fs.existsSync(path.join(location,'lit.bin'));
  const scene=JSON.parse(fs.readFileSync(path.join(location,'scene.json')));
  const objects=load('obj',Int32Array), materials=load('mat',Int32Array);
  const pos=load('pos'), normals=load(consolidated?'smooth':'norm'), face=load('face'), uv=load(consolidated?'tiles':'uv2');
  const sourceUV=load('uv');
  const textiles=name==='interior'&&fs.existsSync(path.join(location,'textiles.bin'))?
    load('textiles'):null;
  if(textiles&&textiles.length!==uv.length)throw Error('Stale textile coordinates');
  const lights=load(consolidated?'lit':'color');
  const groups = new Map(), vertex = Buffer.alloc(20);
  const exterior=name==='site', home=(name==='interior'||name==='bds');
  // The repeated floors shift by exactly 2.90 m. A half-millimetre grid
  // represents that translation and every slab datum exactly. Quantizing
  // the source at 16/32766 m left sub-pixel cracks at wall/slab seams.
  const radius = exterior ? 208 : 32766/2000;
  const stems=exterior?new Map():null;
  const groupSize=new Uint32Array(scene.objects.length);
  for(const id of objects)groupSize[id]++;
  for(let i=0;i<objects.length;i++){
    const o=scene.objects[objects[i]], mat=scene.materials[materials[i]];
    const k=3*i;
    const zi=9*i;
    if(exterior&&o.name.startsWith('SITE_flowers'))continue;
    if(exterior&&o.name.startsWith('SITE_stem')){
      // Use the physical end of each stalk for both the close meshes and
      // the lower resolution clusters, even if the planter is relocated.
      let tip=stems.get(o.name);
      for(let j=zi;j<zi+9;j+=3){
        if(!tip||pos[j+2]>tip[2]){
          tip=Array.from(pos.subarray(j,j+3));
          stems.set(o.name,tip);
        }
      }
    }
    const down = face[k+2] < -.9;
    // The F3 slab follows the same stairwell outline as the F2 slab.
    // Reuse its reveal at each level, with the cap on the roof kept separately.
    if(name==='shell'&&o.name==='STR_F2_slab')continue;
    // A continuous cladding wraps all floor edges. Its thickness at the
    // corners is only 0.6 mm. Don't rasterize the concealed ends of the slabs
    // or the masonry underneath the returns at the same depth.
    if(/^STR_F[123]_slab$/.test(o.name)&&Math.abs(face[k+2])<.01){
      const x=(pos[zi]+pos[zi+3]+pos[zi+6])/3;
      const y=(pos[zi+1]+pos[zi+4]+pos[zi+7])/3;
      if(x<9.21||x>13.86||y<6.12||y>11.46)continue;
    }
    if(/^STR_(?:F[123]_skin_(?:SA|SB|S|N)|G_skin_(?:SG|SB|S|N))$/.test(o.name)&&Math.abs(face[k])>.999){
      const x=pos[zi],y=(pos[zi+1]+pos[zi+4]+pos[zi+7])/3;
      if(Math.abs(x)<.00015&&(y>11.45||y<-.15)&&face[k]<0)continue;
      if(o.name==='STR_G_skin_SG'&&Math.abs(x-4.1)<.00015&&face[k]>0)continue;
      if(o.name==='STR_G_skin_SB'&&Math.abs(x-10.98)<.00015&&face[k]>0)continue;
      if(Math.abs(x-14.2)<.00015&&(y>11.45||y<.35)&&face[k]>0)continue;
      if(y<-1.30&&(Math.abs(x-3.65)<.00015||Math.abs(x-7.75)<.00015))continue;
    }
    const cap=name==='shell' && down && o.name==='STR_ROOF_slab';
    const label=mat.name, mapped=uv[6*i]>=0;
    let type = {lamp:6,metal:5,glass:2,frost:3,mirror:4,veil:7}[mat.cat] || (mapped?0:1);
    if(textiles&&textiles[6*i]>=0){
      if(type!==1)throw Error('Conflicting lightmaps on '+o.name);
      type=8;
    }
    if(type===2 && /dark|oven|screen|tv/i.test(label))type=5;
    const glass = (type===2 || type===3 || type===7);
    const n=o.name;
    const vehicle=exterior&&vehicles.get(n);
    let node = o.node || '';
    const detail = home && /BDS|BED|BATH|HALL|LIVING|LIGHTS|BALCONY|KITCHEN|UTIL|TERRACE/.test(o.group);
    let layer = home ? (detail?o.group:'layout') :
      (name==='core' ? (o.group.startsWith('CORE')?o.group:'structure') :
        (exterior ? (/tree|foliage|shrub|lamp|flowers|leaves|leaf_crown/.test(n)?'garden':'district') : 'shell'));
    if(!node && (layer==='district'||layer==='shell')){
      const x=(pos[zi]+pos[zi+3]+pos[zi+6])/3-7.1;
      const y=(pos[zi+1]+pos[zi+4]+pos[zi+7])/3-4.85;
      if(exterior&&Math.hypot(x,y)>13)
        layer='nearby'+Math.floor((Math.atan2(y,x)+Math.PI)*4/Math.PI)%8;
      if(!exterior)
        layer='shell'+Math.min(3,Math.max(0,Math.floor((pos[zi+2]-.5)/2.9)));
    }
    if(n.endsWith('_balcony_tiles'))layer=home?'terrace':'bareTiles';
    // Keep major neighbouring façades, low furniture and the two
    // separate outdoor terraces in tight world bounds. The viewer can
    // now omit the whole batch when it is entirely behind a wall or
    // under the sill. No triangles are removed from the model.
    let cluster='';
    if(!node&&!glass){
      if(exterior&&groupSize[objects[i]]>1200&&/^SITE_(?:fronts|car)_/.test(n)){
        cluster=n;
        layer=vehicle?'vehicle':'district';
      }else if(name==='shell'){
        // Window systems are dense and live on one side of one floor.
        // Keep the masonry in a single batch and test the four runs of
        // profiles and the shutter blades separately against its silhouette.
        const run=/^STR_F[123]_F[123]_([A-Z]+)/.exec(n)?.[1];
        if(run)cluster=/^(?:A|B|C|D)$/.test(run)?'south':run==='LG'?'N':run;
        else if(/^STR_G_G_garage[1-4]_/.test(n))cluster='shutters';
        else if(n==='STR_ROOF_caps')cluster='cap';
      }else if(o.group==='APT3_OUT'){
        cluster=pos[zi+1]>6?'loggia':'balcony';
      }else if(name==='interior'&&o.plantPart&&/LIVING|KITCHEN/.test(layer)){
        // Leaves are detailed at arm's length. With the entire sofa in
        // the same batch they would still draw from behind a window sill.
        cluster='planter';
      }else if(name==='interior'&&/BED/.test(layer)&&/duvet|linen|blanket|pillow|cushion/.test(n)){
        cluster='bedding';
      }else if(name==='interior'&&/LIVING|BED|BATH|KITCHEN/.test(layer)){
        // A planar mirror must remain one complete optical surface.
        cluster=type!==4&&Math.max(pos[zi+2],pos[zi+5],pos[zi+8])<7.90?'low':'tall';
      }else if(name==='bds'&&detail){
        cluster=(pos[zi+1]>5.4?'north':'south')+(pos[zi+2]>8.36?'-high':'');
      }
    }
    const key = [layer,node,+glass,cluster].join(':');
    let group=groups.get(key);
    if(!group){
      group={node,layer,glass,buffer:[],seen:new Map(),indices:[]};
      groups.set(key,group);
    }
    // Distinct surface IDs add high-frequency material detail at grazing angles.
    let finish=0;
    if(/wall|bds_ceiling|plaster|stucco|claypaint|mist/i.test(label))finish=1;
    if(/bds_floor|concrete$/i.test(label))finish=2;
    if(/walnut|door_wood/i.test(label))finish=3;
    if(/oak|veneer/i.test(label))finish=4;
    if(/fabric|linen|canvas|pillow|carpet|sofa|throw|bedding|curtain|drape|sage|clay$|cushion|pouf|rug/i.test(label))finish=5;
    if(/pavers/i.test(label))finish=6;
    if(/travertine/i.test(label))finish=7;
    if(/asphalt/i.test(label))finish=8;
    if(/laminate/i.test(label))finish=9;
    if(/marble|stone_beige|APT3_stone/i.test(label))finish=10;
    if(/grass/i.test(label))finish=11;
    if(/CORE_(?:stone|granite|skirting)|^curb$/i.test(label))finish=12;
    if(label==='CORE_door_panel')finish=13;
    if(label==='APT3_rug_jute')finish=89;
    if(label==='APT3_rug_wool')finish=90;
    if(/tile|STR_shop_floor/i.test(label))finish=14;
    if(/STR_glass_rail/.test(label))finish=15;
    if(/steel|brushed|satin|alum/i.test(label))finish=16;
    if(/leaves|leaf|shrubs/i.test(label))finish=17;
    if(label==='STR_balc_tile'||label==='STR_shop_floor')finish=18;
    if(label==='CORE_door_wood')finish=19;
    if(label==='SITE_path_pavers')finish=20;
    if(label==='SITE_street_stone')finish=21;
    if(label==='SITE_bitumen')finish=22;
    if(label==='SITE_aggregate')finish=23;
    if(label==='SITE_court')finish=8;
    if(/faded_render|grey_render/.test(label))finish=1;
    if(/^CORE_.*_door\d+_frame/.test(n)&&label==='CORE_door_frame')finish=24;
    if(label==='CORE_number')finish=25;
    if(/^CORE_.*_door\d+_(hardware|handle)/.test(n)&&type===5)finish=26;
    if(/_elev_(?:frame|slide|trim|header|jamb|head|shell|lintel)/.test(n)&&label==='CORE_steel')finish=27;
    if(label==='CORE_tile_floor')finish=28;
    if(label==='CORE_skirting')finish=29;
    if(label==='ceiling_white')finish=30;
    if(label==='door_white')finish=/_frame$/.test(n)?31:32;
    if(/^APT3_skirt_/.test(label))finish=33;
    if(home&&label==='lacquer_white')finish=34;
    if(/^SITE_(?:light_)?pane$/.test(label))finish=35;
    if(vehicle)finish=trims[label]||36;
    if(/^SITE_flowers/.test(n))finish=38;
    if(/^SITE_(?:neighbors|fronts)/.test(n)&&/^(?:SITE_(?:facade|white|brick|.*render|slate|oat|ecru)|stucco_white)$/.test(label))finish=39;
    if(/potted_plant_0[0-9]_leaves|APT3_leaf_|shrub_0[0-9]_leaves|^SITE_leaves/.test(label))finish=40;
    if(/^CORE_grey_(?:door|frame)$/.test(label))finish=41;
    if(label==='CORE_steel'&&/_elev_frame/.test(n))finish=42;
    if(label==='street_lamp_01')finish=43;
    if(label==='CORE_sill_alu')finish=44;
    if(label==='APT4_walnut'&&/kit_|kitchen/.test(n))finish=45;
    if(home&&/^(ceramic_white|APT3_solid_white)$/.test(label))finish=46;
    if(home&&/^(tv_screen|APT3_glass_dark)$/.test(label))finish=47;
    if(label==='APT3_towel')finish=48;
    if(label==='CORE_lift_walnut')finish=49;
    if(label==='CORE_steel'&&n==='CORE_CABIN_control')finish=50;
    if(label==='CORE_lift_key')finish=51;
    if(label==='APT3_shade_lit')finish=52;
    if(label==='APT3_opal_lit')finish=53;
    if(label==='CORE_lift_screen')finish=54;
    if(label==='CORE_steel'&&/^CORE_CABIN_slide/.test(n))finish=55;
    if(label==='CORE_lift_led')finish=56;
    if(label==='CORE_sill_alu'&&/_bell$/.test(n))finish=57;
    if(label==='CORE_text_black'||label==='CORE_handle_black'&&/_call$/.test(n))finish=58;
    if(n==="CORE_G_intercom")finish=label==="CORE_steel"?70:71;
    if(n==="CORE_G_intercom_buttons")finish=label==="tv_screen"?73:72;
    if(n==="CORE_G_intercom_speaker")finish=74;
    if(n.startsWith("SITE_planter"))finish=75;
    if(n.startsWith("SITE_compost"))finish=76;
    if(home&&/^APT[34]_(art2?|print(_blue)?)$/.test(label))finish=77;
    if(label==='APT3_oak'||label==='APT4_walnut')finish=78;
    if(finish===78&&n.endsWith('_dining_top'))finish=93;
    if(label==='APT3_pot_earth')finish=94;
    if(o.plantPart==='pebbles'||o.plantPart==='dirt')finish=94;
    if(o.plantPart==='pot'&&/^potted_plant_0[12]_pot$/.test(label))finish=95;
    if(label==='lacquer_white'&&/_kit_.*carcass/.test(n))finish=96;
    if(label==='APT3_headboard')finish=79;
    if(label==='APT3_stone')finish=80;
    if(/^CORE_.*_switch$/.test(n))finish=81;
    if(label==='CORE_white_rim')finish=82;
    if(label==='garage_door')finish=83;
    if(exterior&&/^SITE_(flatroof|garages_roof)/.test(n))finish=84;
    if(/^CORE_.*_(?:rail_|guard)/.test(n)&&label==='CORE_powder_black')finish=87;
    if(/^CORE_.*_(?:stair|landing)/.test(n)&&label==='CORE_stone')finish=88;
    if(finish===35&&/^SITE_fronts_555639300_/.test(n))finish=85;
    const accent=type===1&&finishStyle.get(label);
    if(accent)finish=accent;
    if(accent===62&&o.plantPart==='pot')finish=104;
    if(accent===62&&['dirt','ground'].includes(o.plantPart))finish=105;
    // On each chromed fitting use the free UV channel for the actual
    // radial coordinates of the two spray faces, projected from the mesh.
    let shower=null;
    if(type===5&&n.endsWith('_shower_column')){
      const lo=Math.min(pos[zi+2],pos[zi+5],pos[zi+8])-6.5;
      const hi=Math.max(pos[zi+2],pos[zi+5],pos[zi+8])-6.5;
      const flipped=n.startsWith('APT4_');
      if(Math.abs(lo-2.045)<.0001&&Math.abs(hi-2.05)<.0001){
        finish=106;shower=flipped?[13.4,4.559,.11]:[.8,7.871,.11];
      }else if(Math.abs(lo-1.55)<.0001&&Math.abs(hi-1.552)<.0001){
        finish=107;shower=flipped?[13.37,4.294,.045]:[.83,8.136,.045];
      }
    }
    if(finish===46&&n.endsWith('_vanity_basin'))finish=108;
    if(finish===46&&n.endsWith('_vanity_top'))finish=109;
    // A window can have two triangles but should have just one apartment
    // behind it. Project its physical opening onto the wall tangent and
    // reserve the unused secondary UVs for a stable, perspective-correct
    // inset. The seed belongs to the opening, not to the pixel on screen.
    let pane=null;
    if(finish===35&&type===1&&Math.abs(face[k+2])<.001&&Math.hypot(pos[zi]-7,pos[zi+1]-5)<107){
      const xy=[0,3,6].map(d=>pos[zi+d]*face[k+1]-pos[zi+d+1]*face[k]);
      const z=[pos[zi+2],pos[zi+5],pos[zi+8]];
      const x0=Math.min(...xy),z0=Math.min(...z);
      const width=Math.max(...xy)-x0,height=Math.max(...z)-z0;
      if(width>.26&&width<2.2&&height>.62&&height<2.24){
        const seed=(Math.round(7*x0)*541+Math.round(8*z0)*127+7313)>>>0;
        pane={xy,z,x0,z0,width,height,id:1+(seed%251)};
        finish=86;
      }
    }
    // Distance to both sides of the short axis on each extruded profile.
    // Keep this datum in the object frame as the casement and latch turn.
    let profile=null;
    if(label==='bds_reveal')finish=96;
    if(label==='STR_inner_sill')finish=97;
    const joinery=finish===24||finish===31||finish===33||finish===96;
    if((type===0||type===1)&&(joinery||label==='CORE_alu_black'||label==='window_frame'||
        (label==='metal_black'&&n.startsWith('STR_')))){
      if(!joinery)finish=label==='metal_black'?92:91;
      const spans=[0,1,2].map(d=>{
        const a=pos[zi+d],b=pos[zi+d+3],c=pos[zi+d+6];
        const min=Math.min(a,b,c),max=Math.max(a,b,c);
        return {d,min,max,len:max-min};
      }).sort((a,b)=>a.len-b.len);
      if(spans[0].len<.0004&&spans[1].len>.005&&spans[1].len<.28&&spans[2].len>.036)profile=spans[1];
    }
    const ids=[];
    for(let j=0;j<3;j++){
      const u=zi+3*j, w=6*i+2*j;
      const val=[pos[u],pos[u+2]+(cap?.007:0),-pos[u+1]];
      const norm=[normals[u],normals[u+2],-normals[u+1]];
      for(let d=0;d<3;d++){
        if(Math.abs(val[d])>radius)throw new RangeError(n+' '+val);
        // Keep millimetre precision at entrances while allowing the surrounding
        // district to span 416 m. Shared vertices quantize identically.
        const x=val[d], a=Math.abs(x);
        const packed=exterior?Math.sign(x)*(a<=28?a*768:21504+(a-28)*62.56):x*32766/radius;
        vertex.writeInt16LE(Math.round(packed),d*2);
        vertex[8+d]=clamp((norm[d]+1)*127.5);
      }
      vertex[6]=type;
      vertex[7]=finish;
      vertex[11]=clamp(mat.rough*255);
      const coords=type===8?textiles:accent||finish===77?sourceUV:uv;
      vertex.writeUInt16LE(clamp(coords[w]*65535,65535),12);
      vertex.writeUInt16LE(clamp(coords[w+1]*65535,65535),14);
      let color=mat.rgb;
      if(type===1||type===8){
        const c = [lights[u],lights[u+1],lights[u+2]];
        const peak=Math.max(0,...c);
        if(peak>0.0001)color=c.map(x=>Math.max(0,x)/(1+peak));
        else color=color.map(x=>x*.24);
      }
      for(let d=0;d<3;d++)vertex[16+d]=type===0?0:clamp(Math.sqrt(Math.max(0,color[d]))*255);
      vertex[19]=clamp(mat.metal*255);
      if(shower){
        for(let d=0;d<2;d++){
          const q=(pos[u+d]-shower[d])/shower[2];
          vertex.writeUInt16LE(clamp((.5+.5*q)*65535,65535),12+2*d);
        }
      }
      if(pane){
        vertex.writeUInt16LE(clamp((pane.xy[j]-pane.x0)*65535/pane.width,65535),12);
        vertex.writeUInt16LE(clamp((pane.z[j]-pane.z0)*65535/pane.height,65535),14);
        vertex[19]=pane.id;
      }
      // A texel-lit vertex no longer needs a color. Reuse those four bytes
      // for Blender's original UVs at 1/1024 m resolution. The second UV set
      // follows the object when a door, lever or elevator car moves.
      if(type===0){
        for(let d=0;d<2;d++)vertex.writeUInt16LE(clamp(sourceUV[w+d]*1024+32768,65535),16+2*d);
      }
      if(joinery||finish===91||finish===92){
        const x=profile?pos[u+profile.d]:0;
        const axis=profile?[x-profile.min,profile.max-x]:[.5,.5];
        for(let d=0;d<2;d++){
          const dist=clamp(axis[d]*32768,32767);
          if(type===0)vertex.writeUInt16LE(32768+dist,16+2*d);
          else vertex.writeUInt16LE(dist,12+2*d);
        }
      }
      if(vehicle){
        const {location,cos,sin,pitch,rise,wagon,rgb}=vehicle;
        const x=pos[u]-location[0],y=pos[u+1]-location[1],z=pos[u+2]-location[2];
        const e=x*cos+y*sin;
        const ahead=(e*rise+z*pitch)/(wagon?1.066:1),across=y*cos-x*sin;
        const height=z*rise-e*pitch;
        vertex.writeUInt16LE(clamp((ahead*.2+.5)*65535,65535),12);
        vertex.writeUInt16LE(clamp((across*.4+.5)*65535,65535),14);
        vertex.writeUInt16LE(clamp(height*16384+32768,65535),16);
        // R and G share the two unused 8-bit attributes, B uses shade.z.
        vertex[6]=rgb[0];vertex[11]=rgb[1];vertex[18]=rgb[2];
        vertex[19]=clamp(((vehicle.yaw+360)%360)*255/360);
      }
      const signature=vertex.toString('latin1');
      let id=group.seen.get(signature);
      if(id===undefined){
        id=group.buffer.length;
        group.seen.set(signature,id);
        group.buffer.push(Buffer.from(vertex));
      }
      ids.push(id);
    }
    if(ids[0]!==ids[1]&&ids[1]!==ids[2]&&ids[2]!==ids[0])group.indices.push(...ids);
  }

  let total=0, vertices=0;
  const header = {schema:2, radius, district:exterior, garden:scene.garden, groups:[]}, chunks=[];
  if(textiles)header.textiles=true;
  if(stems?.size)header.stems=Array.from(stems.values(),p=>p.map(x=>+x.toFixed(4)));
  for(const g of groups.values()){
    const raw = Buffer.concat(g.buffer);
    const index = Uint32Array.from(g.indices);
    if(index.length===0)continue;
    const [order,count]=MeshoptEncoder.reorderMesh(index,true,true);
    const sorted=Buffer.alloc(count*20);
    for(let v=0;v<order.length;v++){
      if(order[v]<count)raw.copy(sorted,order[v]*20,v*20,v*20+20);
    }
    const data=MeshoptEncoder.encodeVertexBuffer(sorted,count,20);
    const idx=MeshoptEncoder.encodeIndexBuffer(new Uint8Array(index.buffer),index.length,4);
    header.groups.push({node:g.node,layer:g.layer,glass:g.glass,nv:count,ni:index.length,vb:data.length,ib:idx.length});
    chunks.push(data,idx);
    total+=index.length/3;vertices+=count;
  }
  const meta = Buffer.from(JSON.stringify(header)),len=Buffer.alloc(4);
  len.writeUInt32LE(meta.length);
  const output=Buffer.concat([len,meta,...chunks]);
  const compressed=zlib.gzipSync(output,{level:9});
  fs.writeFileSync(path.join(directory,name+'.bin'),compressed);
  console.log(name,total,'triangles',vertices,'vertices',header.groups.length,'groups',compressed.length,'bytes');
  const exe=process.env.TOUR_WORK && path.join(process.env.TOUR_WORK,'web/lightmap');
  if(!process.env.GEOMETRY_ONLY && exe && fs.existsSync(exe) && fs.existsSync(path.join(location,'light.f32'))){
    const res=spawnSync(exe,[location,''+scene.size,path.join(directory,name+'.webp'),process.env.WEB_QUALITY||'94'],{stdio:'inherit'});
    if(res.status!==0) throw new Error('Denoise failed');
  }
}
async function main(){
  await MeshoptEncoder.ready;
  fs.mkdirSync(dest,{recursive:true});
  for(const n of names)writeMesh(path.join(base,n),n,dest);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
