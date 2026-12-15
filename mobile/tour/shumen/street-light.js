// Hemispheres captured by tools/tour/capture-street.cjs. Each camera
// has its own origin; a reflection is a ray from the current pane, not a
// background image on that pane. Only the six small hemispheres are stored.
import probes from './street-probes.json';
const xyz=probes.map(([x,y,z,yaw])=>{
  const a=yaw*Math.PI/180;
  const axis=[Math.round(Math.sin(a)),0,-Math.round(Math.cos(a))];
  const coordinates=v=>'vec3('+v.map(t=>t.toFixed(3)).join(',')+')';
  return {center:coordinates([x,z,-y]),axis:coordinates(axis)};
});
export const streetLight=/* glsl */`
uniform sampler2D bounceMap;
uniform float hasBounce;
vec3 reflectStreet(vec3 orig, vec3 ray, float id, float lod, vec3 fallback){
  if(hasBounce<.5)return fallback;
  vec3 center,axis;
  ${xyz.map(({center,axis},i)=>(i?'else ':'')+(i===xyz.length-1?'':'if(id=='+i+'.)')+'{center='+center+';axis='+axis+';}').join('\n  ')}
  // Intersect the ray with the street enclosure. Account for the sloped
  // grade below the west elevation and the wings opposite each window.
  float ground=mix(.025,.784,1.-smoothstep(.1,7.44,-orig.z));
  vec3 lo=vec3(-21.2,ground,-25.);
  vec3 hi=vec3(27.,27.,20.);
  if(id==4.)hi.x=1.5;
  if(id==5.)lo.z=.05;
  vec3 reach=mix(lo,hi,step(vec3(0.),ray));
  vec3 travel=abs(reach-orig)/max(abs(ray),vec3(.0003));
  float t=max(.3,min(min(travel.x,travel.y),travel.z));
  // Above the local roof line, blend out box parallax to preserve the
  // unbounded sky. At the horizon the reflections move with the house.
  vec3 r=normalize(ray+(orig-center)*(1.-smoothstep(.155,.47,ray.y))/t);
  float away=dot(r,axis);
  vec2 uv=vec2(atan(dot(r,vec3(-axis.z,0.,axis.x)),max(away,.00001)),
               asin(clamp(r.y,-1.,1.)))*.318309886+.5;
  vec2 cell=vec2(mod(id,3.),floor(id/3.));
  float guard=.0021*exp2(lod);
  vec2 coord=(cell+clamp(uv,guard,1.-guard))/vec2(3.,2.);
  vec3 captured=textureLod(bounceMap,coord,lod).rgb;
  return mix(fallback,captured,smoothstep(.003,.128,away));
}
`;
