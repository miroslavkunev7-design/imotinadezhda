// Камера с праволинейна проекция за равноправоъгълни панорами. +Y е център,
// +X е вдясно, +Z е горе. Маркерите, планът и шейдърът работят в едни и същи метри.
export const radians = Math.PI / 180;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const delta = (a,b) => ((b-a+180)%360+360)%360-180;
export const ease = t => t*t*(3-2*t);
export function direction(yaw,pitch) {
  const a=yaw*radians,b=pitch*radians;
  return [Math.sin(a)*Math.cos(b), Math.cos(a)*Math.cos(b), Math.sin(b)];
}
export function camera(width,height,{yaw,pitch,zoom}) {
  const aspect=width/height;
  const ty=clamp(1.05/Math.sqrt(aspect),.57,1.34)/zoom;
  const tx=ty*aspect;
  const a=yaw*radians;
  const right=[Math.cos(a),-Math.sin(a),0];
  const up=direction(yaw,pitch+90);
  const ahead=direction(yaw,pitch);
  return {width,height,right,up,ahead,tx,ty};
}
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export function project(lens,yaw,pitch) {
  const ray = direction(yaw,pitch);
  const depth=dot(ray,lens.ahead);
  if (depth<=.02) return null;
  return [
    (1+dot(ray,lens.right)/(depth*lens.tx))*lens.width/2,
    (1-dot(ray,lens.up)/(depth*lens.ty))*lens.height/2
  ];
}

const vertex = 'attribute vec2 point;varying vec3 ray;uniform mat3 lens;void main(){gl_Position=vec4(point,0.,1.);ray=lens*vec3(point,1.);}';
const fragment = 'precision highp float; varying vec3 ray; uniform sampler2D pano,layers; uniform vec3 shift; uniform float alpha;'+
  'vec2 uv(vec3 r){return vec2(fract(0.5+atan(r.x,r.y)*0.15915494309),0.5-asin(clamp(r.z,-1.,1.))*0.31830988618);}'+
  'void main(){vec3 v=normalize(ray);vec2 p=uv(v);'+
  // Малко преместване в реален мащаб. Дълбочината е 1/(1+d), d в метри.
  // Пресичаме лъча от преместената камера със сферата на всяка видима повърхност.
  'if(dot(shift,shift)>0.000001){vec3 side=shift-dot(shift,v)*v;'+
    'for(int i=0;i<2;i++){float z=texture2D(layers,p).r; vec3 parallax=side*min(1.35,z/max(0.001,1.-z));'+
      'p=uv(normalize(v*sqrt(max(.2,1.-dot(parallax,parallax)))+parallax));}}'+
  'gl_FragColor=vec4(texture2D(pano,p).rgb,alpha);}';

function shader(gl,type,src){
  const part=gl.createShader(type);
  gl.shaderSource(part,src);gl.compileShader(part);
  if (!gl.getShaderParameter(part,gl.COMPILE_STATUS)) throw Error('shader');
  return part;
}
const isPowerOf2 = n => (n & (n-1))===0;

class WebGLLens {
  constructor(canvas,gl) {
    this.canvas=canvas;this.gl=gl;
    this.images=new Map();
    const program=gl.createProgram();
    const v=shader(gl,gl.VERTEX_SHADER,vertex);
    const f=shader(gl,gl.FRAGMENT_SHADER,fragment);
    gl.attachShader(program,v);gl.attachShader(program,f);
    gl.linkProgram(program);
    gl.deleteShader(v);gl.deleteShader(f);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('program');
    gl.useProgram(program);
    this.program=program;
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const index=gl.getAttribLocation(program,'point');
    gl.vertexAttribPointer(index,2,gl.FLOAT,false,0,0);
    gl.enableVertexAttribArray(index);
    const loc=name=>gl.getUniformLocation(program,name);
    this.lens=loc('lens');this.shift=loc('shift');this.alpha=loc('alpha');
    gl.uniform1i(loc('pano'),0);
    gl.uniform1i(loc('layers'),1);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    this.max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.accelerated=true;
  }
  keep(frames){
    // Между две позиции се пазят най-много две панорами и двете карти за дълбочина.
    const live=new Set(frames.flatMap(frame=>[frame.image,frame.depth]));
    for (const [image,texture] of this.images) if(!live.has(image)){
      this.gl.deleteTexture(texture);
      this.images.delete(image);
    }
  }
  bind(image,unit){
    const gl=this.gl;
    gl.activeTexture(gl.TEXTURE0+unit);
    if(this.images.has(image)){
      gl.bindTexture(gl.TEXTURE_2D,this.images.get(image));return;
    }
    const texture=gl.createTexture();
    this.images.set(image,texture);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    const wrap=isPowerOf2(image.width)&&isPowerOf2(image.height);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap?gl.REPEAT:gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  }
  paint(frame,basis,alpha=1,shift) {
    const gl=this.gl;
    gl.viewport(0,0,this.canvas.width,this.canvas.height);
    if(alpha<1)gl.enable(gl.BLEND);else gl.disable(gl.BLEND);
    this.bind(frame.image,0);
    this.bind(frame.depth || frame.image,1);
    gl.uniform1f(this.alpha,alpha);
    gl.uniform3fv(this.shift,frame.depth && shift ? shift : [0,0,0]);
    gl.uniformMatrix3fv(this.lens,false,[
      ...basis.right.map(v=>v*basis.tx),
      ...basis.up.map(v=>v*basis.ty),
      ...basis.ahead
    ]);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  dispose(){
    this.keep([]);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteProgram(this.program);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// И при изключен WebGL запазваме сферичната проекция и връзките между стаите.
class CanvasLens {
  constructor(canvas) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d',{alpha:false});
    if(!this.ctx)throw Error('canvas');
    this.max=2048;this.accelerated=false;
    this.images=new Map();
    this.angles=Float32Array.from({length:4097},(_,i)=>Math.atan(i/4096)/Math.PI);
  }
  pixels(image){
    if (!this.images.has(image)) {
      const copy=document.createElement('canvas');
      const w=copy.width=Math.min(image.width,this.max);
      const h=copy.height=w>>1;
      const ctx=copy.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(image,0,0,w,h);
      const data=new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer);
      this.images.set(image,{w,h,data});
      copy.width=copy.height=0;
    }
    return this.images.get(image);
  }
  keep(frames){
    for(const key of this.images.keys()) if (!frames.some(f=>f.image===key))this.images.delete(key);
  }
  paint(frame,lens,alpha=1){
    const {w,h,data}=this.pixels(frame.image);
    const W=this.canvas.width,H=this.canvas.height;
    if(!this.result || W!==this.result.width || H!==this.result.height){
      this.result=this.ctx.createImageData(W,H);
      this.output=new Uint32Array(this.result.data.buffer);
    }
    const out=this.output,atan=this.angles;
    const rx=lens.right[0]*lens.tx, ry=lens.right[1]*lens.tx;
    const dx=2*rx/W, dy=2*ry/W;
    let i=0;
    for(let j=0;j<H;j++){
      const sy=(1-(j+.5)*2/H)*lens.ty;
      let x=lens.ahead[0]-rx+dx*.5+lens.up[0]*sy;
      let y=lens.ahead[1]-ry+dy*.5+lens.up[1]*sy;
      const z=lens.ahead[2]+lens.up[2]*sy;
      const az=Math.abs(z);
      for(let k=0;k<W;k++,x+=dx,y+=dy){
        const ax=Math.abs(x),ay=Math.abs(y);
        const horizontal=Math.sqrt(x*x+y*y) || 1e-8;
        let yaw=ax<=ay?atan[ax/ay*4096+.5|0]:.5-atan[ay/ax*4096+.5|0];
        if(y<0)yaw=1-yaw;
        const u=(.5+(x<0?-.5:.5)*yaw)*w|0;
        const pitch=az<=horizontal?atan[az/horizontal*4096+.5|0]:.5-atan[horizontal/az*4096+.5|0];
        const v=Math.min(h-1,(.5+(z>0?-pitch:pitch))*h|0);
        out[i++]=data[v*w+(u===w?0:u)];
      }
    }
    if(alpha>=1)this.ctx.putImageData(this.result,0,0);
    else {
      this.mix ||= document.createElement('canvas');
      if(this.mix.width!==W||this.mix.height!==H){this.mix.width=W;this.mix.height=H}
      this.mix.getContext('2d').putImageData(this.result,0,0);
      this.ctx.globalAlpha=alpha;this.ctx.drawImage(this.mix,0,0);this.ctx.globalAlpha=1;
    }
  }
  dispose(){this.keep([]);this.result=this.output=null}
}

export function createLens(host,restore,forceCanvas=false){
  const make=()=>{
    const canvas=document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');
    host.replaceChildren(canvas);
    return canvas;
  };
  if(!forceCanvas){
    try{
      const canvas=make();
      const gl=canvas.getContext('webgl',{antialias:false,alpha:false,depth:false,stencil:false,powerPreference:'low-power'});
      if(gl && gl.getParameter(gl.MAX_TEXTURE_SIZE)>=2048) {
        const view=new WebGLLens(canvas,gl);
        canvas.addEventListener('webglcontextlost',event=>{
          event.preventDefault();
          if(canvas.isConnected)restore();
        },{once:true});
        return view;
      }
    }catch{}
  }
  return new CanvasLens(make());
}
