import{H as Mr,J as Sc,_ as cn,a as Ef,c as Ee,d as Ae,e as yr,f as bc,h as Zn,i as Af,j as Dn,k as vc,l as xc,m as Ot,n as Xt,o as Fo,q as Uo,u as yc,v as _r,w as _c,x as Mc,y as wc}from"./part-chunk-GDNOJ57F.js";Ee();Ae();Ee();Ae();Ee();Ae();/**
 * @license
 * Copyright 2010-2025 Three.js Authors
 * SPDX-License-Identifier: MIT
 */var Zc=0,bl=1,$c=2;var vl=1,Qc=2,Cn=3,pn=0,It=1,Ze=2,qn=0,_i=1,xl=2,yl=3,_l=4,eh=5,ri=100,th=101,nh=102,ih=103,sh=104,rh=200,ah=201,oh=202,lh=203,jr=204,Yr=205,ch=206,hh=207,uh=208,fh=209,dh=210,ph=211,mh=212,gh=213,bh=214,wa=0,Sa=1,Ea=2,Mi=3,Aa=4,Ta=5,Ra=6,Ca=7,Ml=0,vh=1,xh=2,Xn=0,yh=1,_h=2,Mh=3,wh=4,Sh=5,Eh=6,Ah=7;var wl=300,Ti=301,Ri=302,Pa=303,Ia=304,ar=306,Bn=1e3,si=1001,Kr=1002,Gt=1003,Th=1004;var or=1005;var Jt=1006,Da=1007;var ci=1008,La=1008,an=1009,Sl=1010,El=1011,us=1012,Fa=1013,hi=1014,yn=1015,ui=1016,Ua=1017,Na=1018,fs=1020,Al=35902,Tl=35899,Rl=1021,Cl=1022,on=1023,Qi=1026,ds=1027,ps=1028,za=1029,Pl=1030,Oa=1031;var ka=1033,lr=33776,cr=33777,hr=33778,ur=33779,Ba=35840,Va=35841,Ga=35842,Ha=35843,Wa=36196,qa=37492,Xa=37496,ja=37808,Ya=37809,Ka=37810,Ja=37811,Za=37812,$a=37813,Qa=37814,eo=37815,to=37816,no=37817,io=37818,so=37819,ro=37820,ao=37821,oo=36492,lo=36494,co=36495,ho=36283,uo=36284,fo=36285,po=36286;var Us=2300,Jr=2301,qr=2302,ll=2400,cl=2401,hl=2402;var Rh=3200,Ch=3201;var Ph=0,Ih=1,jn="",Kt="srgb",mn="srgb-linear",Ns="linear",tt="srgb";var yi=7680;var ul=519,Dh=512,Lh=513,Fh=514,Il=515,Uh=516,Nh=517,zh=518,Oh=519,Zr=35044;var _n="300 es",dn=2e3,zs=2001;var Vn=class{addEventListener(e,t){this._listeners===void 0&&(this._listeners={});let n=this._listeners;n[e]===void 0&&(n[e]=[]),n[e].indexOf(t)===-1&&n[e].push(t)}hasEventListener(e,t){let n=this._listeners;return n===void 0?!1:n[e]!==void 0&&n[e].indexOf(t)!==-1}removeEventListener(e,t){let n=this._listeners;if(n===void 0)return;let s=n[e];if(s!==void 0){let r=s.indexOf(t);r!==-1&&s.splice(r,1)}}dispatchEvent(e){let t=this._listeners;if(t===void 0)return;let n=t[e.type];if(n!==void 0){e.target=this;let s=n.slice(0);for(let r=0,a=s.length;r<a;r++)s[r].call(this,e);e.target=null}}},Lt=["00","01","02","03","04","05","06","07","08","09","0a","0b","0c","0d","0e","0f","10","11","12","13","14","15","16","17","18","19","1a","1b","1c","1d","1e","1f","20","21","22","23","24","25","26","27","28","29","2a","2b","2c","2d","2e","2f","30","31","32","33","34","35","36","37","38","39","3a","3b","3c","3d","3e","3f","40","41","42","43","44","45","46","47","48","49","4a","4b","4c","4d","4e","4f","50","51","52","53","54","55","56","57","58","59","5a","5b","5c","5d","5e","5f","60","61","62","63","64","65","66","67","68","69","6a","6b","6c","6d","6e","6f","70","71","72","73","74","75","76","77","78","79","7a","7b","7c","7d","7e","7f","80","81","82","83","84","85","86","87","88","89","8a","8b","8c","8d","8e","8f","90","91","92","93","94","95","96","97","98","99","9a","9b","9c","9d","9e","9f","a0","a1","a2","a3","a4","a5","a6","a7","a8","a9","aa","ab","ac","ad","ae","af","b0","b1","b2","b3","b4","b5","b6","b7","b8","b9","ba","bb","bc","bd","be","bf","c0","c1","c2","c3","c4","c5","c6","c7","c8","c9","ca","cb","cc","cd","ce","cf","d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","da","db","dc","dd","de","df","e0","e1","e2","e3","e4","e5","e6","e7","e8","e9","ea","eb","ec","ed","ee","ef","f0","f1","f2","f3","f4","f5","f6","f7","f8","f9","fa","fb","fc","fd","fe","ff"];var No=Math.PI/180,$r=180/Math.PI;function On(){let i=Math.random()*4294967295|0,e=Math.random()*4294967295|0,t=Math.random()*4294967295|0,n=Math.random()*4294967295|0;return(Lt[i&255]+Lt[i>>8&255]+Lt[i>>16&255]+Lt[i>>24&255]+"-"+Lt[e&255]+Lt[e>>8&255]+"-"+Lt[e>>16&15|64]+Lt[e>>24&255]+"-"+Lt[t&63|128]+Lt[t>>8&255]+"-"+Lt[t>>16&255]+Lt[t>>24&255]+Lt[n&255]+Lt[n>>8&255]+Lt[n>>16&255]+Lt[n>>24&255]).toLowerCase()}function We(i,e,t){return Math.max(e,Math.min(t,i))}function Tf(i,e){return(i%e+e)%e}function zo(i,e,t){return(1-t)*i+t*e}function En(i,e){switch(e.constructor){case Float32Array:return i;case Uint32Array:return i/4294967295;case Uint16Array:return i/65535;case Uint8Array:return i/255;case Int32Array:return Math.max(i/2147483647,-1);case Int16Array:return Math.max(i/32767,-1);case Int8Array:return Math.max(i/127,-1);default:throw new Error("Invalid component type.")}}function it(i,e){switch(e.constructor){case Float32Array:return i;case Uint32Array:return Math.round(i*4294967295);case Uint16Array:return Math.round(i*65535);case Uint8Array:return Math.round(i*255);case Int32Array:return Math.round(i*2147483647);case Int16Array:return Math.round(i*32767);case Int8Array:return Math.round(i*127);default:throw new Error("Invalid component type.")}}var xe=class i{constructor(e=0,t=0){i.prototype.isVector2=!0,this.x=e,this.y=t}get width(){return this.x}set width(e){this.x=e}get height(){return this.y}set height(e){this.y=e}set(e,t){return this.x=e,this.y=t,this}setScalar(e){return this.x=e,this.y=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;default:throw new Error("index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;default:throw new Error("index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y)}copy(e){return this.x=e.x,this.y=e.y,this}add(e){return this.x+=e.x,this.y+=e.y,this}addScalar(e){return this.x+=e,this.y+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this}subScalar(e){return this.x-=e,this.y-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this}multiply(e){return this.x*=e.x,this.y*=e.y,this}multiplyScalar(e){return this.x*=e,this.y*=e,this}divide(e){return this.x/=e.x,this.y/=e.y,this}divideScalar(e){return this.multiplyScalar(1/e)}applyMatrix3(e){let t=this.x,n=this.y,s=e.elements;return this.x=s[0]*t+s[3]*n+s[6],this.y=s[1]*t+s[4]*n+s[7],this}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this}clamp(e,t){return this.x=We(this.x,e.x,t.x),this.y=We(this.y,e.y,t.y),this}clampScalar(e,t){return this.x=We(this.x,e,t),this.y=We(this.y,e,t),this}clampLength(e,t){let n=this.length();return this.divideScalar(n||1).multiplyScalar(We(n,e,t))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this}negate(){return this.x=-this.x,this.y=-this.y,this}dot(e){return this.x*e.x+this.y*e.y}cross(e){return this.x*e.y-this.y*e.x}lengthSq(){return this.x*this.x+this.y*this.y}length(){return Math.sqrt(this.x*this.x+this.y*this.y)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)}normalize(){return this.divideScalar(this.length()||1)}angle(){return Math.atan2(-this.y,-this.x)+Math.PI}angleTo(e){let t=Math.sqrt(this.lengthSq()*e.lengthSq());if(t===0)return Math.PI/2;let n=this.dot(e)/t;return Math.acos(We(n,-1,1))}distanceTo(e){return Math.sqrt(this.distanceToSquared(e))}distanceToSquared(e){let t=this.x-e.x,n=this.y-e.y;return t*t+n*n}manhattanDistanceTo(e){return Math.abs(this.x-e.x)+Math.abs(this.y-e.y)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this}lerpVectors(e,t,n){return this.x=e.x+(t.x-e.x)*n,this.y=e.y+(t.y-e.y)*n,this}equals(e){return e.x===this.x&&e.y===this.y}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this}rotateAround(e,t){let n=Math.cos(t),s=Math.sin(t),r=this.x-e.x,a=this.y-e.y;return this.x=r*n-a*s+e.x,this.y=r*s+a*n+e.y,this}random(){return this.x=Math.random(),this.y=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y}},Gn=class{constructor(e=0,t=0,n=0,s=1){this.isQuaternion=!0,this._x=e,this._y=t,this._z=n,this._w=s}static slerpFlat(e,t,n,s,r,a,o){let l=n[s+0],c=n[s+1],u=n[s+2],h=n[s+3],f=r[a+0],d=r[a+1],g=r[a+2],b=r[a+3];if(o===0){e[t+0]=l,e[t+1]=c,e[t+2]=u,e[t+3]=h;return}if(o===1){e[t+0]=f,e[t+1]=d,e[t+2]=g,e[t+3]=b;return}if(h!==b||l!==f||c!==d||u!==g){let m=1-o,p=l*f+c*d+u*g+h*b,_=p>=0?1:-1,x=1-p*p;if(x>Number.EPSILON){let S=Math.sqrt(x),A=Math.atan2(S,p*_);m=Math.sin(m*A)/S,o=Math.sin(o*A)/S}let v=o*_;if(l=l*m+f*v,c=c*m+d*v,u=u*m+g*v,h=h*m+b*v,m===1-o){let S=1/Math.sqrt(l*l+c*c+u*u+h*h);l*=S,c*=S,u*=S,h*=S}}e[t]=l,e[t+1]=c,e[t+2]=u,e[t+3]=h}static multiplyQuaternionsFlat(e,t,n,s,r,a){let o=n[s],l=n[s+1],c=n[s+2],u=n[s+3],h=r[a],f=r[a+1],d=r[a+2],g=r[a+3];return e[t]=o*g+u*h+l*d-c*f,e[t+1]=l*g+u*f+c*h-o*d,e[t+2]=c*g+u*d+o*f-l*h,e[t+3]=u*g-o*h-l*f-c*d,e}get x(){return this._x}set x(e){this._x=e,this._onChangeCallback()}get y(){return this._y}set y(e){this._y=e,this._onChangeCallback()}get z(){return this._z}set z(e){this._z=e,this._onChangeCallback()}get w(){return this._w}set w(e){this._w=e,this._onChangeCallback()}set(e,t,n,s){return this._x=e,this._y=t,this._z=n,this._w=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._w)}copy(e){return this._x=e.x,this._y=e.y,this._z=e.z,this._w=e.w,this._onChangeCallback(),this}setFromEuler(e,t=!0){let n=e._x,s=e._y,r=e._z,a=e._order,o=Math.cos,l=Math.sin,c=o(n/2),u=o(s/2),h=o(r/2),f=l(n/2),d=l(s/2),g=l(r/2);switch(a){case"XYZ":this._x=f*u*h+c*d*g,this._y=c*d*h-f*u*g,this._z=c*u*g+f*d*h,this._w=c*u*h-f*d*g;break;case"YXZ":this._x=f*u*h+c*d*g,this._y=c*d*h-f*u*g,this._z=c*u*g-f*d*h,this._w=c*u*h+f*d*g;break;case"ZXY":this._x=f*u*h-c*d*g,this._y=c*d*h+f*u*g,this._z=c*u*g+f*d*h,this._w=c*u*h-f*d*g;break;case"ZYX":this._x=f*u*h-c*d*g,this._y=c*d*h+f*u*g,this._z=c*u*g-f*d*h,this._w=c*u*h+f*d*g;break;case"YZX":this._x=f*u*h+c*d*g,this._y=c*d*h+f*u*g,this._z=c*u*g-f*d*h,this._w=c*u*h-f*d*g;break;case"XZY":this._x=f*u*h-c*d*g,this._y=c*d*h-f*u*g,this._z=c*u*g+f*d*h,this._w=c*u*h+f*d*g;break;default:console.warn("THREE.Quaternion: .setFromEuler() encountered an unknown order: "+a)}return t===!0&&this._onChangeCallback(),this}setFromAxisAngle(e,t){let n=t/2,s=Math.sin(n);return this._x=e.x*s,this._y=e.y*s,this._z=e.z*s,this._w=Math.cos(n),this._onChangeCallback(),this}setFromRotationMatrix(e){let t=e.elements,n=t[0],s=t[4],r=t[8],a=t[1],o=t[5],l=t[9],c=t[2],u=t[6],h=t[10],f=n+o+h;if(f>0){let d=.5/Math.sqrt(f+1);this._w=.25/d,this._x=(u-l)*d,this._y=(r-c)*d,this._z=(a-s)*d}else if(n>o&&n>h){let d=2*Math.sqrt(1+n-o-h);this._w=(u-l)/d,this._x=.25*d,this._y=(s+a)/d,this._z=(r+c)/d}else if(o>h){let d=2*Math.sqrt(1+o-n-h);this._w=(r-c)/d,this._x=(s+a)/d,this._y=.25*d,this._z=(l+u)/d}else{let d=2*Math.sqrt(1+h-n-o);this._w=(a-s)/d,this._x=(r+c)/d,this._y=(l+u)/d,this._z=.25*d}return this._onChangeCallback(),this}setFromUnitVectors(e,t){let n=e.dot(t)+1;return n<1e-8?(n=0,Math.abs(e.x)>Math.abs(e.z)?(this._x=-e.y,this._y=e.x,this._z=0,this._w=n):(this._x=0,this._y=-e.z,this._z=e.y,this._w=n)):(this._x=e.y*t.z-e.z*t.y,this._y=e.z*t.x-e.x*t.z,this._z=e.x*t.y-e.y*t.x,this._w=n),this.normalize()}angleTo(e){return 2*Math.acos(Math.abs(We(this.dot(e),-1,1)))}rotateTowards(e,t){let n=this.angleTo(e);if(n===0)return this;let s=Math.min(1,t/n);return this.slerp(e,s),this}identity(){return this.set(0,0,0,1)}invert(){return this.conjugate()}conjugate(){return this._x*=-1,this._y*=-1,this._z*=-1,this._onChangeCallback(),this}dot(e){return this._x*e._x+this._y*e._y+this._z*e._z+this._w*e._w}lengthSq(){return this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w}length(){return Math.sqrt(this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w)}normalize(){let e=this.length();return e===0?(this._x=0,this._y=0,this._z=0,this._w=1):(e=1/e,this._x=this._x*e,this._y=this._y*e,this._z=this._z*e,this._w=this._w*e),this._onChangeCallback(),this}multiply(e){return this.multiplyQuaternions(this,e)}premultiply(e){return this.multiplyQuaternions(e,this)}multiplyQuaternions(e,t){let n=e._x,s=e._y,r=e._z,a=e._w,o=t._x,l=t._y,c=t._z,u=t._w;return this._x=n*u+a*o+s*c-r*l,this._y=s*u+a*l+r*o-n*c,this._z=r*u+a*c+n*l-s*o,this._w=a*u-n*o-s*l-r*c,this._onChangeCallback(),this}slerp(e,t){if(t===0)return this;if(t===1)return this.copy(e);let n=this._x,s=this._y,r=this._z,a=this._w,o=a*e._w+n*e._x+s*e._y+r*e._z;if(o<0?(this._w=-e._w,this._x=-e._x,this._y=-e._y,this._z=-e._z,o=-o):this.copy(e),o>=1)return this._w=a,this._x=n,this._y=s,this._z=r,this;let l=1-o*o;if(l<=Number.EPSILON){let d=1-t;return this._w=d*a+t*this._w,this._x=d*n+t*this._x,this._y=d*s+t*this._y,this._z=d*r+t*this._z,this.normalize(),this}let c=Math.sqrt(l),u=Math.atan2(c,o),h=Math.sin((1-t)*u)/c,f=Math.sin(t*u)/c;return this._w=a*h+this._w*f,this._x=n*h+this._x*f,this._y=s*h+this._y*f,this._z=r*h+this._z*f,this._onChangeCallback(),this}slerpQuaternions(e,t,n){return this.copy(e).slerp(t,n)}random(){let e=2*Math.PI*Math.random(),t=2*Math.PI*Math.random(),n=Math.random(),s=Math.sqrt(1-n),r=Math.sqrt(n);return this.set(s*Math.sin(e),s*Math.cos(e),r*Math.sin(t),r*Math.cos(t))}equals(e){return e._x===this._x&&e._y===this._y&&e._z===this._z&&e._w===this._w}fromArray(e,t=0){return this._x=e[t],this._y=e[t+1],this._z=e[t+2],this._w=e[t+3],this._onChangeCallback(),this}toArray(e=[],t=0){return e[t]=this._x,e[t+1]=this._y,e[t+2]=this._z,e[t+3]=this._w,e}fromBufferAttribute(e,t){return this._x=e.getX(t),this._y=e.getY(t),this._z=e.getZ(t),this._w=e.getW(t),this._onChangeCallback(),this}toJSON(){return this.toArray()}_onChange(e){return this._onChangeCallback=e,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._w}},L=class i{constructor(e=0,t=0,n=0){i.prototype.isVector3=!0,this.x=e,this.y=t,this.z=n}set(e,t,n){return n===void 0&&(n=this.z),this.x=e,this.y=t,this.z=n,this}setScalar(e){return this.x=e,this.y=e,this.z=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setZ(e){return this.z=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;case 2:this.z=t;break;default:throw new Error("index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;case 2:return this.z;default:throw new Error("index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y,this.z)}copy(e){return this.x=e.x,this.y=e.y,this.z=e.z,this}add(e){return this.x+=e.x,this.y+=e.y,this.z+=e.z,this}addScalar(e){return this.x+=e,this.y+=e,this.z+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this.z=e.z+t.z,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this.z+=e.z*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this.z-=e.z,this}subScalar(e){return this.x-=e,this.y-=e,this.z-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this.z=e.z-t.z,this}multiply(e){return this.x*=e.x,this.y*=e.y,this.z*=e.z,this}multiplyScalar(e){return this.x*=e,this.y*=e,this.z*=e,this}multiplyVectors(e,t){return this.x=e.x*t.x,this.y=e.y*t.y,this.z=e.z*t.z,this}applyEuler(e){return this.applyQuaternion(Ec.setFromEuler(e))}applyAxisAngle(e,t){return this.applyQuaternion(Ec.setFromAxisAngle(e,t))}applyMatrix3(e){let t=this.x,n=this.y,s=this.z,r=e.elements;return this.x=r[0]*t+r[3]*n+r[6]*s,this.y=r[1]*t+r[4]*n+r[7]*s,this.z=r[2]*t+r[5]*n+r[8]*s,this}applyNormalMatrix(e){return this.applyMatrix3(e).normalize()}applyMatrix4(e){let t=this.x,n=this.y,s=this.z,r=e.elements,a=1/(r[3]*t+r[7]*n+r[11]*s+r[15]);return this.x=(r[0]*t+r[4]*n+r[8]*s+r[12])*a,this.y=(r[1]*t+r[5]*n+r[9]*s+r[13])*a,this.z=(r[2]*t+r[6]*n+r[10]*s+r[14])*a,this}applyQuaternion(e){let t=this.x,n=this.y,s=this.z,r=e.x,a=e.y,o=e.z,l=e.w,c=2*(a*s-o*n),u=2*(o*t-r*s),h=2*(r*n-a*t);return this.x=t+l*c+a*h-o*u,this.y=n+l*u+o*c-r*h,this.z=s+l*h+r*u-a*c,this}project(e){return this.applyMatrix4(e.matrixWorldInverse).applyMatrix4(e.projectionMatrix)}unproject(e){return this.applyMatrix4(e.projectionMatrixInverse).applyMatrix4(e.matrixWorld)}transformDirection(e){let t=this.x,n=this.y,s=this.z,r=e.elements;return this.x=r[0]*t+r[4]*n+r[8]*s,this.y=r[1]*t+r[5]*n+r[9]*s,this.z=r[2]*t+r[6]*n+r[10]*s,this.normalize()}divide(e){return this.x/=e.x,this.y/=e.y,this.z/=e.z,this}divideScalar(e){return this.multiplyScalar(1/e)}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this.z=Math.min(this.z,e.z),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this.z=Math.max(this.z,e.z),this}clamp(e,t){return this.x=We(this.x,e.x,t.x),this.y=We(this.y,e.y,t.y),this.z=We(this.z,e.z,t.z),this}clampScalar(e,t){return this.x=We(this.x,e,t),this.y=We(this.y,e,t),this.z=We(this.z,e,t),this}clampLength(e,t){let n=this.length();return this.divideScalar(n||1).multiplyScalar(We(n,e,t))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this}dot(e){return this.x*e.x+this.y*e.y+this.z*e.z}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)}normalize(){return this.divideScalar(this.length()||1)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this.z+=(e.z-this.z)*t,this}lerpVectors(e,t,n){return this.x=e.x+(t.x-e.x)*n,this.y=e.y+(t.y-e.y)*n,this.z=e.z+(t.z-e.z)*n,this}cross(e){return this.crossVectors(this,e)}crossVectors(e,t){let n=e.x,s=e.y,r=e.z,a=t.x,o=t.y,l=t.z;return this.x=s*l-r*o,this.y=r*a-n*l,this.z=n*o-s*a,this}projectOnVector(e){let t=e.lengthSq();if(t===0)return this.set(0,0,0);let n=e.dot(this)/t;return this.copy(e).multiplyScalar(n)}projectOnPlane(e){return Oo.copy(this).projectOnVector(e),this.sub(Oo)}reflect(e){return this.sub(Oo.copy(e).multiplyScalar(2*this.dot(e)))}angleTo(e){let t=Math.sqrt(this.lengthSq()*e.lengthSq());if(t===0)return Math.PI/2;let n=this.dot(e)/t;return Math.acos(We(n,-1,1))}distanceTo(e){return Math.sqrt(this.distanceToSquared(e))}distanceToSquared(e){let t=this.x-e.x,n=this.y-e.y,s=this.z-e.z;return t*t+n*n+s*s}manhattanDistanceTo(e){return Math.abs(this.x-e.x)+Math.abs(this.y-e.y)+Math.abs(this.z-e.z)}setFromSpherical(e){return this.setFromSphericalCoords(e.radius,e.phi,e.theta)}setFromSphericalCoords(e,t,n){let s=Math.sin(t)*e;return this.x=s*Math.sin(n),this.y=Math.cos(t)*e,this.z=s*Math.cos(n),this}setFromCylindrical(e){return this.setFromCylindricalCoords(e.radius,e.theta,e.y)}setFromCylindricalCoords(e,t,n){return this.x=e*Math.sin(t),this.y=n,this.z=e*Math.cos(t),this}setFromMatrixPosition(e){let t=e.elements;return this.x=t[12],this.y=t[13],this.z=t[14],this}setFromMatrixScale(e){let t=this.setFromMatrixColumn(e,0).length(),n=this.setFromMatrixColumn(e,1).length(),s=this.setFromMatrixColumn(e,2).length();return this.x=t,this.y=n,this.z=s,this}setFromMatrixColumn(e,t){return this.fromArray(e.elements,t*4)}setFromMatrix3Column(e,t){return this.fromArray(e.elements,t*3)}setFromEuler(e){return this.x=e._x,this.y=e._y,this.z=e._z,this}setFromColor(e){return this.x=e.r,this.y=e.g,this.z=e.b,this}equals(e){return e.x===this.x&&e.y===this.y&&e.z===this.z}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this.z=e[t+2],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e[t+2]=this.z,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this.z=e.getZ(t),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this}randomDirection(){let e=Math.random()*Math.PI*2,t=Math.random()*2-1,n=Math.sqrt(1-t*t);return this.x=n*Math.cos(e),this.y=t,this.z=n*Math.sin(e),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z}},Oo=new L,Ec=new Gn,Ne=class i{constructor(e,t,n,s,r,a,o,l,c){i.prototype.isMatrix3=!0,this.elements=[1,0,0,0,1,0,0,0,1],e!==void 0&&this.set(e,t,n,s,r,a,o,l,c)}set(e,t,n,s,r,a,o,l,c){let u=this.elements;return u[0]=e,u[1]=s,u[2]=o,u[3]=t,u[4]=r,u[5]=l,u[6]=n,u[7]=a,u[8]=c,this}identity(){return this.set(1,0,0,0,1,0,0,0,1),this}copy(e){let t=this.elements,n=e.elements;return t[0]=n[0],t[1]=n[1],t[2]=n[2],t[3]=n[3],t[4]=n[4],t[5]=n[5],t[6]=n[6],t[7]=n[7],t[8]=n[8],this}extractBasis(e,t,n){return e.setFromMatrix3Column(this,0),t.setFromMatrix3Column(this,1),n.setFromMatrix3Column(this,2),this}setFromMatrix4(e){let t=e.elements;return this.set(t[0],t[4],t[8],t[1],t[5],t[9],t[2],t[6],t[10]),this}multiply(e){return this.multiplyMatrices(this,e)}premultiply(e){return this.multiplyMatrices(e,this)}multiplyMatrices(e,t){let n=e.elements,s=t.elements,r=this.elements,a=n[0],o=n[3],l=n[6],c=n[1],u=n[4],h=n[7],f=n[2],d=n[5],g=n[8],b=s[0],m=s[3],p=s[6],_=s[1],x=s[4],v=s[7],S=s[2],A=s[5],R=s[8];return r[0]=a*b+o*_+l*S,r[3]=a*m+o*x+l*A,r[6]=a*p+o*v+l*R,r[1]=c*b+u*_+h*S,r[4]=c*m+u*x+h*A,r[7]=c*p+u*v+h*R,r[2]=f*b+d*_+g*S,r[5]=f*m+d*x+g*A,r[8]=f*p+d*v+g*R,this}multiplyScalar(e){let t=this.elements;return t[0]*=e,t[3]*=e,t[6]*=e,t[1]*=e,t[4]*=e,t[7]*=e,t[2]*=e,t[5]*=e,t[8]*=e,this}determinant(){let e=this.elements,t=e[0],n=e[1],s=e[2],r=e[3],a=e[4],o=e[5],l=e[6],c=e[7],u=e[8];return t*a*u-t*o*c-n*r*u+n*o*l+s*r*c-s*a*l}invert(){let e=this.elements,t=e[0],n=e[1],s=e[2],r=e[3],a=e[4],o=e[5],l=e[6],c=e[7],u=e[8],h=u*a-o*c,f=o*l-u*r,d=c*r-a*l,g=t*h+n*f+s*d;if(g===0)return this.set(0,0,0,0,0,0,0,0,0);let b=1/g;return e[0]=h*b,e[1]=(s*c-u*n)*b,e[2]=(o*n-s*a)*b,e[3]=f*b,e[4]=(u*t-s*l)*b,e[5]=(s*r-o*t)*b,e[6]=d*b,e[7]=(n*l-c*t)*b,e[8]=(a*t-n*r)*b,this}transpose(){let e,t=this.elements;return e=t[1],t[1]=t[3],t[3]=e,e=t[2],t[2]=t[6],t[6]=e,e=t[5],t[5]=t[7],t[7]=e,this}getNormalMatrix(e){return this.setFromMatrix4(e).invert().transpose()}transposeIntoArray(e){let t=this.elements;return e[0]=t[0],e[1]=t[3],e[2]=t[6],e[3]=t[1],e[4]=t[4],e[5]=t[7],e[6]=t[2],e[7]=t[5],e[8]=t[8],this}setUvTransform(e,t,n,s,r,a,o){let l=Math.cos(r),c=Math.sin(r);return this.set(n*l,n*c,-n*(l*a+c*o)+a+e,-s*c,s*l,-s*(-c*a+l*o)+o+t,0,0,1),this}scale(e,t){return this.premultiply(ko.makeScale(e,t)),this}rotate(e){return this.premultiply(ko.makeRotation(-e)),this}translate(e,t){return this.premultiply(ko.makeTranslation(e,t)),this}makeTranslation(e,t){return e.isVector2?this.set(1,0,e.x,0,1,e.y,0,0,1):this.set(1,0,e,0,1,t,0,0,1),this}makeRotation(e){let t=Math.cos(e),n=Math.sin(e);return this.set(t,-n,0,n,t,0,0,0,1),this}makeScale(e,t){return this.set(e,0,0,0,t,0,0,0,1),this}equals(e){let t=this.elements,n=e.elements;for(let s=0;s<9;s++)if(t[s]!==n[s])return!1;return!0}fromArray(e,t=0){for(let n=0;n<9;n++)this.elements[n]=e[n+t];return this}toArray(e=[],t=0){let n=this.elements;return e[t]=n[0],e[t+1]=n[1],e[t+2]=n[2],e[t+3]=n[3],e[t+4]=n[4],e[t+5]=n[5],e[t+6]=n[6],e[t+7]=n[7],e[t+8]=n[8],e}clone(){return new this.constructor().fromArray(this.elements)}},ko=new Ne;function Dl(i){for(let e=i.length-1;e>=0;--e)if(i[e]>=65535)return!0;return!1}function es(i){return document.createElementNS("http://www.w3.org/1999/xhtml",i)}function kh(){let i=es("canvas");return i.style.display="block",i}var Ac={};function ts(i){i in Ac||(Ac[i]=!0,console.warn(i))}function Bh(i,e,t){return new Promise(function(n,s){function r(){switch(i.clientWaitSync(e,i.SYNC_FLUSH_COMMANDS_BIT,0)){case i.WAIT_FAILED:s();break;case i.TIMEOUT_EXPIRED:setTimeout(r,t);break;default:n()}}setTimeout(r,t)})}var Tc=new Ne().set(.4123908,.3575843,.1804808,.212639,.7151687,.0721923,.0193308,.1191948,.9505322),Rc=new Ne().set(3.2409699,-1.5373832,-.4986108,-.9692436,1.8759675,.0415551,.0556301,-.203977,1.0569715);function Rf(){let i={enabled:!0,workingColorSpace:mn,spaces:{},convert:function(s,r,a){return this.enabled===!1||r===a||!r||!a||(this.spaces[r].transfer===tt&&(s.r=kn(s.r),s.g=kn(s.g),s.b=kn(s.b)),this.spaces[r].primaries!==this.spaces[a].primaries&&(s.applyMatrix3(this.spaces[r].toXYZ),s.applyMatrix3(this.spaces[a].fromXYZ)),this.spaces[a].transfer===tt&&(s.r=Zi(s.r),s.g=Zi(s.g),s.b=Zi(s.b))),s},workingToColorSpace:function(s,r){return this.convert(s,this.workingColorSpace,r)},colorSpaceToWorking:function(s,r){return this.convert(s,r,this.workingColorSpace)},getPrimaries:function(s){return this.spaces[s].primaries},getTransfer:function(s){return s===jn?Ns:this.spaces[s].transfer},getToneMappingMode:function(s){return this.spaces[s].outputColorSpaceConfig.toneMappingMode||"standard"},getLuminanceCoefficients:function(s,r=this.workingColorSpace){return s.fromArray(this.spaces[r].luminanceCoefficients)},define:function(s){Object.assign(this.spaces,s)},_getMatrix:function(s,r,a){return s.copy(this.spaces[r].toXYZ).multiply(this.spaces[a].fromXYZ)},_getDrawingBufferColorSpace:function(s){return this.spaces[s].outputColorSpaceConfig.drawingBufferColorSpace},_getUnpackColorSpace:function(s=this.workingColorSpace){return this.spaces[s].workingColorSpaceConfig.unpackColorSpace},fromWorkingColorSpace:function(s,r){return ts("THREE.ColorManagement: .fromWorkingColorSpace() has been renamed to .workingToColorSpace()."),i.workingToColorSpace(s,r)},toWorkingColorSpace:function(s,r){return ts("THREE.ColorManagement: .toWorkingColorSpace() has been renamed to .colorSpaceToWorking()."),i.colorSpaceToWorking(s,r)}},e=[.64,.33,.3,.6,.15,.06],t=[.2126,.7152,.0722],n=[.3127,.329];return i.define({[mn]:{primaries:e,whitePoint:n,transfer:Ns,toXYZ:Tc,fromXYZ:Rc,luminanceCoefficients:t,workingColorSpaceConfig:{unpackColorSpace:Kt},outputColorSpaceConfig:{drawingBufferColorSpace:Kt}},[Kt]:{primaries:e,whitePoint:n,transfer:tt,toXYZ:Tc,fromXYZ:Rc,luminanceCoefficients:t,outputColorSpaceConfig:{drawingBufferColorSpace:Kt}}}),i}var Ke=Rf();function kn(i){return i<.04045?i*.0773993808:Math.pow(i*.9478672986+.0521327014,2.4)}function Zi(i){return i<.0031308?i*12.92:1.055*Math.pow(i,.41666)-.055}var zi,Qr=class{static getDataURL(e,t="image/png"){if(/^data:/i.test(e.src)||typeof HTMLCanvasElement>"u")return e.src;let n;if(e instanceof HTMLCanvasElement)n=e;else{zi===void 0&&(zi=es("canvas")),zi.width=e.width,zi.height=e.height;let s=zi.getContext("2d");e instanceof ImageData?s.putImageData(e,0,0):s.drawImage(e,0,0,e.width,e.height),n=zi}return n.toDataURL(t)}static sRGBToLinear(e){if(typeof HTMLImageElement<"u"&&e instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&e instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&e instanceof ImageBitmap){let t=es("canvas");t.width=e.width,t.height=e.height;let n=t.getContext("2d");n.drawImage(e,0,0,e.width,e.height);let s=n.getImageData(0,0,e.width,e.height),r=s.data;for(let a=0;a<r.length;a++)r[a]=kn(r[a]/255)*255;return n.putImageData(s,0,0),t}else if(e.data){let t=e.data.slice(0);for(let n=0;n<t.length;n++)t instanceof Uint8Array||t instanceof Uint8ClampedArray?t[n]=Math.floor(kn(t[n]/255)*255):t[n]=kn(t[n]);return{data:t,width:e.width,height:e.height}}else return console.warn("THREE.ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."),e}},Cf=0,ns=class{constructor(e=null){this.isSource=!0,Object.defineProperty(this,"id",{value:Cf++}),this.uuid=On(),this.data=e,this.dataReady=!0,this.version=0}getSize(e){let t=this.data;return typeof HTMLVideoElement<"u"&&t instanceof HTMLVideoElement?e.set(t.videoWidth,t.videoHeight,0):t instanceof VideoFrame?e.set(t.displayHeight,t.displayWidth,0):t!==null?e.set(t.width,t.height,t.depth||0):e.set(0,0,0),e}set needsUpdate(e){e===!0&&this.version++}toJSON(e){let t=e===void 0||typeof e=="string";if(!t&&e.images[this.uuid]!==void 0)return e.images[this.uuid];let n={uuid:this.uuid,url:""},s=this.data;if(s!==null){let r;if(Array.isArray(s)){r=[];for(let a=0,o=s.length;a<o;a++)s[a].isDataTexture?r.push(Bo(s[a].image)):r.push(Bo(s[a]))}else r=Bo(s);n.url=r}return t||(e.images[this.uuid]=n),n}};function Bo(i){return typeof HTMLImageElement<"u"&&i instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&i instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&i instanceof ImageBitmap?Qr.getDataURL(i):i.data?{data:Array.from(i.data),width:i.width,height:i.height,type:i.data.constructor.name}:(console.warn("THREE.Texture: Unable to serialize Texture."),{})}var Pf=0,Vo=new L,Bt=class i extends Vn{constructor(e=i.DEFAULT_IMAGE,t=i.DEFAULT_MAPPING,n=si,s=si,r=Jt,a=ci,o=on,l=an,c=i.DEFAULT_ANISOTROPY,u=jn){super(),this.isTexture=!0,Object.defineProperty(this,"id",{value:Pf++}),this.uuid=On(),this.name="",this.source=new ns(e),this.mipmaps=[],this.mapping=t,this.channel=0,this.wrapS=n,this.wrapT=s,this.magFilter=r,this.minFilter=a,this.anisotropy=c,this.format=o,this.internalFormat=null,this.type=l,this.offset=new xe(0,0),this.repeat=new xe(1,1),this.center=new xe(0,0),this.rotation=0,this.matrixAutoUpdate=!0,this.matrix=new Ne,this.generateMipmaps=!0,this.premultiplyAlpha=!1,this.flipY=!0,this.unpackAlignment=4,this.colorSpace=u,this.userData={},this.updateRanges=[],this.version=0,this.onUpdate=null,this.renderTarget=null,this.isRenderTargetTexture=!1,this.isArrayTexture=!!(e&&e.depth&&e.depth>1),this.pmremVersion=0}get width(){return this.source.getSize(Vo).x}get height(){return this.source.getSize(Vo).y}get depth(){return this.source.getSize(Vo).z}get image(){return this.source.data}set image(e=null){this.source.data=e}updateMatrix(){this.matrix.setUvTransform(this.offset.x,this.offset.y,this.repeat.x,this.repeat.y,this.rotation,this.center.x,this.center.y)}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}clone(){return new this.constructor().copy(this)}copy(e){return this.name=e.name,this.source=e.source,this.mipmaps=e.mipmaps.slice(0),this.mapping=e.mapping,this.channel=e.channel,this.wrapS=e.wrapS,this.wrapT=e.wrapT,this.magFilter=e.magFilter,this.minFilter=e.minFilter,this.anisotropy=e.anisotropy,this.format=e.format,this.internalFormat=e.internalFormat,this.type=e.type,this.offset.copy(e.offset),this.repeat.copy(e.repeat),this.center.copy(e.center),this.rotation=e.rotation,this.matrixAutoUpdate=e.matrixAutoUpdate,this.matrix.copy(e.matrix),this.generateMipmaps=e.generateMipmaps,this.premultiplyAlpha=e.premultiplyAlpha,this.flipY=e.flipY,this.unpackAlignment=e.unpackAlignment,this.colorSpace=e.colorSpace,this.renderTarget=e.renderTarget,this.isRenderTargetTexture=e.isRenderTargetTexture,this.isArrayTexture=e.isArrayTexture,this.userData=JSON.parse(JSON.stringify(e.userData)),this.needsUpdate=!0,this}setValues(e){for(let t in e){let n=e[t];if(n===void 0){console.warn(`THREE.Texture.setValues(): parameter '${t}' has value of undefined.`);continue}let s=this[t];if(s===void 0){console.warn(`THREE.Texture.setValues(): property '${t}' does not exist.`);continue}s&&n&&s.isVector2&&n.isVector2||s&&n&&s.isVector3&&n.isVector3||s&&n&&s.isMatrix3&&n.isMatrix3?s.copy(n):this[t]=n}}toJSON(e){let t=e===void 0||typeof e=="string";if(!t&&e.textures[this.uuid]!==void 0)return e.textures[this.uuid];let n={metadata:{version:4.7,type:"Texture",generator:"Texture.toJSON"},uuid:this.uuid,name:this.name,image:this.source.toJSON(e).uuid,mapping:this.mapping,channel:this.channel,repeat:[this.repeat.x,this.repeat.y],offset:[this.offset.x,this.offset.y],center:[this.center.x,this.center.y],rotation:this.rotation,wrap:[this.wrapS,this.wrapT],format:this.format,internalFormat:this.internalFormat,type:this.type,colorSpace:this.colorSpace,minFilter:this.minFilter,magFilter:this.magFilter,anisotropy:this.anisotropy,flipY:this.flipY,generateMipmaps:this.generateMipmaps,premultiplyAlpha:this.premultiplyAlpha,unpackAlignment:this.unpackAlignment};return Object.keys(this.userData).length>0&&(n.userData=this.userData),t||(e.textures[this.uuid]=n),n}dispose(){this.dispatchEvent({type:"dispose"})}transformUv(e){if(this.mapping!==wl)return e;if(e.applyMatrix3(this.matrix),e.x<0||e.x>1)switch(this.wrapS){case Bn:e.x=e.x-Math.floor(e.x);break;case si:e.x=e.x<0?0:1;break;case Kr:Math.abs(Math.floor(e.x)%2)===1?e.x=Math.ceil(e.x)-e.x:e.x=e.x-Math.floor(e.x);break}if(e.y<0||e.y>1)switch(this.wrapT){case Bn:e.y=e.y-Math.floor(e.y);break;case si:e.y=e.y<0?0:1;break;case Kr:Math.abs(Math.floor(e.y)%2)===1?e.y=Math.ceil(e.y)-e.y:e.y=e.y-Math.floor(e.y);break}return this.flipY&&(e.y=1-e.y),e}set needsUpdate(e){e===!0&&(this.version++,this.source.needsUpdate=!0)}set needsPMREMUpdate(e){e===!0&&this.pmremVersion++}};Bt.DEFAULT_IMAGE=null;Bt.DEFAULT_MAPPING=wl;Bt.DEFAULT_ANISOTROPY=1;var rt=class i{constructor(e=0,t=0,n=0,s=1){i.prototype.isVector4=!0,this.x=e,this.y=t,this.z=n,this.w=s}get width(){return this.z}set width(e){this.z=e}get height(){return this.w}set height(e){this.w=e}set(e,t,n,s){return this.x=e,this.y=t,this.z=n,this.w=s,this}setScalar(e){return this.x=e,this.y=e,this.z=e,this.w=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setZ(e){return this.z=e,this}setW(e){return this.w=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;case 2:this.z=t;break;case 3:this.w=t;break;default:throw new Error("index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;case 2:return this.z;case 3:return this.w;default:throw new Error("index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y,this.z,this.w)}copy(e){return this.x=e.x,this.y=e.y,this.z=e.z,this.w=e.w!==void 0?e.w:1,this}add(e){return this.x+=e.x,this.y+=e.y,this.z+=e.z,this.w+=e.w,this}addScalar(e){return this.x+=e,this.y+=e,this.z+=e,this.w+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this.z=e.z+t.z,this.w=e.w+t.w,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this.z+=e.z*t,this.w+=e.w*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this.z-=e.z,this.w-=e.w,this}subScalar(e){return this.x-=e,this.y-=e,this.z-=e,this.w-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this.z=e.z-t.z,this.w=e.w-t.w,this}multiply(e){return this.x*=e.x,this.y*=e.y,this.z*=e.z,this.w*=e.w,this}multiplyScalar(e){return this.x*=e,this.y*=e,this.z*=e,this.w*=e,this}applyMatrix4(e){let t=this.x,n=this.y,s=this.z,r=this.w,a=e.elements;return this.x=a[0]*t+a[4]*n+a[8]*s+a[12]*r,this.y=a[1]*t+a[5]*n+a[9]*s+a[13]*r,this.z=a[2]*t+a[6]*n+a[10]*s+a[14]*r,this.w=a[3]*t+a[7]*n+a[11]*s+a[15]*r,this}divide(e){return this.x/=e.x,this.y/=e.y,this.z/=e.z,this.w/=e.w,this}divideScalar(e){return this.multiplyScalar(1/e)}setAxisAngleFromQuaternion(e){this.w=2*Math.acos(e.w);let t=Math.sqrt(1-e.w*e.w);return t<1e-4?(this.x=1,this.y=0,this.z=0):(this.x=e.x/t,this.y=e.y/t,this.z=e.z/t),this}setAxisAngleFromRotationMatrix(e){let t,n,s,r,l=e.elements,c=l[0],u=l[4],h=l[8],f=l[1],d=l[5],g=l[9],b=l[2],m=l[6],p=l[10];if(Math.abs(u-f)<.01&&Math.abs(h-b)<.01&&Math.abs(g-m)<.01){if(Math.abs(u+f)<.1&&Math.abs(h+b)<.1&&Math.abs(g+m)<.1&&Math.abs(c+d+p-3)<.1)return this.set(1,0,0,0),this;t=Math.PI;let x=(c+1)/2,v=(d+1)/2,S=(p+1)/2,A=(u+f)/4,R=(h+b)/4,P=(g+m)/4;return x>v&&x>S?x<.01?(n=0,s=.707106781,r=.707106781):(n=Math.sqrt(x),s=A/n,r=R/n):v>S?v<.01?(n=.707106781,s=0,r=.707106781):(s=Math.sqrt(v),n=A/s,r=P/s):S<.01?(n=.707106781,s=.707106781,r=0):(r=Math.sqrt(S),n=R/r,s=P/r),this.set(n,s,r,t),this}let _=Math.sqrt((m-g)*(m-g)+(h-b)*(h-b)+(f-u)*(f-u));return Math.abs(_)<.001&&(_=1),this.x=(m-g)/_,this.y=(h-b)/_,this.z=(f-u)/_,this.w=Math.acos((c+d+p-1)/2),this}setFromMatrixPosition(e){let t=e.elements;return this.x=t[12],this.y=t[13],this.z=t[14],this.w=t[15],this}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this.z=Math.min(this.z,e.z),this.w=Math.min(this.w,e.w),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this.z=Math.max(this.z,e.z),this.w=Math.max(this.w,e.w),this}clamp(e,t){return this.x=We(this.x,e.x,t.x),this.y=We(this.y,e.y,t.y),this.z=We(this.z,e.z,t.z),this.w=We(this.w,e.w,t.w),this}clampScalar(e,t){return this.x=We(this.x,e,t),this.y=We(this.y,e,t),this.z=We(this.z,e,t),this.w=We(this.w,e,t),this}clampLength(e,t){let n=this.length();return this.divideScalar(n||1).multiplyScalar(We(n,e,t))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this.w=Math.floor(this.w),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this.w=Math.ceil(this.w),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this.w=Math.round(this.w),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this.w=Math.trunc(this.w),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this.w=-this.w,this}dot(e){return this.x*e.x+this.y*e.y+this.z*e.z+this.w*e.w}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)+Math.abs(this.w)}normalize(){return this.divideScalar(this.length()||1)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this.z+=(e.z-this.z)*t,this.w+=(e.w-this.w)*t,this}lerpVectors(e,t,n){return this.x=e.x+(t.x-e.x)*n,this.y=e.y+(t.y-e.y)*n,this.z=e.z+(t.z-e.z)*n,this.w=e.w+(t.w-e.w)*n,this}equals(e){return e.x===this.x&&e.y===this.y&&e.z===this.z&&e.w===this.w}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this.z=e[t+2],this.w=e[t+3],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e[t+2]=this.z,e[t+3]=this.w,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this.z=e.getZ(t),this.w=e.getW(t),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this.w=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z,yield this.w}},ea=class extends Vn{constructor(e=1,t=1,n={}){super(),n=Object.assign({generateMipmaps:!1,internalFormat:null,minFilter:Jt,depthBuffer:!0,stencilBuffer:!1,resolveDepthBuffer:!0,resolveStencilBuffer:!0,depthTexture:null,samples:0,count:1,depth:1,multiview:!1},n),this.isRenderTarget=!0,this.width=e,this.height=t,this.depth=n.depth,this.scissor=new rt(0,0,e,t),this.scissorTest=!1,this.viewport=new rt(0,0,e,t);let s={width:e,height:t,depth:n.depth},r=new Bt(s);this.textures=[];let a=n.count;for(let o=0;o<a;o++)this.textures[o]=r.clone(),this.textures[o].isRenderTargetTexture=!0,this.textures[o].renderTarget=this;this._setTextureOptions(n),this.depthBuffer=n.depthBuffer,this.stencilBuffer=n.stencilBuffer,this.resolveDepthBuffer=n.resolveDepthBuffer,this.resolveStencilBuffer=n.resolveStencilBuffer,this._depthTexture=null,this.depthTexture=n.depthTexture,this.samples=n.samples,this.multiview=n.multiview}_setTextureOptions(e={}){let t={minFilter:Jt,generateMipmaps:!1,flipY:!1,internalFormat:null};e.mapping!==void 0&&(t.mapping=e.mapping),e.wrapS!==void 0&&(t.wrapS=e.wrapS),e.wrapT!==void 0&&(t.wrapT=e.wrapT),e.wrapR!==void 0&&(t.wrapR=e.wrapR),e.magFilter!==void 0&&(t.magFilter=e.magFilter),e.minFilter!==void 0&&(t.minFilter=e.minFilter),e.format!==void 0&&(t.format=e.format),e.type!==void 0&&(t.type=e.type),e.anisotropy!==void 0&&(t.anisotropy=e.anisotropy),e.colorSpace!==void 0&&(t.colorSpace=e.colorSpace),e.flipY!==void 0&&(t.flipY=e.flipY),e.generateMipmaps!==void 0&&(t.generateMipmaps=e.generateMipmaps),e.internalFormat!==void 0&&(t.internalFormat=e.internalFormat);for(let n=0;n<this.textures.length;n++)this.textures[n].setValues(t)}get texture(){return this.textures[0]}set texture(e){this.textures[0]=e}set depthTexture(e){this._depthTexture!==null&&(this._depthTexture.renderTarget=null),e!==null&&(e.renderTarget=this),this._depthTexture=e}get depthTexture(){return this._depthTexture}setSize(e,t,n=1){if(this.width!==e||this.height!==t||this.depth!==n){this.width=e,this.height=t,this.depth=n;for(let s=0,r=this.textures.length;s<r;s++)this.textures[s].image.width=e,this.textures[s].image.height=t,this.textures[s].image.depth=n,this.textures[s].isArrayTexture=this.textures[s].image.depth>1;this.dispose()}this.viewport.set(0,0,e,t),this.scissor.set(0,0,e,t)}clone(){return new this.constructor().copy(this)}copy(e){this.width=e.width,this.height=e.height,this.depth=e.depth,this.scissor.copy(e.scissor),this.scissorTest=e.scissorTest,this.viewport.copy(e.viewport),this.textures.length=0;for(let t=0,n=e.textures.length;t<n;t++){this.textures[t]=e.textures[t].clone(),this.textures[t].isRenderTargetTexture=!0,this.textures[t].renderTarget=this;let s=Object.assign({},e.textures[t].image);this.textures[t].source=new ns(s)}return this.depthBuffer=e.depthBuffer,this.stencilBuffer=e.stencilBuffer,this.resolveDepthBuffer=e.resolveDepthBuffer,this.resolveStencilBuffer=e.resolveStencilBuffer,e.depthTexture!==null&&(this.depthTexture=e.depthTexture.clone()),this.samples=e.samples,this}dispose(){this.dispatchEvent({type:"dispose"})}},rn=class extends ea{constructor(e=1,t=1,n={}){super(e,t,n),this.isWebGLRenderTarget=!0}},Os=class extends Bt{constructor(e=null,t=1,n=1,s=1){super(null),this.isDataArrayTexture=!0,this.image={data:e,width:t,height:n,depth:s},this.magFilter=Gt,this.minFilter=Gt,this.wrapR=si,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1,this.layerUpdates=new Set}addLayerUpdate(e){this.layerUpdates.add(e)}clearLayerUpdates(){this.layerUpdates.clear()}};var ta=class extends Bt{constructor(e=null,t=1,n=1,s=1){super(null),this.isData3DTexture=!0,this.image={data:e,width:t,height:n,depth:s},this.magFilter=Gt,this.minFilter=Gt,this.wrapR=si,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}};var Ht=class{constructor(e=new L(1/0,1/0,1/0),t=new L(-1/0,-1/0,-1/0)){this.isBox3=!0,this.min=e,this.max=t}set(e,t){return this.min.copy(e),this.max.copy(t),this}setFromArray(e){this.makeEmpty();for(let t=0,n=e.length;t<n;t+=3)this.expandByPoint(hn.fromArray(e,t));return this}setFromBufferAttribute(e){this.makeEmpty();for(let t=0,n=e.count;t<n;t++)this.expandByPoint(hn.fromBufferAttribute(e,t));return this}setFromPoints(e){this.makeEmpty();for(let t=0,n=e.length;t<n;t++)this.expandByPoint(e[t]);return this}setFromCenterAndSize(e,t){let n=hn.copy(t).multiplyScalar(.5);return this.min.copy(e).sub(n),this.max.copy(e).add(n),this}setFromObject(e,t=!1){return this.makeEmpty(),this.expandByObject(e,t)}clone(){return new this.constructor().copy(this)}copy(e){return this.min.copy(e.min),this.max.copy(e.max),this}makeEmpty(){return this.min.x=this.min.y=this.min.z=1/0,this.max.x=this.max.y=this.max.z=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y||this.max.z<this.min.z}getCenter(e){return this.isEmpty()?e.set(0,0,0):e.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(e){return this.isEmpty()?e.set(0,0,0):e.subVectors(this.max,this.min)}expandByPoint(e){return this.min.min(e),this.max.max(e),this}expandByVector(e){return this.min.sub(e),this.max.add(e),this}expandByScalar(e){return this.min.addScalar(-e),this.max.addScalar(e),this}expandByObject(e,t=!1){e.updateWorldMatrix(!1,!1);let n=e.geometry;if(n!==void 0){let r=n.getAttribute("position");if(t===!0&&r!==void 0&&e.isInstancedMesh!==!0)for(let a=0,o=r.count;a<o;a++)e.isMesh===!0?e.getVertexPosition(a,hn):hn.fromBufferAttribute(r,a),hn.applyMatrix4(e.matrixWorld),this.expandByPoint(hn);else e.boundingBox!==void 0?(e.boundingBox===null&&e.computeBoundingBox(),wr.copy(e.boundingBox)):(n.boundingBox===null&&n.computeBoundingBox(),wr.copy(n.boundingBox)),wr.applyMatrix4(e.matrixWorld),this.union(wr)}let s=e.children;for(let r=0,a=s.length;r<a;r++)this.expandByObject(s[r],t);return this}containsPoint(e){return e.x>=this.min.x&&e.x<=this.max.x&&e.y>=this.min.y&&e.y<=this.max.y&&e.z>=this.min.z&&e.z<=this.max.z}containsBox(e){return this.min.x<=e.min.x&&e.max.x<=this.max.x&&this.min.y<=e.min.y&&e.max.y<=this.max.y&&this.min.z<=e.min.z&&e.max.z<=this.max.z}getParameter(e,t){return t.set((e.x-this.min.x)/(this.max.x-this.min.x),(e.y-this.min.y)/(this.max.y-this.min.y),(e.z-this.min.z)/(this.max.z-this.min.z))}intersectsBox(e){return e.max.x>=this.min.x&&e.min.x<=this.max.x&&e.max.y>=this.min.y&&e.min.y<=this.max.y&&e.max.z>=this.min.z&&e.min.z<=this.max.z}intersectsSphere(e){return this.clampPoint(e.center,hn),hn.distanceToSquared(e.center)<=e.radius*e.radius}intersectsPlane(e){let t,n;return e.normal.x>0?(t=e.normal.x*this.min.x,n=e.normal.x*this.max.x):(t=e.normal.x*this.max.x,n=e.normal.x*this.min.x),e.normal.y>0?(t+=e.normal.y*this.min.y,n+=e.normal.y*this.max.y):(t+=e.normal.y*this.max.y,n+=e.normal.y*this.min.y),e.normal.z>0?(t+=e.normal.z*this.min.z,n+=e.normal.z*this.max.z):(t+=e.normal.z*this.max.z,n+=e.normal.z*this.min.z),t<=-e.constant&&n>=-e.constant}intersectsTriangle(e){if(this.isEmpty())return!1;this.getCenter(As),Sr.subVectors(this.max,As),Oi.subVectors(e.a,As),ki.subVectors(e.b,As),Bi.subVectors(e.c,As),$n.subVectors(ki,Oi),Qn.subVectors(Bi,ki),gi.subVectors(Oi,Bi);let t=[0,-$n.z,$n.y,0,-Qn.z,Qn.y,0,-gi.z,gi.y,$n.z,0,-$n.x,Qn.z,0,-Qn.x,gi.z,0,-gi.x,-$n.y,$n.x,0,-Qn.y,Qn.x,0,-gi.y,gi.x,0];return!Go(t,Oi,ki,Bi,Sr)||(t=[1,0,0,0,1,0,0,0,1],!Go(t,Oi,ki,Bi,Sr))?!1:(Er.crossVectors($n,Qn),t=[Er.x,Er.y,Er.z],Go(t,Oi,ki,Bi,Sr))}clampPoint(e,t){return t.copy(e).clamp(this.min,this.max)}distanceToPoint(e){return this.clampPoint(e,hn).distanceTo(e)}getBoundingSphere(e){return this.isEmpty()?e.makeEmpty():(this.getCenter(e.center),e.radius=this.getSize(hn).length()*.5),e}intersect(e){return this.min.max(e.min),this.max.min(e.max),this.isEmpty()&&this.makeEmpty(),this}union(e){return this.min.min(e.min),this.max.max(e.max),this}applyMatrix4(e){return this.isEmpty()?this:(Ln[0].set(this.min.x,this.min.y,this.min.z).applyMatrix4(e),Ln[1].set(this.min.x,this.min.y,this.max.z).applyMatrix4(e),Ln[2].set(this.min.x,this.max.y,this.min.z).applyMatrix4(e),Ln[3].set(this.min.x,this.max.y,this.max.z).applyMatrix4(e),Ln[4].set(this.max.x,this.min.y,this.min.z).applyMatrix4(e),Ln[5].set(this.max.x,this.min.y,this.max.z).applyMatrix4(e),Ln[6].set(this.max.x,this.max.y,this.min.z).applyMatrix4(e),Ln[7].set(this.max.x,this.max.y,this.max.z).applyMatrix4(e),this.setFromPoints(Ln),this)}translate(e){return this.min.add(e),this.max.add(e),this}equals(e){return e.min.equals(this.min)&&e.max.equals(this.max)}toJSON(){return{min:this.min.toArray(),max:this.max.toArray()}}fromJSON(e){return this.min.fromArray(e.min),this.max.fromArray(e.max),this}},Ln=[new L,new L,new L,new L,new L,new L,new L,new L],hn=new L,wr=new Ht,Oi=new L,ki=new L,Bi=new L,$n=new L,Qn=new L,gi=new L,As=new L,Sr=new L,Er=new L,bi=new L;function Go(i,e,t,n,s){for(let r=0,a=i.length-3;r<=a;r+=3){bi.fromArray(i,r);let o=s.x*Math.abs(bi.x)+s.y*Math.abs(bi.y)+s.z*Math.abs(bi.z),l=e.dot(bi),c=t.dot(bi),u=n.dot(bi);if(Math.max(-Math.max(l,c,u),Math.min(l,c,u))>o)return!1}return!0}var If=new Ht,Ts=new L,Ho=new L,gn=class{constructor(e=new L,t=-1){this.isSphere=!0,this.center=e,this.radius=t}set(e,t){return this.center.copy(e),this.radius=t,this}setFromPoints(e,t){let n=this.center;t!==void 0?n.copy(t):If.setFromPoints(e).getCenter(n);let s=0;for(let r=0,a=e.length;r<a;r++)s=Math.max(s,n.distanceToSquared(e[r]));return this.radius=Math.sqrt(s),this}copy(e){return this.center.copy(e.center),this.radius=e.radius,this}isEmpty(){return this.radius<0}makeEmpty(){return this.center.set(0,0,0),this.radius=-1,this}containsPoint(e){return e.distanceToSquared(this.center)<=this.radius*this.radius}distanceToPoint(e){return e.distanceTo(this.center)-this.radius}intersectsSphere(e){let t=this.radius+e.radius;return e.center.distanceToSquared(this.center)<=t*t}intersectsBox(e){return e.intersectsSphere(this)}intersectsPlane(e){return Math.abs(e.distanceToPoint(this.center))<=this.radius}clampPoint(e,t){let n=this.center.distanceToSquared(e);return t.copy(e),n>this.radius*this.radius&&(t.sub(this.center).normalize(),t.multiplyScalar(this.radius).add(this.center)),t}getBoundingBox(e){return this.isEmpty()?(e.makeEmpty(),e):(e.set(this.center,this.center),e.expandByScalar(this.radius),e)}applyMatrix4(e){return this.center.applyMatrix4(e),this.radius=this.radius*e.getMaxScaleOnAxis(),this}translate(e){return this.center.add(e),this}expandByPoint(e){if(this.isEmpty())return this.center.copy(e),this.radius=0,this;Ts.subVectors(e,this.center);let t=Ts.lengthSq();if(t>this.radius*this.radius){let n=Math.sqrt(t),s=(n-this.radius)*.5;this.center.addScaledVector(Ts,s/n),this.radius+=s}return this}union(e){return e.isEmpty()?this:this.isEmpty()?(this.copy(e),this):(this.center.equals(e.center)===!0?this.radius=Math.max(this.radius,e.radius):(Ho.subVectors(e.center,this.center).setLength(e.radius),this.expandByPoint(Ts.copy(e.center).add(Ho)),this.expandByPoint(Ts.copy(e.center).sub(Ho))),this)}equals(e){return e.center.equals(this.center)&&e.radius===this.radius}clone(){return new this.constructor().copy(this)}toJSON(){return{radius:this.radius,center:this.center.toArray()}}fromJSON(e){return this.radius=e.radius,this.center.fromArray(e.center),this}},Fn=new L,Wo=new L,Ar=new L,ei=new L,qo=new L,Tr=new L,Xo=new L,wi=class{constructor(e=new L,t=new L(0,0,-1)){this.origin=e,this.direction=t}set(e,t){return this.origin.copy(e),this.direction.copy(t),this}copy(e){return this.origin.copy(e.origin),this.direction.copy(e.direction),this}at(e,t){return t.copy(this.origin).addScaledVector(this.direction,e)}lookAt(e){return this.direction.copy(e).sub(this.origin).normalize(),this}recast(e){return this.origin.copy(this.at(e,Fn)),this}closestPointToPoint(e,t){t.subVectors(e,this.origin);let n=t.dot(this.direction);return n<0?t.copy(this.origin):t.copy(this.origin).addScaledVector(this.direction,n)}distanceToPoint(e){return Math.sqrt(this.distanceSqToPoint(e))}distanceSqToPoint(e){let t=Fn.subVectors(e,this.origin).dot(this.direction);return t<0?this.origin.distanceToSquared(e):(Fn.copy(this.origin).addScaledVector(this.direction,t),Fn.distanceToSquared(e))}distanceSqToSegment(e,t,n,s){Wo.copy(e).add(t).multiplyScalar(.5),Ar.copy(t).sub(e).normalize(),ei.copy(this.origin).sub(Wo);let r=e.distanceTo(t)*.5,a=-this.direction.dot(Ar),o=ei.dot(this.direction),l=-ei.dot(Ar),c=ei.lengthSq(),u=Math.abs(1-a*a),h,f,d,g;if(u>0)if(h=a*l-o,f=a*o-l,g=r*u,h>=0)if(f>=-g)if(f<=g){let b=1/u;h*=b,f*=b,d=h*(h+a*f+2*o)+f*(a*h+f+2*l)+c}else f=r,h=Math.max(0,-(a*f+o)),d=-h*h+f*(f+2*l)+c;else f=-r,h=Math.max(0,-(a*f+o)),d=-h*h+f*(f+2*l)+c;else f<=-g?(h=Math.max(0,-(-a*r+o)),f=h>0?-r:Math.min(Math.max(-r,-l),r),d=-h*h+f*(f+2*l)+c):f<=g?(h=0,f=Math.min(Math.max(-r,-l),r),d=f*(f+2*l)+c):(h=Math.max(0,-(a*r+o)),f=h>0?r:Math.min(Math.max(-r,-l),r),d=-h*h+f*(f+2*l)+c);else f=a>0?-r:r,h=Math.max(0,-(a*f+o)),d=-h*h+f*(f+2*l)+c;return n&&n.copy(this.origin).addScaledVector(this.direction,h),s&&s.copy(Wo).addScaledVector(Ar,f),d}intersectSphere(e,t){Fn.subVectors(e.center,this.origin);let n=Fn.dot(this.direction),s=Fn.dot(Fn)-n*n,r=e.radius*e.radius;if(s>r)return null;let a=Math.sqrt(r-s),o=n-a,l=n+a;return l<0?null:o<0?this.at(l,t):this.at(o,t)}intersectsSphere(e){return e.radius<0?!1:this.distanceSqToPoint(e.center)<=e.radius*e.radius}distanceToPlane(e){let t=e.normal.dot(this.direction);if(t===0)return e.distanceToPoint(this.origin)===0?0:null;let n=-(this.origin.dot(e.normal)+e.constant)/t;return n>=0?n:null}intersectPlane(e,t){let n=this.distanceToPlane(e);return n===null?null:this.at(n,t)}intersectsPlane(e){let t=e.distanceToPoint(this.origin);return t===0||e.normal.dot(this.direction)*t<0}intersectBox(e,t){let n,s,r,a,o,l,c=1/this.direction.x,u=1/this.direction.y,h=1/this.direction.z,f=this.origin;return c>=0?(n=(e.min.x-f.x)*c,s=(e.max.x-f.x)*c):(n=(e.max.x-f.x)*c,s=(e.min.x-f.x)*c),u>=0?(r=(e.min.y-f.y)*u,a=(e.max.y-f.y)*u):(r=(e.max.y-f.y)*u,a=(e.min.y-f.y)*u),n>a||r>s||((r>n||isNaN(n))&&(n=r),(a<s||isNaN(s))&&(s=a),h>=0?(o=(e.min.z-f.z)*h,l=(e.max.z-f.z)*h):(o=(e.max.z-f.z)*h,l=(e.min.z-f.z)*h),n>l||o>s)||((o>n||n!==n)&&(n=o),(l<s||s!==s)&&(s=l),s<0)?null:this.at(n>=0?n:s,t)}intersectsBox(e){return this.intersectBox(e,Fn)!==null}intersectTriangle(e,t,n,s,r){qo.subVectors(t,e),Tr.subVectors(n,e),Xo.crossVectors(qo,Tr);let a=this.direction.dot(Xo),o;if(a>0){if(s)return null;o=1}else if(a<0)o=-1,a=-a;else return null;ei.subVectors(this.origin,e);let l=o*this.direction.dot(Tr.crossVectors(ei,Tr));if(l<0)return null;let c=o*this.direction.dot(qo.cross(ei));if(c<0||l+c>a)return null;let u=-o*ei.dot(Xo);return u<0?null:this.at(u/a,r)}applyMatrix4(e){return this.origin.applyMatrix4(e),this.direction.transformDirection(e),this}equals(e){return e.origin.equals(this.origin)&&e.direction.equals(this.direction)}clone(){return new this.constructor().copy(this)}},Oe=class i{constructor(e,t,n,s,r,a,o,l,c,u,h,f,d,g,b,m){i.prototype.isMatrix4=!0,this.elements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],e!==void 0&&this.set(e,t,n,s,r,a,o,l,c,u,h,f,d,g,b,m)}set(e,t,n,s,r,a,o,l,c,u,h,f,d,g,b,m){let p=this.elements;return p[0]=e,p[4]=t,p[8]=n,p[12]=s,p[1]=r,p[5]=a,p[9]=o,p[13]=l,p[2]=c,p[6]=u,p[10]=h,p[14]=f,p[3]=d,p[7]=g,p[11]=b,p[15]=m,this}identity(){return this.set(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1),this}clone(){return new i().fromArray(this.elements)}copy(e){let t=this.elements,n=e.elements;return t[0]=n[0],t[1]=n[1],t[2]=n[2],t[3]=n[3],t[4]=n[4],t[5]=n[5],t[6]=n[6],t[7]=n[7],t[8]=n[8],t[9]=n[9],t[10]=n[10],t[11]=n[11],t[12]=n[12],t[13]=n[13],t[14]=n[14],t[15]=n[15],this}copyPosition(e){let t=this.elements,n=e.elements;return t[12]=n[12],t[13]=n[13],t[14]=n[14],this}setFromMatrix3(e){let t=e.elements;return this.set(t[0],t[3],t[6],0,t[1],t[4],t[7],0,t[2],t[5],t[8],0,0,0,0,1),this}extractBasis(e,t,n){return e.setFromMatrixColumn(this,0),t.setFromMatrixColumn(this,1),n.setFromMatrixColumn(this,2),this}makeBasis(e,t,n){return this.set(e.x,t.x,n.x,0,e.y,t.y,n.y,0,e.z,t.z,n.z,0,0,0,0,1),this}extractRotation(e){let t=this.elements,n=e.elements,s=1/Vi.setFromMatrixColumn(e,0).length(),r=1/Vi.setFromMatrixColumn(e,1).length(),a=1/Vi.setFromMatrixColumn(e,2).length();return t[0]=n[0]*s,t[1]=n[1]*s,t[2]=n[2]*s,t[3]=0,t[4]=n[4]*r,t[5]=n[5]*r,t[6]=n[6]*r,t[7]=0,t[8]=n[8]*a,t[9]=n[9]*a,t[10]=n[10]*a,t[11]=0,t[12]=0,t[13]=0,t[14]=0,t[15]=1,this}makeRotationFromEuler(e){let t=this.elements,n=e.x,s=e.y,r=e.z,a=Math.cos(n),o=Math.sin(n),l=Math.cos(s),c=Math.sin(s),u=Math.cos(r),h=Math.sin(r);if(e.order==="XYZ"){let f=a*u,d=a*h,g=o*u,b=o*h;t[0]=l*u,t[4]=-l*h,t[8]=c,t[1]=d+g*c,t[5]=f-b*c,t[9]=-o*l,t[2]=b-f*c,t[6]=g+d*c,t[10]=a*l}else if(e.order==="YXZ"){let f=l*u,d=l*h,g=c*u,b=c*h;t[0]=f+b*o,t[4]=g*o-d,t[8]=a*c,t[1]=a*h,t[5]=a*u,t[9]=-o,t[2]=d*o-g,t[6]=b+f*o,t[10]=a*l}else if(e.order==="ZXY"){let f=l*u,d=l*h,g=c*u,b=c*h;t[0]=f-b*o,t[4]=-a*h,t[8]=g+d*o,t[1]=d+g*o,t[5]=a*u,t[9]=b-f*o,t[2]=-a*c,t[6]=o,t[10]=a*l}else if(e.order==="ZYX"){let f=a*u,d=a*h,g=o*u,b=o*h;t[0]=l*u,t[4]=g*c-d,t[8]=f*c+b,t[1]=l*h,t[5]=b*c+f,t[9]=d*c-g,t[2]=-c,t[6]=o*l,t[10]=a*l}else if(e.order==="YZX"){let f=a*l,d=a*c,g=o*l,b=o*c;t[0]=l*u,t[4]=b-f*h,t[8]=g*h+d,t[1]=h,t[5]=a*u,t[9]=-o*u,t[2]=-c*u,t[6]=d*h+g,t[10]=f-b*h}else if(e.order==="XZY"){let f=a*l,d=a*c,g=o*l,b=o*c;t[0]=l*u,t[4]=-h,t[8]=c*u,t[1]=f*h+b,t[5]=a*u,t[9]=d*h-g,t[2]=g*h-d,t[6]=o*u,t[10]=b*h+f}return t[3]=0,t[7]=0,t[11]=0,t[12]=0,t[13]=0,t[14]=0,t[15]=1,this}makeRotationFromQuaternion(e){return this.compose(Df,e,Lf)}lookAt(e,t,n){let s=this.elements;return jt.subVectors(e,t),jt.lengthSq()===0&&(jt.z=1),jt.normalize(),ti.crossVectors(n,jt),ti.lengthSq()===0&&(Math.abs(n.z)===1?jt.x+=1e-4:jt.z+=1e-4,jt.normalize(),ti.crossVectors(n,jt)),ti.normalize(),Rr.crossVectors(jt,ti),s[0]=ti.x,s[4]=Rr.x,s[8]=jt.x,s[1]=ti.y,s[5]=Rr.y,s[9]=jt.y,s[2]=ti.z,s[6]=Rr.z,s[10]=jt.z,this}multiply(e){return this.multiplyMatrices(this,e)}premultiply(e){return this.multiplyMatrices(e,this)}multiplyMatrices(e,t){let n=e.elements,s=t.elements,r=this.elements,a=n[0],o=n[4],l=n[8],c=n[12],u=n[1],h=n[5],f=n[9],d=n[13],g=n[2],b=n[6],m=n[10],p=n[14],_=n[3],x=n[7],v=n[11],S=n[15],A=s[0],R=s[4],P=s[8],w=s[12],M=s[1],C=s[5],U=s[9],k=s[13],N=s[2],W=s[6],D=s[10],Y=s[14],V=s[3],Z=s[7],ie=s[11],re=s[15];return r[0]=a*A+o*M+l*N+c*V,r[4]=a*R+o*C+l*W+c*Z,r[8]=a*P+o*U+l*D+c*ie,r[12]=a*w+o*k+l*Y+c*re,r[1]=u*A+h*M+f*N+d*V,r[5]=u*R+h*C+f*W+d*Z,r[9]=u*P+h*U+f*D+d*ie,r[13]=u*w+h*k+f*Y+d*re,r[2]=g*A+b*M+m*N+p*V,r[6]=g*R+b*C+m*W+p*Z,r[10]=g*P+b*U+m*D+p*ie,r[14]=g*w+b*k+m*Y+p*re,r[3]=_*A+x*M+v*N+S*V,r[7]=_*R+x*C+v*W+S*Z,r[11]=_*P+x*U+v*D+S*ie,r[15]=_*w+x*k+v*Y+S*re,this}multiplyScalar(e){let t=this.elements;return t[0]*=e,t[4]*=e,t[8]*=e,t[12]*=e,t[1]*=e,t[5]*=e,t[9]*=e,t[13]*=e,t[2]*=e,t[6]*=e,t[10]*=e,t[14]*=e,t[3]*=e,t[7]*=e,t[11]*=e,t[15]*=e,this}determinant(){let e=this.elements,t=e[0],n=e[4],s=e[8],r=e[12],a=e[1],o=e[5],l=e[9],c=e[13],u=e[2],h=e[6],f=e[10],d=e[14],g=e[3],b=e[7],m=e[11],p=e[15];return g*(+r*l*h-s*c*h-r*o*f+n*c*f+s*o*d-n*l*d)+b*(+t*l*d-t*c*f+r*a*f-s*a*d+s*c*u-r*l*u)+m*(+t*c*h-t*o*d-r*a*h+n*a*d+r*o*u-n*c*u)+p*(-s*o*u-t*l*h+t*o*f+s*a*h-n*a*f+n*l*u)}transpose(){let e=this.elements,t;return t=e[1],e[1]=e[4],e[4]=t,t=e[2],e[2]=e[8],e[8]=t,t=e[6],e[6]=e[9],e[9]=t,t=e[3],e[3]=e[12],e[12]=t,t=e[7],e[7]=e[13],e[13]=t,t=e[11],e[11]=e[14],e[14]=t,this}setPosition(e,t,n){let s=this.elements;return e.isVector3?(s[12]=e.x,s[13]=e.y,s[14]=e.z):(s[12]=e,s[13]=t,s[14]=n),this}invert(){let e=this.elements,t=e[0],n=e[1],s=e[2],r=e[3],a=e[4],o=e[5],l=e[6],c=e[7],u=e[8],h=e[9],f=e[10],d=e[11],g=e[12],b=e[13],m=e[14],p=e[15],_=h*m*c-b*f*c+b*l*d-o*m*d-h*l*p+o*f*p,x=g*f*c-u*m*c-g*l*d+a*m*d+u*l*p-a*f*p,v=u*b*c-g*h*c+g*o*d-a*b*d-u*o*p+a*h*p,S=g*h*l-u*b*l-g*o*f+a*b*f+u*o*m-a*h*m,A=t*_+n*x+s*v+r*S;if(A===0)return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);let R=1/A;return e[0]=_*R,e[1]=(b*f*r-h*m*r-b*s*d+n*m*d+h*s*p-n*f*p)*R,e[2]=(o*m*r-b*l*r+b*s*c-n*m*c-o*s*p+n*l*p)*R,e[3]=(h*l*r-o*f*r-h*s*c+n*f*c+o*s*d-n*l*d)*R,e[4]=x*R,e[5]=(u*m*r-g*f*r+g*s*d-t*m*d-u*s*p+t*f*p)*R,e[6]=(g*l*r-a*m*r-g*s*c+t*m*c+a*s*p-t*l*p)*R,e[7]=(a*f*r-u*l*r+u*s*c-t*f*c-a*s*d+t*l*d)*R,e[8]=v*R,e[9]=(g*h*r-u*b*r-g*n*d+t*b*d+u*n*p-t*h*p)*R,e[10]=(a*b*r-g*o*r+g*n*c-t*b*c-a*n*p+t*o*p)*R,e[11]=(u*o*r-a*h*r-u*n*c+t*h*c+a*n*d-t*o*d)*R,e[12]=S*R,e[13]=(u*b*s-g*h*s+g*n*f-t*b*f-u*n*m+t*h*m)*R,e[14]=(g*o*s-a*b*s-g*n*l+t*b*l+a*n*m-t*o*m)*R,e[15]=(a*h*s-u*o*s+u*n*l-t*h*l-a*n*f+t*o*f)*R,this}scale(e){let t=this.elements,n=e.x,s=e.y,r=e.z;return t[0]*=n,t[4]*=s,t[8]*=r,t[1]*=n,t[5]*=s,t[9]*=r,t[2]*=n,t[6]*=s,t[10]*=r,t[3]*=n,t[7]*=s,t[11]*=r,this}getMaxScaleOnAxis(){let e=this.elements,t=e[0]*e[0]+e[1]*e[1]+e[2]*e[2],n=e[4]*e[4]+e[5]*e[5]+e[6]*e[6],s=e[8]*e[8]+e[9]*e[9]+e[10]*e[10];return Math.sqrt(Math.max(t,n,s))}makeTranslation(e,t,n){return e.isVector3?this.set(1,0,0,e.x,0,1,0,e.y,0,0,1,e.z,0,0,0,1):this.set(1,0,0,e,0,1,0,t,0,0,1,n,0,0,0,1),this}makeRotationX(e){let t=Math.cos(e),n=Math.sin(e);return this.set(1,0,0,0,0,t,-n,0,0,n,t,0,0,0,0,1),this}makeRotationY(e){let t=Math.cos(e),n=Math.sin(e);return this.set(t,0,n,0,0,1,0,0,-n,0,t,0,0,0,0,1),this}makeRotationZ(e){let t=Math.cos(e),n=Math.sin(e);return this.set(t,-n,0,0,n,t,0,0,0,0,1,0,0,0,0,1),this}makeRotationAxis(e,t){let n=Math.cos(t),s=Math.sin(t),r=1-n,a=e.x,o=e.y,l=e.z,c=r*a,u=r*o;return this.set(c*a+n,c*o-s*l,c*l+s*o,0,c*o+s*l,u*o+n,u*l-s*a,0,c*l-s*o,u*l+s*a,r*l*l+n,0,0,0,0,1),this}makeScale(e,t,n){return this.set(e,0,0,0,0,t,0,0,0,0,n,0,0,0,0,1),this}makeShear(e,t,n,s,r,a){return this.set(1,n,r,0,e,1,a,0,t,s,1,0,0,0,0,1),this}compose(e,t,n){let s=this.elements,r=t._x,a=t._y,o=t._z,l=t._w,c=r+r,u=a+a,h=o+o,f=r*c,d=r*u,g=r*h,b=a*u,m=a*h,p=o*h,_=l*c,x=l*u,v=l*h,S=n.x,A=n.y,R=n.z;return s[0]=(1-(b+p))*S,s[1]=(d+v)*S,s[2]=(g-x)*S,s[3]=0,s[4]=(d-v)*A,s[5]=(1-(f+p))*A,s[6]=(m+_)*A,s[7]=0,s[8]=(g+x)*R,s[9]=(m-_)*R,s[10]=(1-(f+b))*R,s[11]=0,s[12]=e.x,s[13]=e.y,s[14]=e.z,s[15]=1,this}decompose(e,t,n){let s=this.elements,r=Vi.set(s[0],s[1],s[2]).length(),a=Vi.set(s[4],s[5],s[6]).length(),o=Vi.set(s[8],s[9],s[10]).length();this.determinant()<0&&(r=-r),e.x=s[12],e.y=s[13],e.z=s[14],un.copy(this);let c=1/r,u=1/a,h=1/o;return un.elements[0]*=c,un.elements[1]*=c,un.elements[2]*=c,un.elements[4]*=u,un.elements[5]*=u,un.elements[6]*=u,un.elements[8]*=h,un.elements[9]*=h,un.elements[10]*=h,t.setFromRotationMatrix(un),n.x=r,n.y=a,n.z=o,this}makePerspective(e,t,n,s,r,a,o=dn,l=!1){let c=this.elements,u=2*r/(t-e),h=2*r/(n-s),f=(t+e)/(t-e),d=(n+s)/(n-s),g,b;if(l)g=r/(a-r),b=a*r/(a-r);else if(o===dn)g=-(a+r)/(a-r),b=-2*a*r/(a-r);else if(o===zs)g=-a/(a-r),b=-a*r/(a-r);else throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: "+o);return c[0]=u,c[4]=0,c[8]=f,c[12]=0,c[1]=0,c[5]=h,c[9]=d,c[13]=0,c[2]=0,c[6]=0,c[10]=g,c[14]=b,c[3]=0,c[7]=0,c[11]=-1,c[15]=0,this}makeOrthographic(e,t,n,s,r,a,o=dn,l=!1){let c=this.elements,u=2/(t-e),h=2/(n-s),f=-(t+e)/(t-e),d=-(n+s)/(n-s),g,b;if(l)g=1/(a-r),b=a/(a-r);else if(o===dn)g=-2/(a-r),b=-(a+r)/(a-r);else if(o===zs)g=-1/(a-r),b=-r/(a-r);else throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: "+o);return c[0]=u,c[4]=0,c[8]=0,c[12]=f,c[1]=0,c[5]=h,c[9]=0,c[13]=d,c[2]=0,c[6]=0,c[10]=g,c[14]=b,c[3]=0,c[7]=0,c[11]=0,c[15]=1,this}equals(e){let t=this.elements,n=e.elements;for(let s=0;s<16;s++)if(t[s]!==n[s])return!1;return!0}fromArray(e,t=0){for(let n=0;n<16;n++)this.elements[n]=e[n+t];return this}toArray(e=[],t=0){let n=this.elements;return e[t]=n[0],e[t+1]=n[1],e[t+2]=n[2],e[t+3]=n[3],e[t+4]=n[4],e[t+5]=n[5],e[t+6]=n[6],e[t+7]=n[7],e[t+8]=n[8],e[t+9]=n[9],e[t+10]=n[10],e[t+11]=n[11],e[t+12]=n[12],e[t+13]=n[13],e[t+14]=n[14],e[t+15]=n[15],e}},Vi=new L,un=new Oe,Df=new L(0,0,0),Lf=new L(1,1,1),ti=new L,Rr=new L,jt=new L,Cc=new Oe,Pc=new Gn,Tn=class i{constructor(e=0,t=0,n=0,s=i.DEFAULT_ORDER){this.isEuler=!0,this._x=e,this._y=t,this._z=n,this._order=s}get x(){return this._x}set x(e){this._x=e,this._onChangeCallback()}get y(){return this._y}set y(e){this._y=e,this._onChangeCallback()}get z(){return this._z}set z(e){this._z=e,this._onChangeCallback()}get order(){return this._order}set order(e){this._order=e,this._onChangeCallback()}set(e,t,n,s=this._order){return this._x=e,this._y=t,this._z=n,this._order=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._order)}copy(e){return this._x=e._x,this._y=e._y,this._z=e._z,this._order=e._order,this._onChangeCallback(),this}setFromRotationMatrix(e,t=this._order,n=!0){let s=e.elements,r=s[0],a=s[4],o=s[8],l=s[1],c=s[5],u=s[9],h=s[2],f=s[6],d=s[10];switch(t){case"XYZ":this._y=Math.asin(We(o,-1,1)),Math.abs(o)<.9999999?(this._x=Math.atan2(-u,d),this._z=Math.atan2(-a,r)):(this._x=Math.atan2(f,c),this._z=0);break;case"YXZ":this._x=Math.asin(-We(u,-1,1)),Math.abs(u)<.9999999?(this._y=Math.atan2(o,d),this._z=Math.atan2(l,c)):(this._y=Math.atan2(-h,r),this._z=0);break;case"ZXY":this._x=Math.asin(We(f,-1,1)),Math.abs(f)<.9999999?(this._y=Math.atan2(-h,d),this._z=Math.atan2(-a,c)):(this._y=0,this._z=Math.atan2(l,r));break;case"ZYX":this._y=Math.asin(-We(h,-1,1)),Math.abs(h)<.9999999?(this._x=Math.atan2(f,d),this._z=Math.atan2(l,r)):(this._x=0,this._z=Math.atan2(-a,c));break;case"YZX":this._z=Math.asin(We(l,-1,1)),Math.abs(l)<.9999999?(this._x=Math.atan2(-u,c),this._y=Math.atan2(-h,r)):(this._x=0,this._y=Math.atan2(o,d));break;case"XZY":this._z=Math.asin(-We(a,-1,1)),Math.abs(a)<.9999999?(this._x=Math.atan2(f,c),this._y=Math.atan2(o,r)):(this._x=Math.atan2(-u,d),this._y=0);break;default:console.warn("THREE.Euler: .setFromRotationMatrix() encountered an unknown order: "+t)}return this._order=t,n===!0&&this._onChangeCallback(),this}setFromQuaternion(e,t,n){return Cc.makeRotationFromQuaternion(e),this.setFromRotationMatrix(Cc,t,n)}setFromVector3(e,t=this._order){return this.set(e.x,e.y,e.z,t)}reorder(e){return Pc.setFromEuler(this),this.setFromQuaternion(Pc,e)}equals(e){return e._x===this._x&&e._y===this._y&&e._z===this._z&&e._order===this._order}fromArray(e){return this._x=e[0],this._y=e[1],this._z=e[2],e[3]!==void 0&&(this._order=e[3]),this._onChangeCallback(),this}toArray(e=[],t=0){return e[t]=this._x,e[t+1]=this._y,e[t+2]=this._z,e[t+3]=this._order,e}_onChange(e){return this._onChangeCallback=e,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._order}};Tn.DEFAULT_ORDER="XYZ";var is=class{constructor(){this.mask=1}set(e){this.mask=(1<<e|0)>>>0}enable(e){this.mask|=1<<e|0}enableAll(){this.mask=-1}toggle(e){this.mask^=1<<e|0}disable(e){this.mask&=~(1<<e|0)}disableAll(){this.mask=0}test(e){return(this.mask&e.mask)!==0}isEnabled(e){return(this.mask&(1<<e|0))!==0}},Ff=0,Ic=new L,Gi=new Gn,Un=new Oe,Cr=new L,Rs=new L,Uf=new L,Nf=new Gn,Dc=new L(1,0,0),Lc=new L(0,1,0),Fc=new L(0,0,1),Uc={type:"added"},zf={type:"removed"},Hi={type:"childadded",child:null},jo={type:"childremoved",child:null},Ut=class i extends Vn{constructor(){super(),this.isObject3D=!0,Object.defineProperty(this,"id",{value:Ff++}),this.uuid=On(),this.name="",this.type="Object3D",this.parent=null,this.children=[],this.up=i.DEFAULT_UP.clone();let e=new L,t=new Tn,n=new Gn,s=new L(1,1,1);function r(){n.setFromEuler(t,!1)}function a(){t.setFromQuaternion(n,void 0,!1)}t._onChange(r),n._onChange(a),Object.defineProperties(this,{position:{configurable:!0,enumerable:!0,value:e},rotation:{configurable:!0,enumerable:!0,value:t},quaternion:{configurable:!0,enumerable:!0,value:n},scale:{configurable:!0,enumerable:!0,value:s},modelViewMatrix:{value:new Oe},normalMatrix:{value:new Ne}}),this.matrix=new Oe,this.matrixWorld=new Oe,this.matrixAutoUpdate=i.DEFAULT_MATRIX_AUTO_UPDATE,this.matrixWorldAutoUpdate=i.DEFAULT_MATRIX_WORLD_AUTO_UPDATE,this.matrixWorldNeedsUpdate=!1,this.layers=new is,this.visible=!0,this.castShadow=!1,this.receiveShadow=!1,this.frustumCulled=!0,this.renderOrder=0,this.animations=[],this.customDepthMaterial=void 0,this.customDistanceMaterial=void 0,this.userData={}}onBeforeShadow(){}onAfterShadow(){}onBeforeRender(){}onAfterRender(){}applyMatrix4(e){this.matrixAutoUpdate&&this.updateMatrix(),this.matrix.premultiply(e),this.matrix.decompose(this.position,this.quaternion,this.scale)}applyQuaternion(e){return this.quaternion.premultiply(e),this}setRotationFromAxisAngle(e,t){this.quaternion.setFromAxisAngle(e,t)}setRotationFromEuler(e){this.quaternion.setFromEuler(e,!0)}setRotationFromMatrix(e){this.quaternion.setFromRotationMatrix(e)}setRotationFromQuaternion(e){this.quaternion.copy(e)}rotateOnAxis(e,t){return Gi.setFromAxisAngle(e,t),this.quaternion.multiply(Gi),this}rotateOnWorldAxis(e,t){return Gi.setFromAxisAngle(e,t),this.quaternion.premultiply(Gi),this}rotateX(e){return this.rotateOnAxis(Dc,e)}rotateY(e){return this.rotateOnAxis(Lc,e)}rotateZ(e){return this.rotateOnAxis(Fc,e)}translateOnAxis(e,t){return Ic.copy(e).applyQuaternion(this.quaternion),this.position.add(Ic.multiplyScalar(t)),this}translateX(e){return this.translateOnAxis(Dc,e)}translateY(e){return this.translateOnAxis(Lc,e)}translateZ(e){return this.translateOnAxis(Fc,e)}localToWorld(e){return this.updateWorldMatrix(!0,!1),e.applyMatrix4(this.matrixWorld)}worldToLocal(e){return this.updateWorldMatrix(!0,!1),e.applyMatrix4(Un.copy(this.matrixWorld).invert())}lookAt(e,t,n){e.isVector3?Cr.copy(e):Cr.set(e,t,n);let s=this.parent;this.updateWorldMatrix(!0,!1),Rs.setFromMatrixPosition(this.matrixWorld),this.isCamera||this.isLight?Un.lookAt(Rs,Cr,this.up):Un.lookAt(Cr,Rs,this.up),this.quaternion.setFromRotationMatrix(Un),s&&(Un.extractRotation(s.matrixWorld),Gi.setFromRotationMatrix(Un),this.quaternion.premultiply(Gi.invert()))}add(e){if(arguments.length>1){for(let t=0;t<arguments.length;t++)this.add(arguments[t]);return this}return e===this?(console.error("THREE.Object3D.add: object can't be added as a child of itself.",e),this):(e&&e.isObject3D?(e.removeFromParent(),e.parent=this,this.children.push(e),e.dispatchEvent(Uc),Hi.child=e,this.dispatchEvent(Hi),Hi.child=null):console.error("THREE.Object3D.add: object not an instance of THREE.Object3D.",e),this)}remove(e){if(arguments.length>1){for(let n=0;n<arguments.length;n++)this.remove(arguments[n]);return this}let t=this.children.indexOf(e);return t!==-1&&(e.parent=null,this.children.splice(t,1),e.dispatchEvent(zf),jo.child=e,this.dispatchEvent(jo),jo.child=null),this}removeFromParent(){let e=this.parent;return e!==null&&e.remove(this),this}clear(){return this.remove(...this.children)}attach(e){return this.updateWorldMatrix(!0,!1),Un.copy(this.matrixWorld).invert(),e.parent!==null&&(e.parent.updateWorldMatrix(!0,!1),Un.multiply(e.parent.matrixWorld)),e.applyMatrix4(Un),e.removeFromParent(),e.parent=this,this.children.push(e),e.updateWorldMatrix(!1,!0),e.dispatchEvent(Uc),Hi.child=e,this.dispatchEvent(Hi),Hi.child=null,this}getObjectById(e){return this.getObjectByProperty("id",e)}getObjectByName(e){return this.getObjectByProperty("name",e)}getObjectByProperty(e,t){if(this[e]===t)return this;for(let n=0,s=this.children.length;n<s;n++){let a=this.children[n].getObjectByProperty(e,t);if(a!==void 0)return a}}getObjectsByProperty(e,t,n=[]){this[e]===t&&n.push(this);let s=this.children;for(let r=0,a=s.length;r<a;r++)s[r].getObjectsByProperty(e,t,n);return n}getWorldPosition(e){return this.updateWorldMatrix(!0,!1),e.setFromMatrixPosition(this.matrixWorld)}getWorldQuaternion(e){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(Rs,e,Uf),e}getWorldScale(e){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(Rs,Nf,e),e}getWorldDirection(e){this.updateWorldMatrix(!0,!1);let t=this.matrixWorld.elements;return e.set(t[8],t[9],t[10]).normalize()}raycast(){}traverse(e){e(this);let t=this.children;for(let n=0,s=t.length;n<s;n++)t[n].traverse(e)}traverseVisible(e){if(this.visible===!1)return;e(this);let t=this.children;for(let n=0,s=t.length;n<s;n++)t[n].traverseVisible(e)}traverseAncestors(e){let t=this.parent;t!==null&&(e(t),t.traverseAncestors(e))}updateMatrix(){this.matrix.compose(this.position,this.quaternion,this.scale),this.matrixWorldNeedsUpdate=!0}updateMatrixWorld(e){this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||e)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,e=!0);let t=this.children;for(let n=0,s=t.length;n<s;n++)t[n].updateMatrixWorld(e)}updateWorldMatrix(e,t){let n=this.parent;if(e===!0&&n!==null&&n.updateWorldMatrix(!0,!1),this.matrixAutoUpdate&&this.updateMatrix(),this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),t===!0){let s=this.children;for(let r=0,a=s.length;r<a;r++)s[r].updateWorldMatrix(!1,!0)}}toJSON(e){let t=e===void 0||typeof e=="string",n={};t&&(e={geometries:{},materials:{},textures:{},images:{},shapes:{},skeletons:{},animations:{},nodes:{}},n.metadata={version:4.7,type:"Object",generator:"Object3D.toJSON"});let s={};s.uuid=this.uuid,s.type=this.type,this.name!==""&&(s.name=this.name),this.castShadow===!0&&(s.castShadow=!0),this.receiveShadow===!0&&(s.receiveShadow=!0),this.visible===!1&&(s.visible=!1),this.frustumCulled===!1&&(s.frustumCulled=!1),this.renderOrder!==0&&(s.renderOrder=this.renderOrder),Object.keys(this.userData).length>0&&(s.userData=this.userData),s.layers=this.layers.mask,s.matrix=this.matrix.toArray(),s.up=this.up.toArray(),this.matrixAutoUpdate===!1&&(s.matrixAutoUpdate=!1),this.isInstancedMesh&&(s.type="InstancedMesh",s.count=this.count,s.instanceMatrix=this.instanceMatrix.toJSON(),this.instanceColor!==null&&(s.instanceColor=this.instanceColor.toJSON())),this.isBatchedMesh&&(s.type="BatchedMesh",s.perObjectFrustumCulled=this.perObjectFrustumCulled,s.sortObjects=this.sortObjects,s.drawRanges=this._drawRanges,s.reservedRanges=this._reservedRanges,s.geometryInfo=this._geometryInfo.map(o=>({...o,boundingBox:o.boundingBox?o.boundingBox.toJSON():void 0,boundingSphere:o.boundingSphere?o.boundingSphere.toJSON():void 0})),s.instanceInfo=this._instanceInfo.map(o=>({...o})),s.availableInstanceIds=this._availableInstanceIds.slice(),s.availableGeometryIds=this._availableGeometryIds.slice(),s.nextIndexStart=this._nextIndexStart,s.nextVertexStart=this._nextVertexStart,s.geometryCount=this._geometryCount,s.maxInstanceCount=this._maxInstanceCount,s.maxVertexCount=this._maxVertexCount,s.maxIndexCount=this._maxIndexCount,s.geometryInitialized=this._geometryInitialized,s.matricesTexture=this._matricesTexture.toJSON(e),s.indirectTexture=this._indirectTexture.toJSON(e),this._colorsTexture!==null&&(s.colorsTexture=this._colorsTexture.toJSON(e)),this.boundingSphere!==null&&(s.boundingSphere=this.boundingSphere.toJSON()),this.boundingBox!==null&&(s.boundingBox=this.boundingBox.toJSON()));function r(o,l){return o[l.uuid]===void 0&&(o[l.uuid]=l.toJSON(e)),l.uuid}if(this.isScene)this.background&&(this.background.isColor?s.background=this.background.toJSON():this.background.isTexture&&(s.background=this.background.toJSON(e).uuid)),this.environment&&this.environment.isTexture&&this.environment.isRenderTargetTexture!==!0&&(s.environment=this.environment.toJSON(e).uuid);else if(this.isMesh||this.isLine||this.isPoints){s.geometry=r(e.geometries,this.geometry);let o=this.geometry.parameters;if(o!==void 0&&o.shapes!==void 0){let l=o.shapes;if(Array.isArray(l))for(let c=0,u=l.length;c<u;c++){let h=l[c];r(e.shapes,h)}else r(e.shapes,l)}}if(this.isSkinnedMesh&&(s.bindMode=this.bindMode,s.bindMatrix=this.bindMatrix.toArray(),this.skeleton!==void 0&&(r(e.skeletons,this.skeleton),s.skeleton=this.skeleton.uuid)),this.material!==void 0)if(Array.isArray(this.material)){let o=[];for(let l=0,c=this.material.length;l<c;l++)o.push(r(e.materials,this.material[l]));s.material=o}else s.material=r(e.materials,this.material);if(this.children.length>0){s.children=[];for(let o=0;o<this.children.length;o++)s.children.push(this.children[o].toJSON(e).object)}if(this.animations.length>0){s.animations=[];for(let o=0;o<this.animations.length;o++){let l=this.animations[o];s.animations.push(r(e.animations,l))}}if(t){let o=a(e.geometries),l=a(e.materials),c=a(e.textures),u=a(e.images),h=a(e.shapes),f=a(e.skeletons),d=a(e.animations),g=a(e.nodes);o.length>0&&(n.geometries=o),l.length>0&&(n.materials=l),c.length>0&&(n.textures=c),u.length>0&&(n.images=u),h.length>0&&(n.shapes=h),f.length>0&&(n.skeletons=f),d.length>0&&(n.animations=d),g.length>0&&(n.nodes=g)}return n.object=s,n;function a(o){let l=[];for(let c in o){let u=o[c];delete u.metadata,l.push(u)}return l}}clone(e){return new this.constructor().copy(this,e)}copy(e,t=!0){if(this.name=e.name,this.up.copy(e.up),this.position.copy(e.position),this.rotation.order=e.rotation.order,this.quaternion.copy(e.quaternion),this.scale.copy(e.scale),this.matrix.copy(e.matrix),this.matrixWorld.copy(e.matrixWorld),this.matrixAutoUpdate=e.matrixAutoUpdate,this.matrixWorldAutoUpdate=e.matrixWorldAutoUpdate,this.matrixWorldNeedsUpdate=e.matrixWorldNeedsUpdate,this.layers.mask=e.layers.mask,this.visible=e.visible,this.castShadow=e.castShadow,this.receiveShadow=e.receiveShadow,this.frustumCulled=e.frustumCulled,this.renderOrder=e.renderOrder,this.animations=e.animations.slice(),this.userData=JSON.parse(JSON.stringify(e.userData)),t===!0)for(let n=0;n<e.children.length;n++){let s=e.children[n];this.add(s.clone())}return this}};Ut.DEFAULT_UP=new L(0,1,0);Ut.DEFAULT_MATRIX_AUTO_UPDATE=!0;Ut.DEFAULT_MATRIX_WORLD_AUTO_UPDATE=!0;var fn=new L,Nn=new L,Yo=new L,zn=new L,Wi=new L,qi=new L,Nc=new L,Ko=new L,Jo=new L,Zo=new L,$o=new rt,Qo=new rt,el=new rt,An=class i{constructor(e=new L,t=new L,n=new L){this.a=e,this.b=t,this.c=n}static getNormal(e,t,n,s){s.subVectors(n,t),fn.subVectors(e,t),s.cross(fn);let r=s.lengthSq();return r>0?s.multiplyScalar(1/Math.sqrt(r)):s.set(0,0,0)}static getBarycoord(e,t,n,s,r){fn.subVectors(s,t),Nn.subVectors(n,t),Yo.subVectors(e,t);let a=fn.dot(fn),o=fn.dot(Nn),l=fn.dot(Yo),c=Nn.dot(Nn),u=Nn.dot(Yo),h=a*c-o*o;if(h===0)return r.set(0,0,0),null;let f=1/h,d=(c*l-o*u)*f,g=(a*u-o*l)*f;return r.set(1-d-g,g,d)}static containsPoint(e,t,n,s){return this.getBarycoord(e,t,n,s,zn)===null?!1:zn.x>=0&&zn.y>=0&&zn.x+zn.y<=1}static getInterpolation(e,t,n,s,r,a,o,l){return this.getBarycoord(e,t,n,s,zn)===null?(l.x=0,l.y=0,"z"in l&&(l.z=0),"w"in l&&(l.w=0),null):(l.setScalar(0),l.addScaledVector(r,zn.x),l.addScaledVector(a,zn.y),l.addScaledVector(o,zn.z),l)}static getInterpolatedAttribute(e,t,n,s,r,a){return $o.setScalar(0),Qo.setScalar(0),el.setScalar(0),$o.fromBufferAttribute(e,t),Qo.fromBufferAttribute(e,n),el.fromBufferAttribute(e,s),a.setScalar(0),a.addScaledVector($o,r.x),a.addScaledVector(Qo,r.y),a.addScaledVector(el,r.z),a}static isFrontFacing(e,t,n,s){return fn.subVectors(n,t),Nn.subVectors(e,t),fn.cross(Nn).dot(s)<0}set(e,t,n){return this.a.copy(e),this.b.copy(t),this.c.copy(n),this}setFromPointsAndIndices(e,t,n,s){return this.a.copy(e[t]),this.b.copy(e[n]),this.c.copy(e[s]),this}setFromAttributeAndIndices(e,t,n,s){return this.a.fromBufferAttribute(e,t),this.b.fromBufferAttribute(e,n),this.c.fromBufferAttribute(e,s),this}clone(){return new this.constructor().copy(this)}copy(e){return this.a.copy(e.a),this.b.copy(e.b),this.c.copy(e.c),this}getArea(){return fn.subVectors(this.c,this.b),Nn.subVectors(this.a,this.b),fn.cross(Nn).length()*.5}getMidpoint(e){return e.addVectors(this.a,this.b).add(this.c).multiplyScalar(1/3)}getNormal(e){return i.getNormal(this.a,this.b,this.c,e)}getPlane(e){return e.setFromCoplanarPoints(this.a,this.b,this.c)}getBarycoord(e,t){return i.getBarycoord(e,this.a,this.b,this.c,t)}getInterpolation(e,t,n,s,r){return i.getInterpolation(e,this.a,this.b,this.c,t,n,s,r)}containsPoint(e){return i.containsPoint(e,this.a,this.b,this.c)}isFrontFacing(e){return i.isFrontFacing(this.a,this.b,this.c,e)}intersectsBox(e){return e.intersectsTriangle(this)}closestPointToPoint(e,t){let n=this.a,s=this.b,r=this.c,a,o;Wi.subVectors(s,n),qi.subVectors(r,n),Ko.subVectors(e,n);let l=Wi.dot(Ko),c=qi.dot(Ko);if(l<=0&&c<=0)return t.copy(n);Jo.subVectors(e,s);let u=Wi.dot(Jo),h=qi.dot(Jo);if(u>=0&&h<=u)return t.copy(s);let f=l*h-u*c;if(f<=0&&l>=0&&u<=0)return a=l/(l-u),t.copy(n).addScaledVector(Wi,a);Zo.subVectors(e,r);let d=Wi.dot(Zo),g=qi.dot(Zo);if(g>=0&&d<=g)return t.copy(r);let b=d*c-l*g;if(b<=0&&c>=0&&g<=0)return o=c/(c-g),t.copy(n).addScaledVector(qi,o);let m=u*g-d*h;if(m<=0&&h-u>=0&&d-g>=0)return Nc.subVectors(r,s),o=(h-u)/(h-u+(d-g)),t.copy(s).addScaledVector(Nc,o);let p=1/(m+b+f);return a=b*p,o=f*p,t.copy(n).addScaledVector(Wi,a).addScaledVector(qi,o)}equals(e){return e.a.equals(this.a)&&e.b.equals(this.b)&&e.c.equals(this.c)}},Vh={aliceblue:15792383,antiquewhite:16444375,aqua:65535,aquamarine:8388564,azure:15794175,beige:16119260,bisque:16770244,black:0,blanchedalmond:16772045,blue:255,blueviolet:9055202,brown:10824234,burlywood:14596231,cadetblue:6266528,chartreuse:8388352,chocolate:13789470,coral:16744272,cornflowerblue:6591981,cornsilk:16775388,crimson:14423100,cyan:65535,darkblue:139,darkcyan:35723,darkgoldenrod:12092939,darkgray:11119017,darkgreen:25600,darkgrey:11119017,darkkhaki:12433259,darkmagenta:9109643,darkolivegreen:5597999,darkorange:16747520,darkorchid:10040012,darkred:9109504,darksalmon:15308410,darkseagreen:9419919,darkslateblue:4734347,darkslategray:3100495,darkslategrey:3100495,darkturquoise:52945,darkviolet:9699539,deeppink:16716947,deepskyblue:49151,dimgray:6908265,dimgrey:6908265,dodgerblue:2003199,firebrick:11674146,floralwhite:16775920,forestgreen:2263842,fuchsia:16711935,gainsboro:14474460,ghostwhite:16316671,gold:16766720,goldenrod:14329120,gray:8421504,green:32768,greenyellow:11403055,grey:8421504,honeydew:15794160,hotpink:16738740,indianred:13458524,indigo:4915330,ivory:16777200,khaki:15787660,lavender:15132410,lavenderblush:16773365,lawngreen:8190976,lemonchiffon:16775885,lightblue:11393254,lightcoral:15761536,lightcyan:14745599,lightgoldenrodyellow:16448210,lightgray:13882323,lightgreen:9498256,lightgrey:13882323,lightpink:16758465,lightsalmon:16752762,lightseagreen:2142890,lightskyblue:8900346,lightslategray:7833753,lightslategrey:7833753,lightsteelblue:11584734,lightyellow:16777184,lime:65280,limegreen:3329330,linen:16445670,magenta:16711935,maroon:8388608,mediumaquamarine:6737322,mediumblue:205,mediumorchid:12211667,mediumpurple:9662683,mediumseagreen:3978097,mediumslateblue:8087790,mediumspringgreen:64154,mediumturquoise:4772300,mediumvioletred:13047173,midnightblue:1644912,mintcream:16121850,mistyrose:16770273,moccasin:16770229,navajowhite:16768685,navy:128,oldlace:16643558,olive:8421376,olivedrab:7048739,orange:16753920,orangered:16729344,orchid:14315734,palegoldenrod:15657130,palegreen:10025880,paleturquoise:11529966,palevioletred:14381203,papayawhip:16773077,peachpuff:16767673,peru:13468991,pink:16761035,plum:14524637,powderblue:11591910,purple:8388736,rebeccapurple:6697881,red:16711680,rosybrown:12357519,royalblue:4286945,saddlebrown:9127187,salmon:16416882,sandybrown:16032864,seagreen:3050327,seashell:16774638,sienna:10506797,silver:12632256,skyblue:8900331,slateblue:6970061,slategray:7372944,slategrey:7372944,snow:16775930,springgreen:65407,steelblue:4620980,tan:13808780,teal:32896,thistle:14204888,tomato:16737095,turquoise:4251856,violet:15631086,wheat:16113331,white:16777215,whitesmoke:16119285,yellow:16776960,yellowgreen:10145074},ni={h:0,s:0,l:0},Pr={h:0,s:0,l:0};function tl(i,e,t){return t<0&&(t+=1),t>1&&(t-=1),t<1/6?i+(e-i)*6*t:t<1/2?e:t<2/3?i+(e-i)*6*(2/3-t):i}var Ge=class{constructor(e,t,n){return this.isColor=!0,this.r=1,this.g=1,this.b=1,this.set(e,t,n)}set(e,t,n){if(t===void 0&&n===void 0){let s=e;s&&s.isColor?this.copy(s):typeof s=="number"?this.setHex(s):typeof s=="string"&&this.setStyle(s)}else this.setRGB(e,t,n);return this}setScalar(e){return this.r=e,this.g=e,this.b=e,this}setHex(e,t=Kt){return e=Math.floor(e),this.r=(e>>16&255)/255,this.g=(e>>8&255)/255,this.b=(e&255)/255,Ke.colorSpaceToWorking(this,t),this}setRGB(e,t,n,s=Ke.workingColorSpace){return this.r=e,this.g=t,this.b=n,Ke.colorSpaceToWorking(this,s),this}setHSL(e,t,n,s=Ke.workingColorSpace){if(e=Tf(e,1),t=We(t,0,1),n=We(n,0,1),t===0)this.r=this.g=this.b=n;else{let r=n<=.5?n*(1+t):n+t-n*t,a=2*n-r;this.r=tl(a,r,e+1/3),this.g=tl(a,r,e),this.b=tl(a,r,e-1/3)}return Ke.colorSpaceToWorking(this,s),this}setStyle(e,t=Kt){function n(r){r!==void 0&&parseFloat(r)<1&&console.warn("THREE.Color: Alpha component of "+e+" will be ignored.")}let s;if(s=/^(\w+)\(([^\)]*)\)/.exec(e)){let r,a=s[1],o=s[2];switch(a){case"rgb":case"rgba":if(r=/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(o))return n(r[4]),this.setRGB(Math.min(255,parseInt(r[1],10))/255,Math.min(255,parseInt(r[2],10))/255,Math.min(255,parseInt(r[3],10))/255,t);if(r=/^\s*(\d+)\%\s*,\s*(\d+)\%\s*,\s*(\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(o))return n(r[4]),this.setRGB(Math.min(100,parseInt(r[1],10))/100,Math.min(100,parseInt(r[2],10))/100,Math.min(100,parseInt(r[3],10))/100,t);break;case"hsl":case"hsla":if(r=/^\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\%\s*,\s*(\d*\.?\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(o))return n(r[4]),this.setHSL(parseFloat(r[1])/360,parseFloat(r[2])/100,parseFloat(r[3])/100,t);break;default:console.warn("THREE.Color: Unknown color model "+e)}}else if(s=/^\#([A-Fa-f\d]+)$/.exec(e)){let r=s[1],a=r.length;if(a===3)return this.setRGB(parseInt(r.charAt(0),16)/15,parseInt(r.charAt(1),16)/15,parseInt(r.charAt(2),16)/15,t);if(a===6)return this.setHex(parseInt(r,16),t);console.warn("THREE.Color: Invalid hex color "+e)}else if(e&&e.length>0)return this.setColorName(e,t);return this}setColorName(e,t=Kt){let n=Vh[e.toLowerCase()];return n!==void 0?this.setHex(n,t):console.warn("THREE.Color: Unknown color "+e),this}clone(){return new this.constructor(this.r,this.g,this.b)}copy(e){return this.r=e.r,this.g=e.g,this.b=e.b,this}copySRGBToLinear(e){return this.r=kn(e.r),this.g=kn(e.g),this.b=kn(e.b),this}copyLinearToSRGB(e){return this.r=Zi(e.r),this.g=Zi(e.g),this.b=Zi(e.b),this}convertSRGBToLinear(){return this.copySRGBToLinear(this),this}convertLinearToSRGB(){return this.copyLinearToSRGB(this),this}getHex(e=Kt){return Ke.workingToColorSpace(Ft.copy(this),e),Math.round(We(Ft.r*255,0,255))*65536+Math.round(We(Ft.g*255,0,255))*256+Math.round(We(Ft.b*255,0,255))}getHexString(e=Kt){return("000000"+this.getHex(e).toString(16)).slice(-6)}getHSL(e,t=Ke.workingColorSpace){Ke.workingToColorSpace(Ft.copy(this),t);let n=Ft.r,s=Ft.g,r=Ft.b,a=Math.max(n,s,r),o=Math.min(n,s,r),l,c,u=(o+a)/2;if(o===a)l=0,c=0;else{let h=a-o;switch(c=u<=.5?h/(a+o):h/(2-a-o),a){case n:l=(s-r)/h+(s<r?6:0);break;case s:l=(r-n)/h+2;break;case r:l=(n-s)/h+4;break}l/=6}return e.h=l,e.s=c,e.l=u,e}getRGB(e,t=Ke.workingColorSpace){return Ke.workingToColorSpace(Ft.copy(this),t),e.r=Ft.r,e.g=Ft.g,e.b=Ft.b,e}getStyle(e=Kt){Ke.workingToColorSpace(Ft.copy(this),e);let t=Ft.r,n=Ft.g,s=Ft.b;return e!==Kt?`color(${e} ${t.toFixed(3)} ${n.toFixed(3)} ${s.toFixed(3)})`:`rgb(${Math.round(t*255)},${Math.round(n*255)},${Math.round(s*255)})`}offsetHSL(e,t,n){return this.getHSL(ni),this.setHSL(ni.h+e,ni.s+t,ni.l+n)}add(e){return this.r+=e.r,this.g+=e.g,this.b+=e.b,this}addColors(e,t){return this.r=e.r+t.r,this.g=e.g+t.g,this.b=e.b+t.b,this}addScalar(e){return this.r+=e,this.g+=e,this.b+=e,this}sub(e){return this.r=Math.max(0,this.r-e.r),this.g=Math.max(0,this.g-e.g),this.b=Math.max(0,this.b-e.b),this}multiply(e){return this.r*=e.r,this.g*=e.g,this.b*=e.b,this}multiplyScalar(e){return this.r*=e,this.g*=e,this.b*=e,this}lerp(e,t){return this.r+=(e.r-this.r)*t,this.g+=(e.g-this.g)*t,this.b+=(e.b-this.b)*t,this}lerpColors(e,t,n){return this.r=e.r+(t.r-e.r)*n,this.g=e.g+(t.g-e.g)*n,this.b=e.b+(t.b-e.b)*n,this}lerpHSL(e,t){this.getHSL(ni),e.getHSL(Pr);let n=zo(ni.h,Pr.h,t),s=zo(ni.s,Pr.s,t),r=zo(ni.l,Pr.l,t);return this.setHSL(n,s,r),this}setFromVector3(e){return this.r=e.x,this.g=e.y,this.b=e.z,this}applyMatrix3(e){let t=this.r,n=this.g,s=this.b,r=e.elements;return this.r=r[0]*t+r[3]*n+r[6]*s,this.g=r[1]*t+r[4]*n+r[7]*s,this.b=r[2]*t+r[5]*n+r[8]*s,this}equals(e){return e.r===this.r&&e.g===this.g&&e.b===this.b}fromArray(e,t=0){return this.r=e[t],this.g=e[t+1],this.b=e[t+2],this}toArray(e=[],t=0){return e[t]=this.r,e[t+1]=this.g,e[t+2]=this.b,e}fromBufferAttribute(e,t){return this.r=e.getX(t),this.g=e.getY(t),this.b=e.getZ(t),this}toJSON(){return this.getHex()}*[Symbol.iterator](){yield this.r,yield this.g,yield this.b}},Ft=new Ge;Ge.NAMES=Vh;var Of=0,Si=class extends Vn{constructor(){super(),this.isMaterial=!0,Object.defineProperty(this,"id",{value:Of++}),this.uuid=On(),this.name="",this.type="Material",this.blending=_i,this.side=pn,this.vertexColors=!1,this.opacity=1,this.transparent=!1,this.alphaHash=!1,this.blendSrc=jr,this.blendDst=Yr,this.blendEquation=ri,this.blendSrcAlpha=null,this.blendDstAlpha=null,this.blendEquationAlpha=null,this.blendColor=new Ge(0,0,0),this.blendAlpha=0,this.depthFunc=Mi,this.depthTest=!0,this.depthWrite=!0,this.stencilWriteMask=255,this.stencilFunc=ul,this.stencilRef=0,this.stencilFuncMask=255,this.stencilFail=yi,this.stencilZFail=yi,this.stencilZPass=yi,this.stencilWrite=!1,this.clippingPlanes=null,this.clipIntersection=!1,this.clipShadows=!1,this.shadowSide=null,this.colorWrite=!0,this.precision=null,this.polygonOffset=!1,this.polygonOffsetFactor=0,this.polygonOffsetUnits=0,this.dithering=!1,this.alphaToCoverage=!1,this.premultipliedAlpha=!1,this.forceSinglePass=!1,this.allowOverride=!0,this.visible=!0,this.toneMapped=!0,this.userData={},this.version=0,this._alphaTest=0}get alphaTest(){return this._alphaTest}set alphaTest(e){this._alphaTest>0!=e>0&&this.version++,this._alphaTest=e}onBeforeRender(){}onBeforeCompile(){}customProgramCacheKey(){return this.onBeforeCompile.toString()}setValues(e){if(e!==void 0)for(let t in e){let n=e[t];if(n===void 0){console.warn(`THREE.Material: parameter '${t}' has value of undefined.`);continue}let s=this[t];if(s===void 0){console.warn(`THREE.Material: '${t}' is not a property of THREE.${this.type}.`);continue}s&&s.isColor?s.set(n):s&&s.isVector3&&n&&n.isVector3?s.copy(n):this[t]=n}}toJSON(e){let t=e===void 0||typeof e=="string";t&&(e={textures:{},images:{}});let n={metadata:{version:4.7,type:"Material",generator:"Material.toJSON"}};n.uuid=this.uuid,n.type=this.type,this.name!==""&&(n.name=this.name),this.color&&this.color.isColor&&(n.color=this.color.getHex()),this.roughness!==void 0&&(n.roughness=this.roughness),this.metalness!==void 0&&(n.metalness=this.metalness),this.sheen!==void 0&&(n.sheen=this.sheen),this.sheenColor&&this.sheenColor.isColor&&(n.sheenColor=this.sheenColor.getHex()),this.sheenRoughness!==void 0&&(n.sheenRoughness=this.sheenRoughness),this.emissive&&this.emissive.isColor&&(n.emissive=this.emissive.getHex()),this.emissiveIntensity!==void 0&&this.emissiveIntensity!==1&&(n.emissiveIntensity=this.emissiveIntensity),this.specular&&this.specular.isColor&&(n.specular=this.specular.getHex()),this.specularIntensity!==void 0&&(n.specularIntensity=this.specularIntensity),this.specularColor&&this.specularColor.isColor&&(n.specularColor=this.specularColor.getHex()),this.shininess!==void 0&&(n.shininess=this.shininess),this.clearcoat!==void 0&&(n.clearcoat=this.clearcoat),this.clearcoatRoughness!==void 0&&(n.clearcoatRoughness=this.clearcoatRoughness),this.clearcoatMap&&this.clearcoatMap.isTexture&&(n.clearcoatMap=this.clearcoatMap.toJSON(e).uuid),this.clearcoatRoughnessMap&&this.clearcoatRoughnessMap.isTexture&&(n.clearcoatRoughnessMap=this.clearcoatRoughnessMap.toJSON(e).uuid),this.clearcoatNormalMap&&this.clearcoatNormalMap.isTexture&&(n.clearcoatNormalMap=this.clearcoatNormalMap.toJSON(e).uuid,n.clearcoatNormalScale=this.clearcoatNormalScale.toArray()),this.sheenColorMap&&this.sheenColorMap.isTexture&&(n.sheenColorMap=this.sheenColorMap.toJSON(e).uuid),this.sheenRoughnessMap&&this.sheenRoughnessMap.isTexture&&(n.sheenRoughnessMap=this.sheenRoughnessMap.toJSON(e).uuid),this.dispersion!==void 0&&(n.dispersion=this.dispersion),this.iridescence!==void 0&&(n.iridescence=this.iridescence),this.iridescenceIOR!==void 0&&(n.iridescenceIOR=this.iridescenceIOR),this.iridescenceThicknessRange!==void 0&&(n.iridescenceThicknessRange=this.iridescenceThicknessRange),this.iridescenceMap&&this.iridescenceMap.isTexture&&(n.iridescenceMap=this.iridescenceMap.toJSON(e).uuid),this.iridescenceThicknessMap&&this.iridescenceThicknessMap.isTexture&&(n.iridescenceThicknessMap=this.iridescenceThicknessMap.toJSON(e).uuid),this.anisotropy!==void 0&&(n.anisotropy=this.anisotropy),this.anisotropyRotation!==void 0&&(n.anisotropyRotation=this.anisotropyRotation),this.anisotropyMap&&this.anisotropyMap.isTexture&&(n.anisotropyMap=this.anisotropyMap.toJSON(e).uuid),this.map&&this.map.isTexture&&(n.map=this.map.toJSON(e).uuid),this.matcap&&this.matcap.isTexture&&(n.matcap=this.matcap.toJSON(e).uuid),this.alphaMap&&this.alphaMap.isTexture&&(n.alphaMap=this.alphaMap.toJSON(e).uuid),this.lightMap&&this.lightMap.isTexture&&(n.lightMap=this.lightMap.toJSON(e).uuid,n.lightMapIntensity=this.lightMapIntensity),this.aoMap&&this.aoMap.isTexture&&(n.aoMap=this.aoMap.toJSON(e).uuid,n.aoMapIntensity=this.aoMapIntensity),this.bumpMap&&this.bumpMap.isTexture&&(n.bumpMap=this.bumpMap.toJSON(e).uuid,n.bumpScale=this.bumpScale),this.normalMap&&this.normalMap.isTexture&&(n.normalMap=this.normalMap.toJSON(e).uuid,n.normalMapType=this.normalMapType,n.normalScale=this.normalScale.toArray()),this.displacementMap&&this.displacementMap.isTexture&&(n.displacementMap=this.displacementMap.toJSON(e).uuid,n.displacementScale=this.displacementScale,n.displacementBias=this.displacementBias),this.roughnessMap&&this.roughnessMap.isTexture&&(n.roughnessMap=this.roughnessMap.toJSON(e).uuid),this.metalnessMap&&this.metalnessMap.isTexture&&(n.metalnessMap=this.metalnessMap.toJSON(e).uuid),this.emissiveMap&&this.emissiveMap.isTexture&&(n.emissiveMap=this.emissiveMap.toJSON(e).uuid),this.specularMap&&this.specularMap.isTexture&&(n.specularMap=this.specularMap.toJSON(e).uuid),this.specularIntensityMap&&this.specularIntensityMap.isTexture&&(n.specularIntensityMap=this.specularIntensityMap.toJSON(e).uuid),this.specularColorMap&&this.specularColorMap.isTexture&&(n.specularColorMap=this.specularColorMap.toJSON(e).uuid),this.envMap&&this.envMap.isTexture&&(n.envMap=this.envMap.toJSON(e).uuid,this.combine!==void 0&&(n.combine=this.combine)),this.envMapRotation!==void 0&&(n.envMapRotation=this.envMapRotation.toArray()),this.envMapIntensity!==void 0&&(n.envMapIntensity=this.envMapIntensity),this.reflectivity!==void 0&&(n.reflectivity=this.reflectivity),this.refractionRatio!==void 0&&(n.refractionRatio=this.refractionRatio),this.gradientMap&&this.gradientMap.isTexture&&(n.gradientMap=this.gradientMap.toJSON(e).uuid),this.transmission!==void 0&&(n.transmission=this.transmission),this.transmissionMap&&this.transmissionMap.isTexture&&(n.transmissionMap=this.transmissionMap.toJSON(e).uuid),this.thickness!==void 0&&(n.thickness=this.thickness),this.thicknessMap&&this.thicknessMap.isTexture&&(n.thicknessMap=this.thicknessMap.toJSON(e).uuid),this.attenuationDistance!==void 0&&this.attenuationDistance!==1/0&&(n.attenuationDistance=this.attenuationDistance),this.attenuationColor!==void 0&&(n.attenuationColor=this.attenuationColor.getHex()),this.size!==void 0&&(n.size=this.size),this.shadowSide!==null&&(n.shadowSide=this.shadowSide),this.sizeAttenuation!==void 0&&(n.sizeAttenuation=this.sizeAttenuation),this.blending!==_i&&(n.blending=this.blending),this.side!==pn&&(n.side=this.side),this.vertexColors===!0&&(n.vertexColors=!0),this.opacity<1&&(n.opacity=this.opacity),this.transparent===!0&&(n.transparent=!0),this.blendSrc!==jr&&(n.blendSrc=this.blendSrc),this.blendDst!==Yr&&(n.blendDst=this.blendDst),this.blendEquation!==ri&&(n.blendEquation=this.blendEquation),this.blendSrcAlpha!==null&&(n.blendSrcAlpha=this.blendSrcAlpha),this.blendDstAlpha!==null&&(n.blendDstAlpha=this.blendDstAlpha),this.blendEquationAlpha!==null&&(n.blendEquationAlpha=this.blendEquationAlpha),this.blendColor&&this.blendColor.isColor&&(n.blendColor=this.blendColor.getHex()),this.blendAlpha!==0&&(n.blendAlpha=this.blendAlpha),this.depthFunc!==Mi&&(n.depthFunc=this.depthFunc),this.depthTest===!1&&(n.depthTest=this.depthTest),this.depthWrite===!1&&(n.depthWrite=this.depthWrite),this.colorWrite===!1&&(n.colorWrite=this.colorWrite),this.stencilWriteMask!==255&&(n.stencilWriteMask=this.stencilWriteMask),this.stencilFunc!==ul&&(n.stencilFunc=this.stencilFunc),this.stencilRef!==0&&(n.stencilRef=this.stencilRef),this.stencilFuncMask!==255&&(n.stencilFuncMask=this.stencilFuncMask),this.stencilFail!==yi&&(n.stencilFail=this.stencilFail),this.stencilZFail!==yi&&(n.stencilZFail=this.stencilZFail),this.stencilZPass!==yi&&(n.stencilZPass=this.stencilZPass),this.stencilWrite===!0&&(n.stencilWrite=this.stencilWrite),this.rotation!==void 0&&this.rotation!==0&&(n.rotation=this.rotation),this.polygonOffset===!0&&(n.polygonOffset=!0),this.polygonOffsetFactor!==0&&(n.polygonOffsetFactor=this.polygonOffsetFactor),this.polygonOffsetUnits!==0&&(n.polygonOffsetUnits=this.polygonOffsetUnits),this.linewidth!==void 0&&this.linewidth!==1&&(n.linewidth=this.linewidth),this.dashSize!==void 0&&(n.dashSize=this.dashSize),this.gapSize!==void 0&&(n.gapSize=this.gapSize),this.scale!==void 0&&(n.scale=this.scale),this.dithering===!0&&(n.dithering=!0),this.alphaTest>0&&(n.alphaTest=this.alphaTest),this.alphaHash===!0&&(n.alphaHash=!0),this.alphaToCoverage===!0&&(n.alphaToCoverage=!0),this.premultipliedAlpha===!0&&(n.premultipliedAlpha=!0),this.forceSinglePass===!0&&(n.forceSinglePass=!0),this.wireframe===!0&&(n.wireframe=!0),this.wireframeLinewidth>1&&(n.wireframeLinewidth=this.wireframeLinewidth),this.wireframeLinecap!=="round"&&(n.wireframeLinecap=this.wireframeLinecap),this.wireframeLinejoin!=="round"&&(n.wireframeLinejoin=this.wireframeLinejoin),this.flatShading===!0&&(n.flatShading=!0),this.visible===!1&&(n.visible=!1),this.toneMapped===!1&&(n.toneMapped=!1),this.fog===!1&&(n.fog=!1),Object.keys(this.userData).length>0&&(n.userData=this.userData);function s(r){let a=[];for(let o in r){let l=r[o];delete l.metadata,a.push(l)}return a}if(t){let r=s(e.textures),a=s(e.images);r.length>0&&(n.textures=r),a.length>0&&(n.images=a)}return n}clone(){return new this.constructor().copy(this)}copy(e){this.name=e.name,this.blending=e.blending,this.side=e.side,this.vertexColors=e.vertexColors,this.opacity=e.opacity,this.transparent=e.transparent,this.blendSrc=e.blendSrc,this.blendDst=e.blendDst,this.blendEquation=e.blendEquation,this.blendSrcAlpha=e.blendSrcAlpha,this.blendDstAlpha=e.blendDstAlpha,this.blendEquationAlpha=e.blendEquationAlpha,this.blendColor.copy(e.blendColor),this.blendAlpha=e.blendAlpha,this.depthFunc=e.depthFunc,this.depthTest=e.depthTest,this.depthWrite=e.depthWrite,this.stencilWriteMask=e.stencilWriteMask,this.stencilFunc=e.stencilFunc,this.stencilRef=e.stencilRef,this.stencilFuncMask=e.stencilFuncMask,this.stencilFail=e.stencilFail,this.stencilZFail=e.stencilZFail,this.stencilZPass=e.stencilZPass,this.stencilWrite=e.stencilWrite;let t=e.clippingPlanes,n=null;if(t!==null){let s=t.length;n=new Array(s);for(let r=0;r!==s;++r)n[r]=t[r].clone()}return this.clippingPlanes=n,this.clipIntersection=e.clipIntersection,this.clipShadows=e.clipShadows,this.shadowSide=e.shadowSide,this.colorWrite=e.colorWrite,this.precision=e.precision,this.polygonOffset=e.polygonOffset,this.polygonOffsetFactor=e.polygonOffsetFactor,this.polygonOffsetUnits=e.polygonOffsetUnits,this.dithering=e.dithering,this.alphaTest=e.alphaTest,this.alphaHash=e.alphaHash,this.alphaToCoverage=e.alphaToCoverage,this.premultipliedAlpha=e.premultipliedAlpha,this.forceSinglePass=e.forceSinglePass,this.visible=e.visible,this.toneMapped=e.toneMapped,this.userData=JSON.parse(JSON.stringify(e.userData)),this}dispose(){this.dispatchEvent({type:"dispose"})}set needsUpdate(e){e===!0&&this.version++}},Hn=class extends Si{constructor(e){super(),this.isMeshBasicMaterial=!0,this.type="MeshBasicMaterial",this.color=new Ge(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Tn,this.combine=Ml,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(e)}copy(e){return super.copy(e),this.color.copy(e.color),this.map=e.map,this.lightMap=e.lightMap,this.lightMapIntensity=e.lightMapIntensity,this.aoMap=e.aoMap,this.aoMapIntensity=e.aoMapIntensity,this.specularMap=e.specularMap,this.alphaMap=e.alphaMap,this.envMap=e.envMap,this.envMapRotation.copy(e.envMapRotation),this.combine=e.combine,this.reflectivity=e.reflectivity,this.refractionRatio=e.refractionRatio,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this.wireframeLinecap=e.wireframeLinecap,this.wireframeLinejoin=e.wireframeLinejoin,this.fog=e.fog,this}};var yt=new L,Ir=new xe,kf=0,je=class{constructor(e,t,n=!1){if(Array.isArray(e))throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");this.isBufferAttribute=!0,Object.defineProperty(this,"id",{value:kf++}),this.name="",this.array=e,this.itemSize=t,this.count=e!==void 0?e.length/t:0,this.normalized=n,this.usage=Zr,this.updateRanges=[],this.gpuType=yn,this.version=0}onUploadCallback(){}set needsUpdate(e){e===!0&&this.version++}setUsage(e){return this.usage=e,this}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}copy(e){return this.name=e.name,this.array=new e.array.constructor(e.array),this.itemSize=e.itemSize,this.count=e.count,this.normalized=e.normalized,this.usage=e.usage,this.gpuType=e.gpuType,this}copyAt(e,t,n){e*=this.itemSize,n*=t.itemSize;for(let s=0,r=this.itemSize;s<r;s++)this.array[e+s]=t.array[n+s];return this}copyArray(e){return this.array.set(e),this}applyMatrix3(e){if(this.itemSize===2)for(let t=0,n=this.count;t<n;t++)Ir.fromBufferAttribute(this,t),Ir.applyMatrix3(e),this.setXY(t,Ir.x,Ir.y);else if(this.itemSize===3)for(let t=0,n=this.count;t<n;t++)yt.fromBufferAttribute(this,t),yt.applyMatrix3(e),this.setXYZ(t,yt.x,yt.y,yt.z);return this}applyMatrix4(e){for(let t=0,n=this.count;t<n;t++)yt.fromBufferAttribute(this,t),yt.applyMatrix4(e),this.setXYZ(t,yt.x,yt.y,yt.z);return this}applyNormalMatrix(e){for(let t=0,n=this.count;t<n;t++)yt.fromBufferAttribute(this,t),yt.applyNormalMatrix(e),this.setXYZ(t,yt.x,yt.y,yt.z);return this}transformDirection(e){for(let t=0,n=this.count;t<n;t++)yt.fromBufferAttribute(this,t),yt.transformDirection(e),this.setXYZ(t,yt.x,yt.y,yt.z);return this}set(e,t=0){return this.array.set(e,t),this}getComponent(e,t){let n=this.array[e*this.itemSize+t];return this.normalized&&(n=En(n,this.array)),n}setComponent(e,t,n){return this.normalized&&(n=it(n,this.array)),this.array[e*this.itemSize+t]=n,this}getX(e){let t=this.array[e*this.itemSize];return this.normalized&&(t=En(t,this.array)),t}setX(e,t){return this.normalized&&(t=it(t,this.array)),this.array[e*this.itemSize]=t,this}getY(e){let t=this.array[e*this.itemSize+1];return this.normalized&&(t=En(t,this.array)),t}setY(e,t){return this.normalized&&(t=it(t,this.array)),this.array[e*this.itemSize+1]=t,this}getZ(e){let t=this.array[e*this.itemSize+2];return this.normalized&&(t=En(t,this.array)),t}setZ(e,t){return this.normalized&&(t=it(t,this.array)),this.array[e*this.itemSize+2]=t,this}getW(e){let t=this.array[e*this.itemSize+3];return this.normalized&&(t=En(t,this.array)),t}setW(e,t){return this.normalized&&(t=it(t,this.array)),this.array[e*this.itemSize+3]=t,this}setXY(e,t,n){return e*=this.itemSize,this.normalized&&(t=it(t,this.array),n=it(n,this.array)),this.array[e+0]=t,this.array[e+1]=n,this}setXYZ(e,t,n,s){return e*=this.itemSize,this.normalized&&(t=it(t,this.array),n=it(n,this.array),s=it(s,this.array)),this.array[e+0]=t,this.array[e+1]=n,this.array[e+2]=s,this}setXYZW(e,t,n,s,r){return e*=this.itemSize,this.normalized&&(t=it(t,this.array),n=it(n,this.array),s=it(s,this.array),r=it(r,this.array)),this.array[e+0]=t,this.array[e+1]=n,this.array[e+2]=s,this.array[e+3]=r,this}onUpload(e){return this.onUploadCallback=e,this}clone(){return new this.constructor(this.array,this.itemSize).copy(this)}toJSON(){let e={itemSize:this.itemSize,type:this.array.constructor.name,array:Array.from(this.array),normalized:this.normalized};return this.name!==""&&(e.name=this.name),this.usage!==Zr&&(e.usage=this.usage),e}};var ks=class extends je{constructor(e,t,n){super(new Uint16Array(e),t,n)}};var Bs=class extends je{constructor(e,t,n){super(new Uint32Array(e),t,n)}};var wt=class extends je{constructor(e,t,n){super(new Float32Array(e),t,n)}},Bf=0,nn=new Oe,nl=new Ut,Xi=new L,Yt=new Ht,Cs=new Ht,Tt=new L,ht=class i extends Vn{constructor(){super(),this.isBufferGeometry=!0,Object.defineProperty(this,"id",{value:Bf++}),this.uuid=On(),this.name="",this.type="BufferGeometry",this.index=null,this.indirect=null,this.attributes={},this.morphAttributes={},this.morphTargetsRelative=!1,this.groups=[],this.boundingBox=null,this.boundingSphere=null,this.drawRange={start:0,count:1/0},this.userData={}}getIndex(){return this.index}setIndex(e){return Array.isArray(e)?this.index=new(Dl(e)?Bs:ks)(e,1):this.index=e,this}setIndirect(e){return this.indirect=e,this}getIndirect(){return this.indirect}getAttribute(e){return this.attributes[e]}setAttribute(e,t){return this.attributes[e]=t,this}deleteAttribute(e){return delete this.attributes[e],this}hasAttribute(e){return this.attributes[e]!==void 0}addGroup(e,t,n=0){this.groups.push({start:e,count:t,materialIndex:n})}clearGroups(){this.groups=[]}setDrawRange(e,t){this.drawRange.start=e,this.drawRange.count=t}applyMatrix4(e){let t=this.attributes.position;t!==void 0&&(t.applyMatrix4(e),t.needsUpdate=!0);let n=this.attributes.normal;if(n!==void 0){let r=new Ne().getNormalMatrix(e);n.applyNormalMatrix(r),n.needsUpdate=!0}let s=this.attributes.tangent;return s!==void 0&&(s.transformDirection(e),s.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this}applyQuaternion(e){return nn.makeRotationFromQuaternion(e),this.applyMatrix4(nn),this}rotateX(e){return nn.makeRotationX(e),this.applyMatrix4(nn),this}rotateY(e){return nn.makeRotationY(e),this.applyMatrix4(nn),this}rotateZ(e){return nn.makeRotationZ(e),this.applyMatrix4(nn),this}translate(e,t,n){return nn.makeTranslation(e,t,n),this.applyMatrix4(nn),this}scale(e,t,n){return nn.makeScale(e,t,n),this.applyMatrix4(nn),this}lookAt(e){return nl.lookAt(e),nl.updateMatrix(),this.applyMatrix4(nl.matrix),this}center(){return this.computeBoundingBox(),this.boundingBox.getCenter(Xi).negate(),this.translate(Xi.x,Xi.y,Xi.z),this}setFromPoints(e){let t=this.getAttribute("position");if(t===void 0){let n=[];for(let s=0,r=e.length;s<r;s++){let a=e[s];n.push(a.x,a.y,a.z||0)}this.setAttribute("position",new wt(n,3))}else{let n=Math.min(e.length,t.count);for(let s=0;s<n;s++){let r=e[s];t.setXYZ(s,r.x,r.y,r.z||0)}e.length>t.count&&console.warn("THREE.BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry."),t.needsUpdate=!0}return this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new Ht);let e=this.attributes.position,t=this.morphAttributes.position;if(e&&e.isGLBufferAttribute){console.error("THREE.BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.",this),this.boundingBox.set(new L(-1/0,-1/0,-1/0),new L(1/0,1/0,1/0));return}if(e!==void 0){if(this.boundingBox.setFromBufferAttribute(e),t)for(let n=0,s=t.length;n<s;n++){let r=t[n];Yt.setFromBufferAttribute(r),this.morphTargetsRelative?(Tt.addVectors(this.boundingBox.min,Yt.min),this.boundingBox.expandByPoint(Tt),Tt.addVectors(this.boundingBox.max,Yt.max),this.boundingBox.expandByPoint(Tt)):(this.boundingBox.expandByPoint(Yt.min),this.boundingBox.expandByPoint(Yt.max))}}else this.boundingBox.makeEmpty();(isNaN(this.boundingBox.min.x)||isNaN(this.boundingBox.min.y)||isNaN(this.boundingBox.min.z))&&console.error('THREE.BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.',this)}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new gn);let e=this.attributes.position,t=this.morphAttributes.position;if(e&&e.isGLBufferAttribute){console.error("THREE.BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.",this),this.boundingSphere.set(new L,1/0);return}if(e){let n=this.boundingSphere.center;if(Yt.setFromBufferAttribute(e),t)for(let r=0,a=t.length;r<a;r++){let o=t[r];Cs.setFromBufferAttribute(o),this.morphTargetsRelative?(Tt.addVectors(Yt.min,Cs.min),Yt.expandByPoint(Tt),Tt.addVectors(Yt.max,Cs.max),Yt.expandByPoint(Tt)):(Yt.expandByPoint(Cs.min),Yt.expandByPoint(Cs.max))}Yt.getCenter(n);let s=0;for(let r=0,a=e.count;r<a;r++)Tt.fromBufferAttribute(e,r),s=Math.max(s,n.distanceToSquared(Tt));if(t)for(let r=0,a=t.length;r<a;r++){let o=t[r],l=this.morphTargetsRelative;for(let c=0,u=o.count;c<u;c++)Tt.fromBufferAttribute(o,c),l&&(Xi.fromBufferAttribute(e,c),Tt.add(Xi)),s=Math.max(s,n.distanceToSquared(Tt))}this.boundingSphere.radius=Math.sqrt(s),isNaN(this.boundingSphere.radius)&&console.error('THREE.BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',this)}}computeTangents(){let e=this.index,t=this.attributes;if(e===null||t.position===void 0||t.normal===void 0||t.uv===void 0){console.error("THREE.BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");return}let n=t.position,s=t.normal,r=t.uv;this.hasAttribute("tangent")===!1&&this.setAttribute("tangent",new je(new Float32Array(4*n.count),4));let a=this.getAttribute("tangent"),o=[],l=[];for(let P=0;P<n.count;P++)o[P]=new L,l[P]=new L;let c=new L,u=new L,h=new L,f=new xe,d=new xe,g=new xe,b=new L,m=new L;function p(P,w,M){c.fromBufferAttribute(n,P),u.fromBufferAttribute(n,w),h.fromBufferAttribute(n,M),f.fromBufferAttribute(r,P),d.fromBufferAttribute(r,w),g.fromBufferAttribute(r,M),u.sub(c),h.sub(c),d.sub(f),g.sub(f);let C=1/(d.x*g.y-g.x*d.y);isFinite(C)&&(b.copy(u).multiplyScalar(g.y).addScaledVector(h,-d.y).multiplyScalar(C),m.copy(h).multiplyScalar(d.x).addScaledVector(u,-g.x).multiplyScalar(C),o[P].add(b),o[w].add(b),o[M].add(b),l[P].add(m),l[w].add(m),l[M].add(m))}let _=this.groups;_.length===0&&(_=[{start:0,count:e.count}]);for(let P=0,w=_.length;P<w;++P){let M=_[P],C=M.start,U=M.count;for(let k=C,N=C+U;k<N;k+=3)p(e.getX(k+0),e.getX(k+1),e.getX(k+2))}let x=new L,v=new L,S=new L,A=new L;function R(P){S.fromBufferAttribute(s,P),A.copy(S);let w=o[P];x.copy(w),x.sub(S.multiplyScalar(S.dot(w))).normalize(),v.crossVectors(A,w);let C=v.dot(l[P])<0?-1:1;a.setXYZW(P,x.x,x.y,x.z,C)}for(let P=0,w=_.length;P<w;++P){let M=_[P],C=M.start,U=M.count;for(let k=C,N=C+U;k<N;k+=3)R(e.getX(k+0)),R(e.getX(k+1)),R(e.getX(k+2))}}computeVertexNormals(){let e=this.index,t=this.getAttribute("position");if(t!==void 0){let n=this.getAttribute("normal");if(n===void 0)n=new je(new Float32Array(t.count*3),3),this.setAttribute("normal",n);else for(let f=0,d=n.count;f<d;f++)n.setXYZ(f,0,0,0);let s=new L,r=new L,a=new L,o=new L,l=new L,c=new L,u=new L,h=new L;if(e)for(let f=0,d=e.count;f<d;f+=3){let g=e.getX(f+0),b=e.getX(f+1),m=e.getX(f+2);s.fromBufferAttribute(t,g),r.fromBufferAttribute(t,b),a.fromBufferAttribute(t,m),u.subVectors(a,r),h.subVectors(s,r),u.cross(h),o.fromBufferAttribute(n,g),l.fromBufferAttribute(n,b),c.fromBufferAttribute(n,m),o.add(u),l.add(u),c.add(u),n.setXYZ(g,o.x,o.y,o.z),n.setXYZ(b,l.x,l.y,l.z),n.setXYZ(m,c.x,c.y,c.z)}else for(let f=0,d=t.count;f<d;f+=3)s.fromBufferAttribute(t,f+0),r.fromBufferAttribute(t,f+1),a.fromBufferAttribute(t,f+2),u.subVectors(a,r),h.subVectors(s,r),u.cross(h),n.setXYZ(f+0,u.x,u.y,u.z),n.setXYZ(f+1,u.x,u.y,u.z),n.setXYZ(f+2,u.x,u.y,u.z);this.normalizeNormals(),n.needsUpdate=!0}}normalizeNormals(){let e=this.attributes.normal;for(let t=0,n=e.count;t<n;t++)Tt.fromBufferAttribute(e,t),Tt.normalize(),e.setXYZ(t,Tt.x,Tt.y,Tt.z)}toNonIndexed(){function e(o,l){let c=o.array,u=o.itemSize,h=o.normalized,f=new c.constructor(l.length*u),d=0,g=0;for(let b=0,m=l.length;b<m;b++){o.isInterleavedBufferAttribute?d=l[b]*o.data.stride+o.offset:d=l[b]*u;for(let p=0;p<u;p++)f[g++]=c[d++]}return new je(f,u,h)}if(this.index===null)return console.warn("THREE.BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."),this;let t=new i,n=this.index.array,s=this.attributes;for(let o in s){let l=s[o],c=e(l,n);t.setAttribute(o,c)}let r=this.morphAttributes;for(let o in r){let l=[],c=r[o];for(let u=0,h=c.length;u<h;u++){let f=c[u],d=e(f,n);l.push(d)}t.morphAttributes[o]=l}t.morphTargetsRelative=this.morphTargetsRelative;let a=this.groups;for(let o=0,l=a.length;o<l;o++){let c=a[o];t.addGroup(c.start,c.count,c.materialIndex)}return t}toJSON(){let e={metadata:{version:4.7,type:"BufferGeometry",generator:"BufferGeometry.toJSON"}};if(e.uuid=this.uuid,e.type=this.type,this.name!==""&&(e.name=this.name),Object.keys(this.userData).length>0&&(e.userData=this.userData),this.parameters!==void 0){let l=this.parameters;for(let c in l)l[c]!==void 0&&(e[c]=l[c]);return e}e.data={attributes:{}};let t=this.index;t!==null&&(e.data.index={type:t.array.constructor.name,array:Array.prototype.slice.call(t.array)});let n=this.attributes;for(let l in n){let c=n[l];e.data.attributes[l]=c.toJSON(e.data)}let s={},r=!1;for(let l in this.morphAttributes){let c=this.morphAttributes[l],u=[];for(let h=0,f=c.length;h<f;h++){let d=c[h];u.push(d.toJSON(e.data))}u.length>0&&(s[l]=u,r=!0)}r&&(e.data.morphAttributes=s,e.data.morphTargetsRelative=this.morphTargetsRelative);let a=this.groups;a.length>0&&(e.data.groups=JSON.parse(JSON.stringify(a)));let o=this.boundingSphere;return o!==null&&(e.data.boundingSphere=o.toJSON()),e}clone(){return new this.constructor().copy(this)}copy(e){this.index=null,this.attributes={},this.morphAttributes={},this.groups=[],this.boundingBox=null,this.boundingSphere=null;let t={};this.name=e.name;let n=e.index;n!==null&&this.setIndex(n.clone());let s=e.attributes;for(let c in s){let u=s[c];this.setAttribute(c,u.clone(t))}let r=e.morphAttributes;for(let c in r){let u=[],h=r[c];for(let f=0,d=h.length;f<d;f++)u.push(h[f].clone(t));this.morphAttributes[c]=u}this.morphTargetsRelative=e.morphTargetsRelative;let a=e.groups;for(let c=0,u=a.length;c<u;c++){let h=a[c];this.addGroup(h.start,h.count,h.materialIndex)}let o=e.boundingBox;o!==null&&(this.boundingBox=o.clone());let l=e.boundingSphere;return l!==null&&(this.boundingSphere=l.clone()),this.drawRange.start=e.drawRange.start,this.drawRange.count=e.drawRange.count,this.userData=e.userData,this}dispose(){this.dispatchEvent({type:"dispose"})}},zc=new Oe,vi=new wi,Dr=new gn,Oc=new L,Lr=new L,Fr=new L,Ur=new L,il=new L,Nr=new L,kc=new L,zr=new L,Ye=class extends Ut{constructor(e=new ht,t=new Hn){super(),this.isMesh=!0,this.type="Mesh",this.geometry=e,this.material=t,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.count=1,this.updateMorphTargets()}copy(e,t){return super.copy(e,t),e.morphTargetInfluences!==void 0&&(this.morphTargetInfluences=e.morphTargetInfluences.slice()),e.morphTargetDictionary!==void 0&&(this.morphTargetDictionary=Object.assign({},e.morphTargetDictionary)),this.material=Array.isArray(e.material)?e.material.slice():e.material,this.geometry=e.geometry,this}updateMorphTargets(){let t=this.geometry.morphAttributes,n=Object.keys(t);if(n.length>0){let s=t[n[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,a=s.length;r<a;r++){let o=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[o]=r}}}}getVertexPosition(e,t){let n=this.geometry,s=n.attributes.position,r=n.morphAttributes.position,a=n.morphTargetsRelative;t.fromBufferAttribute(s,e);let o=this.morphTargetInfluences;if(r&&o){Nr.set(0,0,0);for(let l=0,c=r.length;l<c;l++){let u=o[l],h=r[l];u!==0&&(il.fromBufferAttribute(h,e),a?Nr.addScaledVector(il,u):Nr.addScaledVector(il.sub(t),u))}t.add(Nr)}return t}raycast(e,t){let n=this.geometry,s=this.material,r=this.matrixWorld;s!==void 0&&(n.boundingSphere===null&&n.computeBoundingSphere(),Dr.copy(n.boundingSphere),Dr.applyMatrix4(r),vi.copy(e.ray).recast(e.near),!(Dr.containsPoint(vi.origin)===!1&&(vi.intersectSphere(Dr,Oc)===null||vi.origin.distanceToSquared(Oc)>(e.far-e.near)**2))&&(zc.copy(r).invert(),vi.copy(e.ray).applyMatrix4(zc),!(n.boundingBox!==null&&vi.intersectsBox(n.boundingBox)===!1)&&this._computeIntersections(e,t,vi)))}_computeIntersections(e,t,n){let s,r=this.geometry,a=this.material,o=r.index,l=r.attributes.position,c=r.attributes.uv,u=r.attributes.uv1,h=r.attributes.normal,f=r.groups,d=r.drawRange;if(o!==null)if(Array.isArray(a))for(let g=0,b=f.length;g<b;g++){let m=f[g],p=a[m.materialIndex],_=Math.max(m.start,d.start),x=Math.min(o.count,Math.min(m.start+m.count,d.start+d.count));for(let v=_,S=x;v<S;v+=3){let A=o.getX(v),R=o.getX(v+1),P=o.getX(v+2);s=Or(this,p,e,n,c,u,h,A,R,P),s&&(s.faceIndex=Math.floor(v/3),s.face.materialIndex=m.materialIndex,t.push(s))}}else{let g=Math.max(0,d.start),b=Math.min(o.count,d.start+d.count);for(let m=g,p=b;m<p;m+=3){let _=o.getX(m),x=o.getX(m+1),v=o.getX(m+2);s=Or(this,a,e,n,c,u,h,_,x,v),s&&(s.faceIndex=Math.floor(m/3),t.push(s))}}else if(l!==void 0)if(Array.isArray(a))for(let g=0,b=f.length;g<b;g++){let m=f[g],p=a[m.materialIndex],_=Math.max(m.start,d.start),x=Math.min(l.count,Math.min(m.start+m.count,d.start+d.count));for(let v=_,S=x;v<S;v+=3){let A=v,R=v+1,P=v+2;s=Or(this,p,e,n,c,u,h,A,R,P),s&&(s.faceIndex=Math.floor(v/3),s.face.materialIndex=m.materialIndex,t.push(s))}}else{let g=Math.max(0,d.start),b=Math.min(l.count,d.start+d.count);for(let m=g,p=b;m<p;m+=3){let _=m,x=m+1,v=m+2;s=Or(this,a,e,n,c,u,h,_,x,v),s&&(s.faceIndex=Math.floor(m/3),t.push(s))}}}};function Vf(i,e,t,n,s,r,a,o){let l;if(e.side===It?l=n.intersectTriangle(a,r,s,!0,o):l=n.intersectTriangle(s,r,a,e.side===pn,o),l===null)return null;zr.copy(o),zr.applyMatrix4(i.matrixWorld);let c=t.ray.origin.distanceTo(zr);return c<t.near||c>t.far?null:{distance:c,point:zr.clone(),object:i}}function Or(i,e,t,n,s,r,a,o,l,c){i.getVertexPosition(o,Lr),i.getVertexPosition(l,Fr),i.getVertexPosition(c,Ur);let u=Vf(i,e,t,n,Lr,Fr,Ur,kc);if(u){let h=new L;An.getBarycoord(kc,Lr,Fr,Ur,h),s&&(u.uv=An.getInterpolatedAttribute(s,o,l,c,h,new xe)),r&&(u.uv1=An.getInterpolatedAttribute(r,o,l,c,h,new xe)),a&&(u.normal=An.getInterpolatedAttribute(a,o,l,c,h,new L),u.normal.dot(n.direction)>0&&u.normal.multiplyScalar(-1));let f={a:o,b:l,c,normal:new L,materialIndex:0};An.getNormal(Lr,Fr,Ur,f.normal),u.face=f,u.barycoord=h}return u}var ss=class i extends ht{constructor(e=1,t=1,n=1,s=1,r=1,a=1){super(),this.type="BoxGeometry",this.parameters={width:e,height:t,depth:n,widthSegments:s,heightSegments:r,depthSegments:a};let o=this;s=Math.floor(s),r=Math.floor(r),a=Math.floor(a);let l=[],c=[],u=[],h=[],f=0,d=0;g("z","y","x",-1,-1,n,t,e,a,r,0),g("z","y","x",1,-1,n,t,-e,a,r,1),g("x","z","y",1,1,e,n,t,s,a,2),g("x","z","y",1,-1,e,n,-t,s,a,3),g("x","y","z",1,-1,e,t,n,s,r,4),g("x","y","z",-1,-1,e,t,-n,s,r,5),this.setIndex(l),this.setAttribute("position",new wt(c,3)),this.setAttribute("normal",new wt(u,3)),this.setAttribute("uv",new wt(h,2));function g(b,m,p,_,x,v,S,A,R,P,w){let M=v/R,C=S/P,U=v/2,k=S/2,N=A/2,W=R+1,D=P+1,Y=0,V=0,Z=new L;for(let ie=0;ie<D;ie++){let re=ie*C-k;for(let Re=0;Re<W;Re++){let Xe=Re*M-U;Z[b]=Xe*_,Z[m]=re*x,Z[p]=N,c.push(Z.x,Z.y,Z.z),Z[b]=0,Z[m]=0,Z[p]=A>0?1:-1,u.push(Z.x,Z.y,Z.z),h.push(Re/R),h.push(1-ie/P),Y+=1}}for(let ie=0;ie<P;ie++)for(let re=0;re<R;re++){let Re=f+re+W*ie,Xe=f+re+W*(ie+1),et=f+(re+1)+W*(ie+1),Ve=f+(re+1)+W*ie;l.push(Re,Xe,Ve),l.push(Xe,et,Ve),V+=6}o.addGroup(d,V,w),d+=V,f+=Y}}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.width,e.height,e.depth,e.widthSegments,e.heightSegments,e.depthSegments)}};function Ci(i){let e={};for(let t in i){e[t]={};for(let n in i[t]){let s=i[t][n];s&&(s.isColor||s.isMatrix3||s.isMatrix4||s.isVector2||s.isVector3||s.isVector4||s.isTexture||s.isQuaternion)?s.isRenderTargetTexture?(console.warn("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."),e[t][n]=null):e[t][n]=s.clone():Array.isArray(s)?e[t][n]=s.slice():e[t][n]=s}}return e}function Nt(i){let e={};for(let t=0;t<i.length;t++){let n=Ci(i[t]);for(let s in n)e[s]=n[s]}return e}function Gf(i){let e=[];for(let t=0;t<i.length;t++)e.push(i[t].clone());return e}function Ll(i){let e=i.getRenderTarget();return e===null?i.outputColorSpace:e.isXRRenderTarget===!0?e.texture.colorSpace:Ke.workingColorSpace}var mo={clone:Ci,merge:Nt},Hf=`void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,Wf=`void main() {
	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );
}`,at=class extends Si{constructor(e){super(),this.isShaderMaterial=!0,this.type="ShaderMaterial",this.defines={},this.uniforms={},this.uniformsGroups=[],this.vertexShader=Hf,this.fragmentShader=Wf,this.linewidth=1,this.wireframe=!1,this.wireframeLinewidth=1,this.fog=!1,this.lights=!1,this.clipping=!1,this.forceSinglePass=!0,this.extensions={clipCullDistance:!1,multiDraw:!1},this.defaultAttributeValues={color:[1,1,1],uv:[0,0],uv1:[0,0]},this.index0AttributeName=void 0,this.uniformsNeedUpdate=!1,this.glslVersion=null,e!==void 0&&this.setValues(e)}copy(e){return super.copy(e),this.fragmentShader=e.fragmentShader,this.vertexShader=e.vertexShader,this.uniforms=Ci(e.uniforms),this.uniformsGroups=Gf(e.uniformsGroups),this.defines=Object.assign({},e.defines),this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this.fog=e.fog,this.lights=e.lights,this.clipping=e.clipping,this.extensions=Object.assign({},e.extensions),this.glslVersion=e.glslVersion,this}toJSON(e){let t=super.toJSON(e);t.glslVersion=this.glslVersion,t.uniforms={};for(let s in this.uniforms){let a=this.uniforms[s].value;a&&a.isTexture?t.uniforms[s]={type:"t",value:a.toJSON(e).uuid}:a&&a.isColor?t.uniforms[s]={type:"c",value:a.getHex()}:a&&a.isVector2?t.uniforms[s]={type:"v2",value:a.toArray()}:a&&a.isVector3?t.uniforms[s]={type:"v3",value:a.toArray()}:a&&a.isVector4?t.uniforms[s]={type:"v4",value:a.toArray()}:a&&a.isMatrix3?t.uniforms[s]={type:"m3",value:a.toArray()}:a&&a.isMatrix4?t.uniforms[s]={type:"m4",value:a.toArray()}:t.uniforms[s]={value:a}}Object.keys(this.defines).length>0&&(t.defines=this.defines),t.vertexShader=this.vertexShader,t.fragmentShader=this.fragmentShader,t.lights=this.lights,t.clipping=this.clipping;let n={};for(let s in this.extensions)this.extensions[s]===!0&&(n[s]=!0);return Object.keys(n).length>0&&(t.extensions=n),t}},Vs=class extends Ut{constructor(){super(),this.isCamera=!0,this.type="Camera",this.matrixWorldInverse=new Oe,this.projectionMatrix=new Oe,this.projectionMatrixInverse=new Oe,this.coordinateSystem=dn,this._reversedDepth=!1}get reversedDepth(){return this._reversedDepth}copy(e,t){return super.copy(e,t),this.matrixWorldInverse.copy(e.matrixWorldInverse),this.projectionMatrix.copy(e.projectionMatrix),this.projectionMatrixInverse.copy(e.projectionMatrixInverse),this.coordinateSystem=e.coordinateSystem,this}getWorldDirection(e){return super.getWorldDirection(e).negate()}updateMatrixWorld(e){super.updateMatrixWorld(e),this.matrixWorldInverse.copy(this.matrixWorld).invert()}updateWorldMatrix(e,t){super.updateWorldMatrix(e,t),this.matrixWorldInverse.copy(this.matrixWorld).invert()}clone(){return new this.constructor().copy(this)}},ii=new L,Bc=new xe,Vc=new xe,_t=class extends Vs{constructor(e=50,t=1,n=.1,s=2e3){super(),this.isPerspectiveCamera=!0,this.type="PerspectiveCamera",this.fov=e,this.zoom=1,this.near=n,this.far=s,this.focus=10,this.aspect=t,this.view=null,this.filmGauge=35,this.filmOffset=0,this.updateProjectionMatrix()}copy(e,t){return super.copy(e,t),this.fov=e.fov,this.zoom=e.zoom,this.near=e.near,this.far=e.far,this.focus=e.focus,this.aspect=e.aspect,this.view=e.view===null?null:Object.assign({},e.view),this.filmGauge=e.filmGauge,this.filmOffset=e.filmOffset,this}setFocalLength(e){let t=.5*this.getFilmHeight()/e;this.fov=$r*2*Math.atan(t),this.updateProjectionMatrix()}getFocalLength(){let e=Math.tan(No*.5*this.fov);return .5*this.getFilmHeight()/e}getEffectiveFOV(){return $r*2*Math.atan(Math.tan(No*.5*this.fov)/this.zoom)}getFilmWidth(){return this.filmGauge*Math.min(this.aspect,1)}getFilmHeight(){return this.filmGauge/Math.max(this.aspect,1)}getViewBounds(e,t,n){ii.set(-1,-1,.5).applyMatrix4(this.projectionMatrixInverse),t.set(ii.x,ii.y).multiplyScalar(-e/ii.z),ii.set(1,1,.5).applyMatrix4(this.projectionMatrixInverse),n.set(ii.x,ii.y).multiplyScalar(-e/ii.z)}getViewSize(e,t){return this.getViewBounds(e,Bc,Vc),t.subVectors(Vc,Bc)}setViewOffset(e,t,n,s,r,a){this.aspect=e/t,this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=e,this.view.fullHeight=t,this.view.offsetX=n,this.view.offsetY=s,this.view.width=r,this.view.height=a,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let e=this.near,t=e*Math.tan(No*.5*this.fov)/this.zoom,n=2*t,s=this.aspect*n,r=-.5*s,a=this.view;if(this.view!==null&&this.view.enabled){let l=a.fullWidth,c=a.fullHeight;r+=a.offsetX*s/l,t-=a.offsetY*n/c,s*=a.width/l,n*=a.height/c}let o=this.filmOffset;o!==0&&(r+=e*o/this.getFilmWidth()),this.projectionMatrix.makePerspective(r,r+s,t,t-n,e,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(e){let t=super.toJSON(e);return t.object.fov=this.fov,t.object.zoom=this.zoom,t.object.near=this.near,t.object.far=this.far,t.object.focus=this.focus,t.object.aspect=this.aspect,this.view!==null&&(t.object.view=Object.assign({},this.view)),t.object.filmGauge=this.filmGauge,t.object.filmOffset=this.filmOffset,t}},ji=-90,Yi=1,na=class extends Ut{constructor(e,t,n){super(),this.type="CubeCamera",this.renderTarget=n,this.coordinateSystem=null,this.activeMipmapLevel=0;let s=new _t(ji,Yi,e,t);s.layers=this.layers,this.add(s);let r=new _t(ji,Yi,e,t);r.layers=this.layers,this.add(r);let a=new _t(ji,Yi,e,t);a.layers=this.layers,this.add(a);let o=new _t(ji,Yi,e,t);o.layers=this.layers,this.add(o);let l=new _t(ji,Yi,e,t);l.layers=this.layers,this.add(l);let c=new _t(ji,Yi,e,t);c.layers=this.layers,this.add(c)}updateCoordinateSystem(){let e=this.coordinateSystem,t=this.children.concat(),[n,s,r,a,o,l]=t;for(let c of t)this.remove(c);if(e===dn)n.up.set(0,1,0),n.lookAt(1,0,0),s.up.set(0,1,0),s.lookAt(-1,0,0),r.up.set(0,0,-1),r.lookAt(0,1,0),a.up.set(0,0,1),a.lookAt(0,-1,0),o.up.set(0,1,0),o.lookAt(0,0,1),l.up.set(0,1,0),l.lookAt(0,0,-1);else if(e===zs)n.up.set(0,-1,0),n.lookAt(-1,0,0),s.up.set(0,-1,0),s.lookAt(1,0,0),r.up.set(0,0,1),r.lookAt(0,1,0),a.up.set(0,0,-1),a.lookAt(0,-1,0),o.up.set(0,-1,0),o.lookAt(0,0,1),l.up.set(0,-1,0),l.lookAt(0,0,-1);else throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: "+e);for(let c of t)this.add(c),c.updateMatrixWorld()}update(e,t){this.parent===null&&this.updateMatrixWorld();let{renderTarget:n,activeMipmapLevel:s}=this;this.coordinateSystem!==e.coordinateSystem&&(this.coordinateSystem=e.coordinateSystem,this.updateCoordinateSystem());let[r,a,o,l,c,u]=this.children,h=e.getRenderTarget(),f=e.getActiveCubeFace(),d=e.getActiveMipmapLevel(),g=e.xr.enabled;e.xr.enabled=!1;let b=n.texture.generateMipmaps;n.texture.generateMipmaps=!1,e.setRenderTarget(n,0,s),e.render(t,r),e.setRenderTarget(n,1,s),e.render(t,a),e.setRenderTarget(n,2,s),e.render(t,o),e.setRenderTarget(n,3,s),e.render(t,l),e.setRenderTarget(n,4,s),e.render(t,c),n.texture.generateMipmaps=b,e.setRenderTarget(n,5,s),e.render(t,u),e.setRenderTarget(h,f,d),e.xr.enabled=g,n.texture.needsPMREMUpdate=!0}},Gs=class extends Bt{constructor(e=[],t=Ti,n,s,r,a,o,l,c,u){super(e,t,n,s,r,a,o,l,c,u),this.isCubeTexture=!0,this.flipY=!1}get images(){return this.image}set images(e){this.image=e}},ia=class extends rn{constructor(e=1,t={}){super(e,e,t),this.isWebGLCubeRenderTarget=!0;let n={width:e,height:e,depth:1},s=[n,n,n,n,n,n];this.texture=new Gs(s),this._setTextureOptions(t),this.texture.isRenderTargetTexture=!0}fromEquirectangularTexture(e,t){this.texture.type=t.type,this.texture.colorSpace=t.colorSpace,this.texture.generateMipmaps=t.generateMipmaps,this.texture.minFilter=t.minFilter,this.texture.magFilter=t.magFilter;let n={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},s=new ss(5,5,5),r=new at({name:"CubemapFromEquirect",uniforms:Ci(n.uniforms),vertexShader:n.vertexShader,fragmentShader:n.fragmentShader,side:It,blending:qn});r.uniforms.tEquirect.value=t;let a=new Ye(s,r),o=t.minFilter;return t.minFilter===ci&&(t.minFilter=Jt),new na(1,10,this).update(e,a),t.minFilter=o,a.geometry.dispose(),a.material.dispose(),this}clear(e,t=!0,n=!0,s=!0){let r=e.getRenderTarget();for(let a=0;a<6;a++)e.setRenderTarget(this,a),e.clear(t,n,s);e.setRenderTarget(r)}},Pt=class extends Ut{constructor(){super(),this.isGroup=!0,this.type="Group"}},qf={type:"move"},rs=class{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new Pt,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new Pt,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new L,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new L),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new Pt,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new L,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new L),this._grip}dispatchEvent(e){return this._targetRay!==null&&this._targetRay.dispatchEvent(e),this._grip!==null&&this._grip.dispatchEvent(e),this._hand!==null&&this._hand.dispatchEvent(e),this}connect(e){if(e&&e.hand){let t=this._hand;if(t)for(let n of e.hand.values())this._getHandJoint(t,n)}return this.dispatchEvent({type:"connected",data:e}),this}disconnect(e){return this.dispatchEvent({type:"disconnected",data:e}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(e,t,n){let s=null,r=null,a=null,o=this._targetRay,l=this._grip,c=this._hand;if(e&&t.session.visibilityState!=="visible-blurred"){if(c&&e.hand){a=!0;for(let b of e.hand.values()){let m=t.getJointPose(b,n),p=this._getHandJoint(c,b);m!==null&&(p.matrix.fromArray(m.transform.matrix),p.matrix.decompose(p.position,p.rotation,p.scale),p.matrixWorldNeedsUpdate=!0,p.jointRadius=m.radius),p.visible=m!==null}let u=c.joints["index-finger-tip"],h=c.joints["thumb-tip"],f=u.position.distanceTo(h.position),d=.02,g=.005;c.inputState.pinching&&f>d+g?(c.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:e.handedness,target:this})):!c.inputState.pinching&&f<=d-g&&(c.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:e.handedness,target:this}))}else l!==null&&e.gripSpace&&(r=t.getPose(e.gripSpace,n),r!==null&&(l.matrix.fromArray(r.transform.matrix),l.matrix.decompose(l.position,l.rotation,l.scale),l.matrixWorldNeedsUpdate=!0,r.linearVelocity?(l.hasLinearVelocity=!0,l.linearVelocity.copy(r.linearVelocity)):l.hasLinearVelocity=!1,r.angularVelocity?(l.hasAngularVelocity=!0,l.angularVelocity.copy(r.angularVelocity)):l.hasAngularVelocity=!1));o!==null&&(s=t.getPose(e.targetRaySpace,n),s===null&&r!==null&&(s=r),s!==null&&(o.matrix.fromArray(s.transform.matrix),o.matrix.decompose(o.position,o.rotation,o.scale),o.matrixWorldNeedsUpdate=!0,s.linearVelocity?(o.hasLinearVelocity=!0,o.linearVelocity.copy(s.linearVelocity)):o.hasLinearVelocity=!1,s.angularVelocity?(o.hasAngularVelocity=!0,o.angularVelocity.copy(s.angularVelocity)):o.hasAngularVelocity=!1,this.dispatchEvent(qf)))}return o!==null&&(o.visible=s!==null),l!==null&&(l.visible=r!==null),c!==null&&(c.visible=a!==null),this}_getHandJoint(e,t){if(e.joints[t.jointName]===void 0){let n=new Pt;n.matrixAutoUpdate=!1,n.visible=!1,e.joints[t.jointName]=n,e.add(n)}return e.joints[t.jointName]}};var Hs=class extends Ut{constructor(){super(),this.isScene=!0,this.type="Scene",this.background=null,this.environment=null,this.fog=null,this.backgroundBlurriness=0,this.backgroundIntensity=1,this.backgroundRotation=new Tn,this.environmentIntensity=1,this.environmentRotation=new Tn,this.overrideMaterial=null,typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}copy(e,t){return super.copy(e,t),e.background!==null&&(this.background=e.background.clone()),e.environment!==null&&(this.environment=e.environment.clone()),e.fog!==null&&(this.fog=e.fog.clone()),this.backgroundBlurriness=e.backgroundBlurriness,this.backgroundIntensity=e.backgroundIntensity,this.backgroundRotation.copy(e.backgroundRotation),this.environmentIntensity=e.environmentIntensity,this.environmentRotation.copy(e.environmentRotation),e.overrideMaterial!==null&&(this.overrideMaterial=e.overrideMaterial.clone()),this.matrixAutoUpdate=e.matrixAutoUpdate,this}toJSON(e){let t=super.toJSON(e);return this.fog!==null&&(t.object.fog=this.fog.toJSON()),this.backgroundBlurriness>0&&(t.object.backgroundBlurriness=this.backgroundBlurriness),this.backgroundIntensity!==1&&(t.object.backgroundIntensity=this.backgroundIntensity),t.object.backgroundRotation=this.backgroundRotation.toArray(),this.environmentIntensity!==1&&(t.object.environmentIntensity=this.environmentIntensity),t.object.environmentRotation=this.environmentRotation.toArray(),t}},ai=class{constructor(e,t){this.isInterleavedBuffer=!0,this.array=e,this.stride=t,this.count=e!==void 0?e.length/t:0,this.usage=Zr,this.updateRanges=[],this.version=0,this.uuid=On()}onUploadCallback(){}set needsUpdate(e){e===!0&&this.version++}setUsage(e){return this.usage=e,this}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}copy(e){return this.array=new e.array.constructor(e.array),this.count=e.count,this.stride=e.stride,this.usage=e.usage,this}copyAt(e,t,n){e*=this.stride,n*=t.stride;for(let s=0,r=this.stride;s<r;s++)this.array[e+s]=t.array[n+s];return this}set(e,t=0){return this.array.set(e,t),this}clone(e){e.arrayBuffers===void 0&&(e.arrayBuffers={}),this.array.buffer._uuid===void 0&&(this.array.buffer._uuid=On()),e.arrayBuffers[this.array.buffer._uuid]===void 0&&(e.arrayBuffers[this.array.buffer._uuid]=this.array.slice(0).buffer);let t=new this.array.constructor(e.arrayBuffers[this.array.buffer._uuid]),n=new this.constructor(t,this.stride);return n.setUsage(this.usage),n}onUpload(e){return this.onUploadCallback=e,this}toJSON(e){return e.arrayBuffers===void 0&&(e.arrayBuffers={}),this.array.buffer._uuid===void 0&&(this.array.buffer._uuid=On()),e.arrayBuffers[this.array.buffer._uuid]===void 0&&(e.arrayBuffers[this.array.buffer._uuid]=Array.from(new Uint32Array(this.array.buffer))),{uuid:this.uuid,buffer:this.array.buffer._uuid,type:this.array.constructor.name,stride:this.stride}}},kt=new L,bn=class i{constructor(e,t,n,s=!1){this.isInterleavedBufferAttribute=!0,this.name="",this.data=e,this.itemSize=t,this.offset=n,this.normalized=s}get count(){return this.data.count}get array(){return this.data.array}set needsUpdate(e){this.data.needsUpdate=e}applyMatrix4(e){for(let t=0,n=this.data.count;t<n;t++)kt.fromBufferAttribute(this,t),kt.applyMatrix4(e),this.setXYZ(t,kt.x,kt.y,kt.z);return this}applyNormalMatrix(e){for(let t=0,n=this.count;t<n;t++)kt.fromBufferAttribute(this,t),kt.applyNormalMatrix(e),this.setXYZ(t,kt.x,kt.y,kt.z);return this}transformDirection(e){for(let t=0,n=this.count;t<n;t++)kt.fromBufferAttribute(this,t),kt.transformDirection(e),this.setXYZ(t,kt.x,kt.y,kt.z);return this}getComponent(e,t){let n=this.array[e*this.data.stride+this.offset+t];return this.normalized&&(n=En(n,this.array)),n}setComponent(e,t,n){return this.normalized&&(n=it(n,this.array)),this.data.array[e*this.data.stride+this.offset+t]=n,this}setX(e,t){return this.normalized&&(t=it(t,this.array)),this.data.array[e*this.data.stride+this.offset]=t,this}setY(e,t){return this.normalized&&(t=it(t,this.array)),this.data.array[e*this.data.stride+this.offset+1]=t,this}setZ(e,t){return this.normalized&&(t=it(t,this.array)),this.data.array[e*this.data.stride+this.offset+2]=t,this}setW(e,t){return this.normalized&&(t=it(t,this.array)),this.data.array[e*this.data.stride+this.offset+3]=t,this}getX(e){let t=this.data.array[e*this.data.stride+this.offset];return this.normalized&&(t=En(t,this.array)),t}getY(e){let t=this.data.array[e*this.data.stride+this.offset+1];return this.normalized&&(t=En(t,this.array)),t}getZ(e){let t=this.data.array[e*this.data.stride+this.offset+2];return this.normalized&&(t=En(t,this.array)),t}getW(e){let t=this.data.array[e*this.data.stride+this.offset+3];return this.normalized&&(t=En(t,this.array)),t}setXY(e,t,n){return e=e*this.data.stride+this.offset,this.normalized&&(t=it(t,this.array),n=it(n,this.array)),this.data.array[e+0]=t,this.data.array[e+1]=n,this}setXYZ(e,t,n,s){return e=e*this.data.stride+this.offset,this.normalized&&(t=it(t,this.array),n=it(n,this.array),s=it(s,this.array)),this.data.array[e+0]=t,this.data.array[e+1]=n,this.data.array[e+2]=s,this}setXYZW(e,t,n,s,r){return e=e*this.data.stride+this.offset,this.normalized&&(t=it(t,this.array),n=it(n,this.array),s=it(s,this.array),r=it(r,this.array)),this.data.array[e+0]=t,this.data.array[e+1]=n,this.data.array[e+2]=s,this.data.array[e+3]=r,this}clone(e){if(e===void 0){console.log("THREE.InterleavedBufferAttribute.clone(): Cloning an interleaved buffer attribute will de-interleave buffer data.");let t=[];for(let n=0;n<this.count;n++){let s=n*this.data.stride+this.offset;for(let r=0;r<this.itemSize;r++)t.push(this.data.array[s+r])}return new je(new this.array.constructor(t),this.itemSize,this.normalized)}else return e.interleavedBuffers===void 0&&(e.interleavedBuffers={}),e.interleavedBuffers[this.data.uuid]===void 0&&(e.interleavedBuffers[this.data.uuid]=this.data.clone(e)),new i(e.interleavedBuffers[this.data.uuid],this.itemSize,this.offset,this.normalized)}toJSON(e){if(e===void 0){console.log("THREE.InterleavedBufferAttribute.toJSON(): Serializing an interleaved buffer attribute will de-interleave buffer data.");let t=[];for(let n=0;n<this.count;n++){let s=n*this.data.stride+this.offset;for(let r=0;r<this.itemSize;r++)t.push(this.data.array[s+r])}return{itemSize:this.itemSize,type:this.array.constructor.name,array:t,normalized:this.normalized}}else return e.interleavedBuffers===void 0&&(e.interleavedBuffers={}),e.interleavedBuffers[this.data.uuid]===void 0&&(e.interleavedBuffers[this.data.uuid]=this.data.toJSON(e)),{isInterleavedBufferAttribute:!0,itemSize:this.itemSize,data:this.data.uuid,offset:this.offset,normalized:this.normalized}}};var as=class extends Bt{constructor(e=null,t=1,n=1,s,r,a,o,l,c=Gt,u=Gt,h,f){super(null,a,o,l,c,u,s,r,h,f),this.isDataTexture=!0,this.image={data:e,width:t,height:n},this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}};var Ws=class extends je{constructor(e,t,n,s=1){super(e,t,n),this.isInstancedBufferAttribute=!0,this.meshPerAttribute=s}copy(e){return super.copy(e),this.meshPerAttribute=e.meshPerAttribute,this}toJSON(){let e=super.toJSON();return e.meshPerAttribute=this.meshPerAttribute,e.isInstancedBufferAttribute=!0,e}},Ki=new Oe,Gc=new Oe,kr=[],Hc=new Ht,Xf=new Oe,Ps=new Ye,Is=new gn,Wn=class extends Ye{constructor(e,t,n){super(e,t),this.isInstancedMesh=!0,this.instanceMatrix=new Ws(new Float32Array(n*16),16),this.instanceColor=null,this.morphTexture=null,this.count=n,this.boundingBox=null,this.boundingSphere=null;for(let s=0;s<n;s++)this.setMatrixAt(s,Xf)}computeBoundingBox(){let e=this.geometry,t=this.count;this.boundingBox===null&&(this.boundingBox=new Ht),e.boundingBox===null&&e.computeBoundingBox(),this.boundingBox.makeEmpty();for(let n=0;n<t;n++)this.getMatrixAt(n,Ki),Hc.copy(e.boundingBox).applyMatrix4(Ki),this.boundingBox.union(Hc)}computeBoundingSphere(){let e=this.geometry,t=this.count;this.boundingSphere===null&&(this.boundingSphere=new gn),e.boundingSphere===null&&e.computeBoundingSphere(),this.boundingSphere.makeEmpty();for(let n=0;n<t;n++)this.getMatrixAt(n,Ki),Is.copy(e.boundingSphere).applyMatrix4(Ki),this.boundingSphere.union(Is)}copy(e,t){return super.copy(e,t),this.instanceMatrix.copy(e.instanceMatrix),e.morphTexture!==null&&(this.morphTexture=e.morphTexture.clone()),e.instanceColor!==null&&(this.instanceColor=e.instanceColor.clone()),this.count=e.count,e.boundingBox!==null&&(this.boundingBox=e.boundingBox.clone()),e.boundingSphere!==null&&(this.boundingSphere=e.boundingSphere.clone()),this}getColorAt(e,t){t.fromArray(this.instanceColor.array,e*3)}getMatrixAt(e,t){t.fromArray(this.instanceMatrix.array,e*16)}getMorphAt(e,t){let n=t.morphTargetInfluences,s=this.morphTexture.source.data.data,r=n.length+1,a=e*r+1;for(let o=0;o<n.length;o++)n[o]=s[a+o]}raycast(e,t){let n=this.matrixWorld,s=this.count;if(Ps.geometry=this.geometry,Ps.material=this.material,Ps.material!==void 0&&(this.boundingSphere===null&&this.computeBoundingSphere(),Is.copy(this.boundingSphere),Is.applyMatrix4(n),e.ray.intersectsSphere(Is)!==!1))for(let r=0;r<s;r++){this.getMatrixAt(r,Ki),Gc.multiplyMatrices(n,Ki),Ps.matrixWorld=Gc,Ps.raycast(e,kr);for(let a=0,o=kr.length;a<o;a++){let l=kr[a];l.instanceId=r,l.object=this,t.push(l)}kr.length=0}}setColorAt(e,t){this.instanceColor===null&&(this.instanceColor=new Ws(new Float32Array(this.instanceMatrix.count*3).fill(1),3)),t.toArray(this.instanceColor.array,e*3)}setMatrixAt(e,t){t.toArray(this.instanceMatrix.array,e*16)}setMorphAt(e,t){let n=t.morphTargetInfluences,s=n.length+1;this.morphTexture===null&&(this.morphTexture=new as(new Float32Array(s*this.count),s,this.count,ps,yn));let r=this.morphTexture.source.data.data,a=0;for(let c=0;c<n.length;c++)a+=n[c];let o=this.geometry.morphTargetsRelative?1:1-a,l=s*e;r[l]=o,r.set(n,l+1)}updateMorphTargets(){}dispose(){this.dispatchEvent({type:"dispose"}),this.morphTexture!==null&&(this.morphTexture.dispose(),this.morphTexture=null)}},sl=new L,jf=new L,Yf=new Ne,sn=class{constructor(e=new L(1,0,0),t=0){this.isPlane=!0,this.normal=e,this.constant=t}set(e,t){return this.normal.copy(e),this.constant=t,this}setComponents(e,t,n,s){return this.normal.set(e,t,n),this.constant=s,this}setFromNormalAndCoplanarPoint(e,t){return this.normal.copy(e),this.constant=-t.dot(this.normal),this}setFromCoplanarPoints(e,t,n){let s=sl.subVectors(n,t).cross(jf.subVectors(e,t)).normalize();return this.setFromNormalAndCoplanarPoint(s,e),this}copy(e){return this.normal.copy(e.normal),this.constant=e.constant,this}normalize(){let e=1/this.normal.length();return this.normal.multiplyScalar(e),this.constant*=e,this}negate(){return this.constant*=-1,this.normal.negate(),this}distanceToPoint(e){return this.normal.dot(e)+this.constant}distanceToSphere(e){return this.distanceToPoint(e.center)-e.radius}projectPoint(e,t){return t.copy(e).addScaledVector(this.normal,-this.distanceToPoint(e))}intersectLine(e,t){let n=e.delta(sl),s=this.normal.dot(n);if(s===0)return this.distanceToPoint(e.start)===0?t.copy(e.start):null;let r=-(e.start.dot(this.normal)+this.constant)/s;return r<0||r>1?null:t.copy(e.start).addScaledVector(n,r)}intersectsLine(e){let t=this.distanceToPoint(e.start),n=this.distanceToPoint(e.end);return t<0&&n>0||n<0&&t>0}intersectsBox(e){return e.intersectsPlane(this)}intersectsSphere(e){return e.intersectsPlane(this)}coplanarPoint(e){return e.copy(this.normal).multiplyScalar(-this.constant)}applyMatrix4(e,t){let n=t||Yf.getNormalMatrix(e),s=this.coplanarPoint(sl).applyMatrix4(e),r=this.normal.applyMatrix3(n).normalize();return this.constant=-s.dot(r),this}translate(e){return this.constant-=e.dot(this.normal),this}equals(e){return e.normal.equals(this.normal)&&e.constant===this.constant}clone(){return new this.constructor().copy(this)}},xi=new gn,Kf=new xe(.5,.5),Br=new L,Rn=class{constructor(e=new sn,t=new sn,n=new sn,s=new sn,r=new sn,a=new sn){this.planes=[e,t,n,s,r,a]}set(e,t,n,s,r,a){let o=this.planes;return o[0].copy(e),o[1].copy(t),o[2].copy(n),o[3].copy(s),o[4].copy(r),o[5].copy(a),this}copy(e){let t=this.planes;for(let n=0;n<6;n++)t[n].copy(e.planes[n]);return this}setFromProjectionMatrix(e,t=dn,n=!1){let s=this.planes,r=e.elements,a=r[0],o=r[1],l=r[2],c=r[3],u=r[4],h=r[5],f=r[6],d=r[7],g=r[8],b=r[9],m=r[10],p=r[11],_=r[12],x=r[13],v=r[14],S=r[15];if(s[0].setComponents(c-a,d-u,p-g,S-_).normalize(),s[1].setComponents(c+a,d+u,p+g,S+_).normalize(),s[2].setComponents(c+o,d+h,p+b,S+x).normalize(),s[3].setComponents(c-o,d-h,p-b,S-x).normalize(),n)s[4].setComponents(l,f,m,v).normalize(),s[5].setComponents(c-l,d-f,p-m,S-v).normalize();else if(s[4].setComponents(c-l,d-f,p-m,S-v).normalize(),t===dn)s[5].setComponents(c+l,d+f,p+m,S+v).normalize();else if(t===zs)s[5].setComponents(l,f,m,v).normalize();else throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: "+t);return this}intersectsObject(e){if(e.boundingSphere!==void 0)e.boundingSphere===null&&e.computeBoundingSphere(),xi.copy(e.boundingSphere).applyMatrix4(e.matrixWorld);else{let t=e.geometry;t.boundingSphere===null&&t.computeBoundingSphere(),xi.copy(t.boundingSphere).applyMatrix4(e.matrixWorld)}return this.intersectsSphere(xi)}intersectsSprite(e){xi.center.set(0,0,0);let t=Kf.distanceTo(e.center);return xi.radius=.7071067811865476+t,xi.applyMatrix4(e.matrixWorld),this.intersectsSphere(xi)}intersectsSphere(e){let t=this.planes,n=e.center,s=-e.radius;for(let r=0;r<6;r++)if(t[r].distanceToPoint(n)<s)return!1;return!0}intersectsBox(e){let t=this.planes;for(let n=0;n<6;n++){let s=t[n];if(Br.x=s.normal.x>0?e.max.x:e.min.x,Br.y=s.normal.y>0?e.max.y:e.min.y,Br.z=s.normal.z>0?e.max.z:e.min.z,s.distanceToPoint(Br)<0)return!1}return!0}containsPoint(e){let t=this.planes;for(let n=0;n<6;n++)if(t[n].distanceToPoint(e)<0)return!1;return!0}clone(){return new this.constructor().copy(this)}};var qs=class extends Bt{constructor(e,t,n=hi,s,r,a,o=Gt,l=Gt,c,u=Qi,h=1){if(u!==Qi&&u!==ds)throw new Error("DepthTexture format must be either THREE.DepthFormat or THREE.DepthStencilFormat");let f={width:e,height:t,depth:h};super(f,s,r,a,o,l,u,n,c),this.isDepthTexture=!0,this.flipY=!1,this.generateMipmaps=!1,this.compareFunction=null}copy(e){return super.copy(e),this.source=new ns(Object.assign({},e.image)),this.compareFunction=e.compareFunction,this}toJSON(e){let t=super.toJSON(e);return this.compareFunction!==null&&(t.compareFunction=this.compareFunction),t}},Xs=class extends Bt{constructor(e=null){super(),this.sourceTexture=e,this.isExternalTexture=!0}copy(e){return super.copy(e),this.sourceTexture=e.sourceTexture,this}};var Zt=class{constructor(){this.type="Curve",this.arcLengthDivisions=200,this.needsUpdate=!1,this.cacheArcLengths=null}getPoint(){console.warn("THREE.Curve: .getPoint() not implemented.")}getPointAt(e,t){let n=this.getUtoTmapping(e);return this.getPoint(n,t)}getPoints(e=5){let t=[];for(let n=0;n<=e;n++)t.push(this.getPoint(n/e));return t}getSpacedPoints(e=5){let t=[];for(let n=0;n<=e;n++)t.push(this.getPointAt(n/e));return t}getLength(){let e=this.getLengths();return e[e.length-1]}getLengths(e=this.arcLengthDivisions){if(this.cacheArcLengths&&this.cacheArcLengths.length===e+1&&!this.needsUpdate)return this.cacheArcLengths;this.needsUpdate=!1;let t=[],n,s=this.getPoint(0),r=0;t.push(0);for(let a=1;a<=e;a++)n=this.getPoint(a/e),r+=n.distanceTo(s),t.push(r),s=n;return this.cacheArcLengths=t,t}updateArcLengths(){this.needsUpdate=!0,this.getLengths()}getUtoTmapping(e,t=null){let n=this.getLengths(),s=0,r=n.length,a;t?a=t:a=e*n[r-1];let o=0,l=r-1,c;for(;o<=l;)if(s=Math.floor(o+(l-o)/2),c=n[s]-a,c<0)o=s+1;else if(c>0)l=s-1;else{l=s;break}if(s=l,n[s]===a)return s/(r-1);let u=n[s],f=n[s+1]-u,d=(a-u)/f;return(s+d)/(r-1)}getTangent(e,t){let s=e-1e-4,r=e+1e-4;s<0&&(s=0),r>1&&(r=1);let a=this.getPoint(s),o=this.getPoint(r),l=t||(a.isVector2?new xe:new L);return l.copy(o).sub(a).normalize(),l}getTangentAt(e,t){let n=this.getUtoTmapping(e);return this.getTangent(n,t)}computeFrenetFrames(e,t=!1){let n=new L,s=[],r=[],a=[],o=new L,l=new Oe;for(let d=0;d<=e;d++){let g=d/e;s[d]=this.getTangentAt(g,new L)}r[0]=new L,a[0]=new L;let c=Number.MAX_VALUE,u=Math.abs(s[0].x),h=Math.abs(s[0].y),f=Math.abs(s[0].z);u<=c&&(c=u,n.set(1,0,0)),h<=c&&(c=h,n.set(0,1,0)),f<=c&&n.set(0,0,1),o.crossVectors(s[0],n).normalize(),r[0].crossVectors(s[0],o),a[0].crossVectors(s[0],r[0]);for(let d=1;d<=e;d++){if(r[d]=r[d-1].clone(),a[d]=a[d-1].clone(),o.crossVectors(s[d-1],s[d]),o.length()>Number.EPSILON){o.normalize();let g=Math.acos(We(s[d-1].dot(s[d]),-1,1));r[d].applyMatrix4(l.makeRotationAxis(o,g))}a[d].crossVectors(s[d],r[d])}if(t===!0){let d=Math.acos(We(r[0].dot(r[e]),-1,1));d/=e,s[0].dot(o.crossVectors(r[0],r[e]))>0&&(d=-d);for(let g=1;g<=e;g++)r[g].applyMatrix4(l.makeRotationAxis(s[g],d*g)),a[g].crossVectors(s[g],r[g])}return{tangents:s,normals:r,binormals:a}}clone(){return new this.constructor().copy(this)}copy(e){return this.arcLengthDivisions=e.arcLengthDivisions,this}toJSON(){let e={metadata:{version:4.7,type:"Curve",generator:"Curve.toJSON"}};return e.arcLengthDivisions=this.arcLengthDivisions,e.type=this.type,e}fromJSON(e){return this.arcLengthDivisions=e.arcLengthDivisions,this}},os=class extends Zt{constructor(e=0,t=0,n=1,s=1,r=0,a=Math.PI*2,o=!1,l=0){super(),this.isEllipseCurve=!0,this.type="EllipseCurve",this.aX=e,this.aY=t,this.xRadius=n,this.yRadius=s,this.aStartAngle=r,this.aEndAngle=a,this.aClockwise=o,this.aRotation=l}getPoint(e,t=new xe){let n=t,s=Math.PI*2,r=this.aEndAngle-this.aStartAngle,a=Math.abs(r)<Number.EPSILON;for(;r<0;)r+=s;for(;r>s;)r-=s;r<Number.EPSILON&&(a?r=0:r=s),this.aClockwise===!0&&!a&&(r===s?r=-s:r=r-s);let o=this.aStartAngle+e*r,l=this.aX+this.xRadius*Math.cos(o),c=this.aY+this.yRadius*Math.sin(o);if(this.aRotation!==0){let u=Math.cos(this.aRotation),h=Math.sin(this.aRotation),f=l-this.aX,d=c-this.aY;l=f*u-d*h+this.aX,c=f*h+d*u+this.aY}return n.set(l,c)}copy(e){return super.copy(e),this.aX=e.aX,this.aY=e.aY,this.xRadius=e.xRadius,this.yRadius=e.yRadius,this.aStartAngle=e.aStartAngle,this.aEndAngle=e.aEndAngle,this.aClockwise=e.aClockwise,this.aRotation=e.aRotation,this}toJSON(){let e=super.toJSON();return e.aX=this.aX,e.aY=this.aY,e.xRadius=this.xRadius,e.yRadius=this.yRadius,e.aStartAngle=this.aStartAngle,e.aEndAngle=this.aEndAngle,e.aClockwise=this.aClockwise,e.aRotation=this.aRotation,e}fromJSON(e){return super.fromJSON(e),this.aX=e.aX,this.aY=e.aY,this.xRadius=e.xRadius,this.yRadius=e.yRadius,this.aStartAngle=e.aStartAngle,this.aEndAngle=e.aEndAngle,this.aClockwise=e.aClockwise,this.aRotation=e.aRotation,this}},sa=class extends os{constructor(e,t,n,s,r,a){super(e,t,n,n,s,r,a),this.isArcCurve=!0,this.type="ArcCurve"}};function Fl(){let i=0,e=0,t=0,n=0;function s(r,a,o,l){i=r,e=o,t=-3*r+3*a-2*o-l,n=2*r-2*a+o+l}return{initCatmullRom:function(r,a,o,l,c){s(a,o,c*(o-r),c*(l-a))},initNonuniformCatmullRom:function(r,a,o,l,c,u,h){let f=(a-r)/c-(o-r)/(c+u)+(o-a)/u,d=(o-a)/u-(l-a)/(u+h)+(l-o)/h;f*=u,d*=u,s(a,o,f,d)},calc:function(r){let a=r*r,o=a*r;return i+e*r+t*a+n*o}}}var Vr=new L,rl=new Fl,al=new Fl,ol=new Fl,ra=class extends Zt{constructor(e=[],t=!1,n="centripetal",s=.5){super(),this.isCatmullRomCurve3=!0,this.type="CatmullRomCurve3",this.points=e,this.closed=t,this.curveType=n,this.tension=s}getPoint(e,t=new L){let n=t,s=this.points,r=s.length,a=(r-(this.closed?0:1))*e,o=Math.floor(a),l=a-o;this.closed?o+=o>0?0:(Math.floor(Math.abs(o)/r)+1)*r:l===0&&o===r-1&&(o=r-2,l=1);let c,u;this.closed||o>0?c=s[(o-1)%r]:(Vr.subVectors(s[0],s[1]).add(s[0]),c=Vr);let h=s[o%r],f=s[(o+1)%r];if(this.closed||o+2<r?u=s[(o+2)%r]:(Vr.subVectors(s[r-1],s[r-2]).add(s[r-1]),u=Vr),this.curveType==="centripetal"||this.curveType==="chordal"){let d=this.curveType==="chordal"?.5:.25,g=Math.pow(c.distanceToSquared(h),d),b=Math.pow(h.distanceToSquared(f),d),m=Math.pow(f.distanceToSquared(u),d);b<1e-4&&(b=1),g<1e-4&&(g=b),m<1e-4&&(m=b),rl.initNonuniformCatmullRom(c.x,h.x,f.x,u.x,g,b,m),al.initNonuniformCatmullRom(c.y,h.y,f.y,u.y,g,b,m),ol.initNonuniformCatmullRom(c.z,h.z,f.z,u.z,g,b,m)}else this.curveType==="catmullrom"&&(rl.initCatmullRom(c.x,h.x,f.x,u.x,this.tension),al.initCatmullRom(c.y,h.y,f.y,u.y,this.tension),ol.initCatmullRom(c.z,h.z,f.z,u.z,this.tension));return n.set(rl.calc(l),al.calc(l),ol.calc(l)),n}copy(e){super.copy(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(s.clone())}return this.closed=e.closed,this.curveType=e.curveType,this.tension=e.tension,this}toJSON(){let e=super.toJSON();e.points=[];for(let t=0,n=this.points.length;t<n;t++){let s=this.points[t];e.points.push(s.toArray())}return e.closed=this.closed,e.curveType=this.curveType,e.tension=this.tension,e}fromJSON(e){super.fromJSON(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(new L().fromArray(s))}return this.closed=e.closed,this.curveType=e.curveType,this.tension=e.tension,this}};function Wc(i,e,t,n,s){let r=(n-e)*.5,a=(s-t)*.5,o=i*i,l=i*o;return(2*t-2*n+r+a)*l+(-3*t+3*n-2*r-a)*o+r*i+t}function Jf(i,e){let t=1-i;return t*t*e}function Zf(i,e){return 2*(1-i)*i*e}function $f(i,e){return i*i*e}function Ls(i,e,t,n){return Jf(i,e)+Zf(i,t)+$f(i,n)}function Qf(i,e){let t=1-i;return t*t*t*e}function ed(i,e){let t=1-i;return 3*t*t*i*e}function td(i,e){return 3*(1-i)*i*i*e}function nd(i,e){return i*i*i*e}function Fs(i,e,t,n,s){return Qf(i,e)+ed(i,t)+td(i,n)+nd(i,s)}var js=class extends Zt{constructor(e=new xe,t=new xe,n=new xe,s=new xe){super(),this.isCubicBezierCurve=!0,this.type="CubicBezierCurve",this.v0=e,this.v1=t,this.v2=n,this.v3=s}getPoint(e,t=new xe){let n=t,s=this.v0,r=this.v1,a=this.v2,o=this.v3;return n.set(Fs(e,s.x,r.x,a.x,o.x),Fs(e,s.y,r.y,a.y,o.y)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this.v3.copy(e.v3),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e.v3=this.v3.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this.v3.fromArray(e.v3),this}},aa=class extends Zt{constructor(e=new L,t=new L,n=new L,s=new L){super(),this.isCubicBezierCurve3=!0,this.type="CubicBezierCurve3",this.v0=e,this.v1=t,this.v2=n,this.v3=s}getPoint(e,t=new L){let n=t,s=this.v0,r=this.v1,a=this.v2,o=this.v3;return n.set(Fs(e,s.x,r.x,a.x,o.x),Fs(e,s.y,r.y,a.y,o.y),Fs(e,s.z,r.z,a.z,o.z)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this.v3.copy(e.v3),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e.v3=this.v3.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this.v3.fromArray(e.v3),this}},Ys=class extends Zt{constructor(e=new xe,t=new xe){super(),this.isLineCurve=!0,this.type="LineCurve",this.v1=e,this.v2=t}getPoint(e,t=new xe){let n=t;return e===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(e).add(this.v1)),n}getPointAt(e,t){return this.getPoint(e,t)}getTangent(e,t=new xe){return t.subVectors(this.v2,this.v1).normalize()}getTangentAt(e,t){return this.getTangent(e,t)}copy(e){return super.copy(e),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},oa=class extends Zt{constructor(e=new L,t=new L){super(),this.isLineCurve3=!0,this.type="LineCurve3",this.v1=e,this.v2=t}getPoint(e,t=new L){let n=t;return e===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(e).add(this.v1)),n}getPointAt(e,t){return this.getPoint(e,t)}getTangent(e,t=new L){return t.subVectors(this.v2,this.v1).normalize()}getTangentAt(e,t){return this.getTangent(e,t)}copy(e){return super.copy(e),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},Ks=class extends Zt{constructor(e=new xe,t=new xe,n=new xe){super(),this.isQuadraticBezierCurve=!0,this.type="QuadraticBezierCurve",this.v0=e,this.v1=t,this.v2=n}getPoint(e,t=new xe){let n=t,s=this.v0,r=this.v1,a=this.v2;return n.set(Ls(e,s.x,r.x,a.x),Ls(e,s.y,r.y,a.y)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},la=class extends Zt{constructor(e=new L,t=new L,n=new L){super(),this.isQuadraticBezierCurve3=!0,this.type="QuadraticBezierCurve3",this.v0=e,this.v1=t,this.v2=n}getPoint(e,t=new L){let n=t,s=this.v0,r=this.v1,a=this.v2;return n.set(Ls(e,s.x,r.x,a.x),Ls(e,s.y,r.y,a.y),Ls(e,s.z,r.z,a.z)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},Js=class extends Zt{constructor(e=[]){super(),this.isSplineCurve=!0,this.type="SplineCurve",this.points=e}getPoint(e,t=new xe){let n=t,s=this.points,r=(s.length-1)*e,a=Math.floor(r),o=r-a,l=s[a===0?a:a-1],c=s[a],u=s[a>s.length-2?s.length-1:a+1],h=s[a>s.length-3?s.length-1:a+2];return n.set(Wc(o,l.x,c.x,u.x,h.x),Wc(o,l.y,c.y,u.y,h.y)),n}copy(e){super.copy(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(s.clone())}return this}toJSON(){let e=super.toJSON();e.points=[];for(let t=0,n=this.points.length;t<n;t++){let s=this.points[t];e.points.push(s.toArray())}return e}fromJSON(e){super.fromJSON(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(new xe().fromArray(s))}return this}},qc=Object.freeze({__proto__:null,ArcCurve:sa,CatmullRomCurve3:ra,CubicBezierCurve:js,CubicBezierCurve3:aa,EllipseCurve:os,LineCurve:Ys,LineCurve3:oa,QuadraticBezierCurve:Ks,QuadraticBezierCurve3:la,SplineCurve:Js}),ca=class extends Zt{constructor(){super(),this.type="CurvePath",this.curves=[],this.autoClose=!1}add(e){this.curves.push(e)}closePath(){let e=this.curves[0].getPoint(0),t=this.curves[this.curves.length-1].getPoint(1);if(!e.equals(t)){let n=e.isVector2===!0?"LineCurve":"LineCurve3";this.curves.push(new qc[n](t,e))}return this}getPoint(e,t){let n=e*this.getLength(),s=this.getCurveLengths(),r=0;for(;r<s.length;){if(s[r]>=n){let a=s[r]-n,o=this.curves[r],l=o.getLength(),c=l===0?0:1-a/l;return o.getPointAt(c,t)}r++}return null}getLength(){let e=this.getCurveLengths();return e[e.length-1]}updateArcLengths(){this.needsUpdate=!0,this.cacheLengths=null,this.getCurveLengths()}getCurveLengths(){if(this.cacheLengths&&this.cacheLengths.length===this.curves.length)return this.cacheLengths;let e=[],t=0;for(let n=0,s=this.curves.length;n<s;n++)t+=this.curves[n].getLength(),e.push(t);return this.cacheLengths=e,e}getSpacedPoints(e=40){let t=[];for(let n=0;n<=e;n++)t.push(this.getPoint(n/e));return this.autoClose&&t.push(t[0]),t}getPoints(e=12){let t=[],n;for(let s=0,r=this.curves;s<r.length;s++){let a=r[s],o=a.isEllipseCurve?e*2:a.isLineCurve||a.isLineCurve3?1:a.isSplineCurve?e*a.points.length:e,l=a.getPoints(o);for(let c=0;c<l.length;c++){let u=l[c];n&&n.equals(u)||(t.push(u),n=u)}}return this.autoClose&&t.length>1&&!t[t.length-1].equals(t[0])&&t.push(t[0]),t}copy(e){super.copy(e),this.curves=[];for(let t=0,n=e.curves.length;t<n;t++){let s=e.curves[t];this.curves.push(s.clone())}return this.autoClose=e.autoClose,this}toJSON(){let e=super.toJSON();e.autoClose=this.autoClose,e.curves=[];for(let t=0,n=this.curves.length;t<n;t++){let s=this.curves[t];e.curves.push(s.toJSON())}return e}fromJSON(e){super.fromJSON(e),this.autoClose=e.autoClose,this.curves=[];for(let t=0,n=e.curves.length;t<n;t++){let s=e.curves[t];this.curves.push(new qc[s.type]().fromJSON(s))}return this}},Zs=class extends ca{constructor(e){super(),this.type="Path",this.currentPoint=new xe,e&&this.setFromPoints(e)}setFromPoints(e){this.moveTo(e[0].x,e[0].y);for(let t=1,n=e.length;t<n;t++)this.lineTo(e[t].x,e[t].y);return this}moveTo(e,t){return this.currentPoint.set(e,t),this}lineTo(e,t){let n=new Ys(this.currentPoint.clone(),new xe(e,t));return this.curves.push(n),this.currentPoint.set(e,t),this}quadraticCurveTo(e,t,n,s){let r=new Ks(this.currentPoint.clone(),new xe(e,t),new xe(n,s));return this.curves.push(r),this.currentPoint.set(n,s),this}bezierCurveTo(e,t,n,s,r,a){let o=new js(this.currentPoint.clone(),new xe(e,t),new xe(n,s),new xe(r,a));return this.curves.push(o),this.currentPoint.set(r,a),this}splineThru(e){let t=[this.currentPoint.clone()].concat(e),n=new Js(t);return this.curves.push(n),this.currentPoint.copy(e[e.length-1]),this}arc(e,t,n,s,r,a){let o=this.currentPoint.x,l=this.currentPoint.y;return this.absarc(e+o,t+l,n,s,r,a),this}absarc(e,t,n,s,r,a){return this.absellipse(e,t,n,n,s,r,a),this}ellipse(e,t,n,s,r,a,o,l){let c=this.currentPoint.x,u=this.currentPoint.y;return this.absellipse(e+c,t+u,n,s,r,a,o,l),this}absellipse(e,t,n,s,r,a,o,l){let c=new os(e,t,n,s,r,a,o,l);if(this.curves.length>0){let h=c.getPoint(0);h.equals(this.currentPoint)||this.lineTo(h.x,h.y)}this.curves.push(c);let u=c.getPoint(1);return this.currentPoint.copy(u),this}copy(e){return super.copy(e),this.currentPoint.copy(e.currentPoint),this}toJSON(){let e=super.toJSON();return e.currentPoint=this.currentPoint.toArray(),e}fromJSON(e){return super.fromJSON(e),this.currentPoint.fromArray(e.currentPoint),this}},ls=class extends Zs{constructor(e){super(e),this.uuid=On(),this.type="Shape",this.holes=[]}getPointsHoles(e){let t=[];for(let n=0,s=this.holes.length;n<s;n++)t[n]=this.holes[n].getPoints(e);return t}extractPoints(e){return{shape:this.getPoints(e),holes:this.getPointsHoles(e)}}copy(e){super.copy(e),this.holes=[];for(let t=0,n=e.holes.length;t<n;t++){let s=e.holes[t];this.holes.push(s.clone())}return this}toJSON(){let e=super.toJSON();e.uuid=this.uuid,e.holes=[];for(let t=0,n=this.holes.length;t<n;t++){let s=this.holes[t];e.holes.push(s.toJSON())}return e}fromJSON(e){super.fromJSON(e),this.uuid=e.uuid,this.holes=[];for(let t=0,n=e.holes.length;t<n;t++){let s=e.holes[t];this.holes.push(new Zs().fromJSON(s))}return this}};function id(i,e,t=2){let n=e&&e.length,s=n?e[0]*t:i.length,r=Gh(i,0,s,t,!0),a=[];if(!r||r.next===r.prev)return a;let o,l,c;if(n&&(r=ld(i,e,r,t)),i.length>80*t){o=1/0,l=1/0;let u=-1/0,h=-1/0;for(let f=t;f<s;f+=t){let d=i[f],g=i[f+1];d<o&&(o=d),g<l&&(l=g),d>u&&(u=d),g>h&&(h=g)}c=Math.max(u-o,h-l),c=c!==0?32767/c:0}return $s(r,a,t,o,l,c,0),a}function Gh(i,e,t,n,s){let r;if(s===xd(i,e,t,n)>0)for(let a=e;a<t;a+=n)r=Xc(a/n|0,i[a],i[a+1],r);else for(let a=t-n;a>=e;a-=n)r=Xc(a/n|0,i[a],i[a+1],r);return r&&cs(r,r.next)&&(er(r),r=r.next),r}function Ei(i,e){if(!i)return i;e||(e=i);let t=i,n;do if(n=!1,!t.steiner&&(cs(t,t.next)||bt(t.prev,t,t.next)===0)){if(er(t),t=e=t.prev,t===t.next)break;n=!0}else t=t.next;while(n||t!==e);return e}function $s(i,e,t,n,s,r,a){if(!i)return;!a&&r&&dd(i,n,s,r);let o=i;for(;i.prev!==i.next;){let l=i.prev,c=i.next;if(r?rd(i,n,s,r):sd(i)){e.push(l.i,i.i,c.i),er(i),i=c.next,o=c.next;continue}if(i=c,i===o){a?a===1?(i=ad(Ei(i),e),$s(i,e,t,n,s,r,2)):a===2&&od(i,e,t,n,s,r):$s(Ei(i),e,t,n,s,r,1);break}}}function sd(i){let e=i.prev,t=i,n=i.next;if(bt(e,t,n)>=0)return!1;let s=e.x,r=t.x,a=n.x,o=e.y,l=t.y,c=n.y,u=Math.min(s,r,a),h=Math.min(o,l,c),f=Math.max(s,r,a),d=Math.max(o,l,c),g=n.next;for(;g!==e;){if(g.x>=u&&g.x<=f&&g.y>=h&&g.y<=d&&Ds(s,o,r,l,a,c,g.x,g.y)&&bt(g.prev,g,g.next)>=0)return!1;g=g.next}return!0}function rd(i,e,t,n){let s=i.prev,r=i,a=i.next;if(bt(s,r,a)>=0)return!1;let o=s.x,l=r.x,c=a.x,u=s.y,h=r.y,f=a.y,d=Math.min(o,l,c),g=Math.min(u,h,f),b=Math.max(o,l,c),m=Math.max(u,h,f),p=fl(d,g,e,t,n),_=fl(b,m,e,t,n),x=i.prevZ,v=i.nextZ;for(;x&&x.z>=p&&v&&v.z<=_;){if(x.x>=d&&x.x<=b&&x.y>=g&&x.y<=m&&x!==s&&x!==a&&Ds(o,u,l,h,c,f,x.x,x.y)&&bt(x.prev,x,x.next)>=0||(x=x.prevZ,v.x>=d&&v.x<=b&&v.y>=g&&v.y<=m&&v!==s&&v!==a&&Ds(o,u,l,h,c,f,v.x,v.y)&&bt(v.prev,v,v.next)>=0))return!1;v=v.nextZ}for(;x&&x.z>=p;){if(x.x>=d&&x.x<=b&&x.y>=g&&x.y<=m&&x!==s&&x!==a&&Ds(o,u,l,h,c,f,x.x,x.y)&&bt(x.prev,x,x.next)>=0)return!1;x=x.prevZ}for(;v&&v.z<=_;){if(v.x>=d&&v.x<=b&&v.y>=g&&v.y<=m&&v!==s&&v!==a&&Ds(o,u,l,h,c,f,v.x,v.y)&&bt(v.prev,v,v.next)>=0)return!1;v=v.nextZ}return!0}function ad(i,e){let t=i;do{let n=t.prev,s=t.next.next;!cs(n,s)&&Wh(n,t,t.next,s)&&Qs(n,s)&&Qs(s,n)&&(e.push(n.i,t.i,s.i),er(t),er(t.next),t=i=s),t=t.next}while(t!==i);return Ei(t)}function od(i,e,t,n,s,r){let a=i;do{let o=a.next.next;for(;o!==a.prev;){if(a.i!==o.i&&gd(a,o)){let l=qh(a,o);a=Ei(a,a.next),l=Ei(l,l.next),$s(a,e,t,n,s,r,0),$s(l,e,t,n,s,r,0);return}o=o.next}a=a.next}while(a!==i)}function ld(i,e,t,n){let s=[];for(let r=0,a=e.length;r<a;r++){let o=e[r]*n,l=r<a-1?e[r+1]*n:i.length,c=Gh(i,o,l,n,!1);c===c.next&&(c.steiner=!0),s.push(md(c))}s.sort(cd);for(let r=0;r<s.length;r++)t=hd(s[r],t);return t}function cd(i,e){let t=i.x-e.x;if(t===0&&(t=i.y-e.y,t===0)){let n=(i.next.y-i.y)/(i.next.x-i.x),s=(e.next.y-e.y)/(e.next.x-e.x);t=n-s}return t}function hd(i,e){let t=ud(i,e);if(!t)return e;let n=qh(t,i);return Ei(n,n.next),Ei(t,t.next)}function ud(i,e){let t=e,n=i.x,s=i.y,r=-1/0,a;if(cs(i,t))return t;do{if(cs(i,t.next))return t.next;if(s<=t.y&&s>=t.next.y&&t.next.y!==t.y){let h=t.x+(s-t.y)*(t.next.x-t.x)/(t.next.y-t.y);if(h<=n&&h>r&&(r=h,a=t.x<t.next.x?t:t.next,h===n))return a}t=t.next}while(t!==e);if(!a)return null;let o=a,l=a.x,c=a.y,u=1/0;t=a;do{if(n>=t.x&&t.x>=l&&n!==t.x&&Hh(s<c?n:r,s,l,c,s<c?r:n,s,t.x,t.y)){let h=Math.abs(s-t.y)/(n-t.x);Qs(t,i)&&(h<u||h===u&&(t.x>a.x||t.x===a.x&&fd(a,t)))&&(a=t,u=h)}t=t.next}while(t!==o);return a}function fd(i,e){return bt(i.prev,i,e.prev)<0&&bt(e.next,i,i.next)<0}function dd(i,e,t,n){let s=i;do s.z===0&&(s.z=fl(s.x,s.y,e,t,n)),s.prevZ=s.prev,s.nextZ=s.next,s=s.next;while(s!==i);s.prevZ.nextZ=null,s.prevZ=null,pd(s)}function pd(i){let e,t=1;do{let n=i,s;i=null;let r=null;for(e=0;n;){e++;let a=n,o=0;for(let c=0;c<t&&(o++,a=a.nextZ,!!a);c++);let l=t;for(;o>0||l>0&&a;)o!==0&&(l===0||!a||n.z<=a.z)?(s=n,n=n.nextZ,o--):(s=a,a=a.nextZ,l--),r?r.nextZ=s:i=s,s.prevZ=r,r=s;n=a}r.nextZ=null,t*=2}while(e>1);return i}function fl(i,e,t,n,s){return i=(i-t)*s|0,e=(e-n)*s|0,i=(i|i<<8)&16711935,i=(i|i<<4)&252645135,i=(i|i<<2)&858993459,i=(i|i<<1)&1431655765,e=(e|e<<8)&16711935,e=(e|e<<4)&252645135,e=(e|e<<2)&858993459,e=(e|e<<1)&1431655765,i|e<<1}function md(i){let e=i,t=i;do(e.x<t.x||e.x===t.x&&e.y<t.y)&&(t=e),e=e.next;while(e!==i);return t}function Hh(i,e,t,n,s,r,a,o){return(s-a)*(e-o)>=(i-a)*(r-o)&&(i-a)*(n-o)>=(t-a)*(e-o)&&(t-a)*(r-o)>=(s-a)*(n-o)}function Ds(i,e,t,n,s,r,a,o){return!(i===a&&e===o)&&Hh(i,e,t,n,s,r,a,o)}function gd(i,e){return i.next.i!==e.i&&i.prev.i!==e.i&&!bd(i,e)&&(Qs(i,e)&&Qs(e,i)&&vd(i,e)&&(bt(i.prev,i,e.prev)||bt(i,e.prev,e))||cs(i,e)&&bt(i.prev,i,i.next)>0&&bt(e.prev,e,e.next)>0)}function bt(i,e,t){return(e.y-i.y)*(t.x-e.x)-(e.x-i.x)*(t.y-e.y)}function cs(i,e){return i.x===e.x&&i.y===e.y}function Wh(i,e,t,n){let s=Hr(bt(i,e,t)),r=Hr(bt(i,e,n)),a=Hr(bt(t,n,i)),o=Hr(bt(t,n,e));return!!(s!==r&&a!==o||s===0&&Gr(i,t,e)||r===0&&Gr(i,n,e)||a===0&&Gr(t,i,n)||o===0&&Gr(t,e,n))}function Gr(i,e,t){return e.x<=Math.max(i.x,t.x)&&e.x>=Math.min(i.x,t.x)&&e.y<=Math.max(i.y,t.y)&&e.y>=Math.min(i.y,t.y)}function Hr(i){return i>0?1:i<0?-1:0}function bd(i,e){let t=i;do{if(t.i!==i.i&&t.next.i!==i.i&&t.i!==e.i&&t.next.i!==e.i&&Wh(t,t.next,i,e))return!0;t=t.next}while(t!==i);return!1}function Qs(i,e){return bt(i.prev,i,i.next)<0?bt(i,e,i.next)>=0&&bt(i,i.prev,e)>=0:bt(i,e,i.prev)<0||bt(i,i.next,e)<0}function vd(i,e){let t=i,n=!1,s=(i.x+e.x)/2,r=(i.y+e.y)/2;do t.y>r!=t.next.y>r&&t.next.y!==t.y&&s<(t.next.x-t.x)*(r-t.y)/(t.next.y-t.y)+t.x&&(n=!n),t=t.next;while(t!==i);return n}function qh(i,e){let t=dl(i.i,i.x,i.y),n=dl(e.i,e.x,e.y),s=i.next,r=e.prev;return i.next=e,e.prev=i,t.next=s,s.prev=t,n.next=t,t.prev=n,r.next=n,n.prev=r,n}function Xc(i,e,t,n){let s=dl(i,e,t);return n?(s.next=n.next,s.prev=n,n.next.prev=s,n.next=s):(s.prev=s,s.next=s),s}function er(i){i.next.prev=i.prev,i.prev.next=i.next,i.prevZ&&(i.prevZ.nextZ=i.nextZ),i.nextZ&&(i.nextZ.prevZ=i.prevZ)}function dl(i,e,t){return{i,x:e,y:t,prev:null,next:null,z:0,prevZ:null,nextZ:null,steiner:!1}}function xd(i,e,t,n){let s=0;for(let r=e,a=t-n;r<t;r+=n)s+=(i[a]-i[r])*(i[r+1]+i[a+1]),a=r;return s}var pl=class{static triangulate(e,t,n=2){return id(e,t,n)}},$i=class i{static area(e){let t=e.length,n=0;for(let s=t-1,r=0;r<t;s=r++)n+=e[s].x*e[r].y-e[r].x*e[s].y;return n*.5}static isClockWise(e){return i.area(e)<0}static triangulateShape(e,t){let n=[],s=[],r=[];jc(e),Yc(n,e);let a=e.length;t.forEach(jc);for(let l=0;l<t.length;l++)s.push(a),a+=t[l].length,Yc(n,t[l]);let o=pl.triangulate(n,s);for(let l=0;l<o.length;l+=3)r.push(o.slice(l,l+3));return r}};function jc(i){let e=i.length;e>2&&i[e-1].equals(i[0])&&i.pop()}function Yc(i,e){for(let t=0;t<e.length;t++)i.push(e[t].x),i.push(e[t].y)}var vn=class i extends ht{constructor(e=1,t=1,n=1,s=1){super(),this.type="PlaneGeometry",this.parameters={width:e,height:t,widthSegments:n,heightSegments:s};let r=e/2,a=t/2,o=Math.floor(n),l=Math.floor(s),c=o+1,u=l+1,h=e/o,f=t/l,d=[],g=[],b=[],m=[];for(let p=0;p<u;p++){let _=p*f-a;for(let x=0;x<c;x++){let v=x*h-r;g.push(v,-_,0),b.push(0,0,1),m.push(x/o),m.push(1-p/l)}}for(let p=0;p<l;p++)for(let _=0;_<o;_++){let x=_+c*p,v=_+c*(p+1),S=_+1+c*(p+1),A=_+1+c*p;d.push(x,v,A),d.push(v,S,A)}this.setIndex(d),this.setAttribute("position",new wt(g,3)),this.setAttribute("normal",new wt(b,3)),this.setAttribute("uv",new wt(m,2))}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.width,e.height,e.widthSegments,e.heightSegments)}};var tr=class i extends ht{constructor(e=new ls([new xe(0,.5),new xe(-.5,-.5),new xe(.5,-.5)]),t=12){super(),this.type="ShapeGeometry",this.parameters={shapes:e,curveSegments:t};let n=[],s=[],r=[],a=[],o=0,l=0;if(Array.isArray(e)===!1)c(e);else for(let u=0;u<e.length;u++)c(e[u]),this.addGroup(o,l,u),o+=l,l=0;this.setIndex(n),this.setAttribute("position",new wt(s,3)),this.setAttribute("normal",new wt(r,3)),this.setAttribute("uv",new wt(a,2));function c(u){let h=s.length/3,f=u.extractPoints(t),d=f.shape,g=f.holes;$i.isClockWise(d)===!1&&(d=d.reverse());for(let m=0,p=g.length;m<p;m++){let _=g[m];$i.isClockWise(_)===!0&&(g[m]=_.reverse())}let b=$i.triangulateShape(d,g);for(let m=0,p=g.length;m<p;m++){let _=g[m];d=d.concat(_)}for(let m=0,p=d.length;m<p;m++){let _=d[m];s.push(_.x,_.y,0),r.push(0,0,1),a.push(_.x,_.y)}for(let m=0,p=b.length;m<p;m++){let _=b[m],x=_[0]+h,v=_[1]+h,S=_[2]+h;n.push(x,v,S),l+=3}}}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}toJSON(){let e=super.toJSON(),t=this.parameters.shapes;return yd(t,e)}static fromJSON(e,t){let n=[];for(let s=0,r=e.shapes.length;s<r;s++){let a=t[e.shapes[s]];n.push(a)}return new i(n,e.curveSegments)}};function yd(i,e){if(e.shapes=[],Array.isArray(i))for(let t=0,n=i.length;t<n;t++){let s=i[t];e.shapes.push(s.uuid)}else e.shapes.push(i.uuid);return e}var nr=class i extends ht{constructor(e=1,t=32,n=16,s=0,r=Math.PI*2,a=0,o=Math.PI){super(),this.type="SphereGeometry",this.parameters={radius:e,widthSegments:t,heightSegments:n,phiStart:s,phiLength:r,thetaStart:a,thetaLength:o},t=Math.max(3,Math.floor(t)),n=Math.max(2,Math.floor(n));let l=Math.min(a+o,Math.PI),c=0,u=[],h=new L,f=new L,d=[],g=[],b=[],m=[];for(let p=0;p<=n;p++){let _=[],x=p/n,v=0;p===0&&a===0?v=.5/t:p===n&&l===Math.PI&&(v=-.5/t);for(let S=0;S<=t;S++){let A=S/t;h.x=-e*Math.cos(s+A*r)*Math.sin(a+x*o),h.y=e*Math.cos(a+x*o),h.z=e*Math.sin(s+A*r)*Math.sin(a+x*o),g.push(h.x,h.y,h.z),f.copy(h).normalize(),b.push(f.x,f.y,f.z),m.push(A+v,1-x),_.push(c++)}u.push(_)}for(let p=0;p<n;p++)for(let _=0;_<t;_++){let x=u[p][_+1],v=u[p][_],S=u[p+1][_],A=u[p+1][_+1];(p!==0||a>0)&&d.push(x,v,A),(p!==n-1||l<Math.PI)&&d.push(v,S,A)}this.setIndex(d),this.setAttribute("position",new wt(g,3)),this.setAttribute("normal",new wt(b,3)),this.setAttribute("uv",new wt(m,2))}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.radius,e.widthSegments,e.heightSegments,e.phiStart,e.phiLength,e.thetaStart,e.thetaLength)}};var xn=class extends at{constructor(e){super(e),this.isRawShaderMaterial=!0,this.type="RawShaderMaterial"}};var ha=class extends Si{constructor(e){super(),this.isMeshDepthMaterial=!0,this.type="MeshDepthMaterial",this.depthPacking=Rh,this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.setValues(e)}copy(e){return super.copy(e),this.depthPacking=e.depthPacking,this.map=e.map,this.alphaMap=e.alphaMap,this.displacementMap=e.displacementMap,this.displacementScale=e.displacementScale,this.displacementBias=e.displacementBias,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this}},ua=class extends Si{constructor(e){super(),this.isMeshDistanceMaterial=!0,this.type="MeshDistanceMaterial",this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.setValues(e)}copy(e){return super.copy(e),this.map=e.map,this.alphaMap=e.alphaMap,this.displacementMap=e.displacementMap,this.displacementScale=e.displacementScale,this.displacementBias=e.displacementBias,this}};function Wr(i,e){return!i||i.constructor===e?i:typeof e.BYTES_PER_ELEMENT=="number"?new e(i):Array.prototype.slice.call(i)}function _d(i){return ArrayBuffer.isView(i)&&!(i instanceof DataView)}var Ai=class{constructor(e,t,n,s){this.parameterPositions=e,this._cachedIndex=0,this.resultBuffer=s!==void 0?s:new t.constructor(n),this.sampleValues=t,this.valueSize=n,this.settings=null,this.DefaultSettings_={}}evaluate(e){let t=this.parameterPositions,n=this._cachedIndex,s=t[n],r=t[n-1];n:{e:{let a;t:{i:if(!(e<s)){for(let o=n+2;;){if(s===void 0){if(e<r)break i;return n=t.length,this._cachedIndex=n,this.copySampleValue_(n-1)}if(n===o)break;if(r=s,s=t[++n],e<s)break e}a=t.length;break t}if(!(e>=r)){let o=t[1];e<o&&(n=2,r=o);for(let l=n-2;;){if(r===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(n===l)break;if(s=r,r=t[--n-1],e>=r)break e}a=n,n=0;break t}break n}for(;n<a;){let o=n+a>>>1;e<t[o]?a=o:n=o+1}if(s=t[n],r=t[n-1],r===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(s===void 0)return n=t.length,this._cachedIndex=n,this.copySampleValue_(n-1)}this._cachedIndex=n,this.intervalChanged_(n,r,s)}return this.interpolate_(n,r,e,s)}getSettings_(){return this.settings||this.DefaultSettings_}copySampleValue_(e){let t=this.resultBuffer,n=this.sampleValues,s=this.valueSize,r=e*s;for(let a=0;a!==s;++a)t[a]=n[r+a];return t}interpolate_(){throw new Error("call to abstract method")}intervalChanged_(){}},fa=class extends Ai{constructor(e,t,n,s){super(e,t,n,s),this._weightPrev=-0,this._offsetPrev=-0,this._weightNext=-0,this._offsetNext=-0,this.DefaultSettings_={endingStart:ll,endingEnd:ll}}intervalChanged_(e,t,n){let s=this.parameterPositions,r=e-2,a=e+1,o=s[r],l=s[a];if(o===void 0)switch(this.getSettings_().endingStart){case cl:r=e,o=2*t-n;break;case hl:r=s.length-2,o=t+s[r]-s[r+1];break;default:r=e,o=n}if(l===void 0)switch(this.getSettings_().endingEnd){case cl:a=e,l=2*n-t;break;case hl:a=1,l=n+s[1]-s[0];break;default:a=e-1,l=t}let c=(n-t)*.5,u=this.valueSize;this._weightPrev=c/(t-o),this._weightNext=c/(l-n),this._offsetPrev=r*u,this._offsetNext=a*u}interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=e*o,c=l-o,u=this._offsetPrev,h=this._offsetNext,f=this._weightPrev,d=this._weightNext,g=(n-t)/(s-t),b=g*g,m=b*g,p=-f*m+2*f*b-f*g,_=(1+f)*m+(-1.5-2*f)*b+(-.5+f)*g+1,x=(-1-d)*m+(1.5+d)*b+.5*g,v=d*m-d*b;for(let S=0;S!==o;++S)r[S]=p*a[u+S]+_*a[c+S]+x*a[l+S]+v*a[h+S];return r}},da=class extends Ai{constructor(e,t,n,s){super(e,t,n,s)}interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=e*o,c=l-o,u=(n-t)/(s-t),h=1-u;for(let f=0;f!==o;++f)r[f]=a[c+f]*h+a[l+f]*u;return r}},pa=class extends Ai{constructor(e,t,n,s){super(e,t,n,s)}interpolate_(e){return this.copySampleValue_(e-1)}},$t=class{constructor(e,t,n,s){if(e===void 0)throw new Error("THREE.KeyframeTrack: track name is undefined");if(t===void 0||t.length===0)throw new Error("THREE.KeyframeTrack: no keyframes in track named "+e);this.name=e,this.times=Wr(t,this.TimeBufferType),this.values=Wr(n,this.ValueBufferType),this.setInterpolation(s||this.DefaultInterpolation)}static toJSON(e){let t=e.constructor,n;if(t.toJSON!==this.toJSON)n=t.toJSON(e);else{n={name:e.name,times:Wr(e.times,Array),values:Wr(e.values,Array)};let s=e.getInterpolation();s!==e.DefaultInterpolation&&(n.interpolation=s)}return n.type=e.ValueTypeName,n}InterpolantFactoryMethodDiscrete(e){return new pa(this.times,this.values,this.getValueSize(),e)}InterpolantFactoryMethodLinear(e){return new da(this.times,this.values,this.getValueSize(),e)}InterpolantFactoryMethodSmooth(e){return new fa(this.times,this.values,this.getValueSize(),e)}setInterpolation(e){let t;switch(e){case Us:t=this.InterpolantFactoryMethodDiscrete;break;case Jr:t=this.InterpolantFactoryMethodLinear;break;case qr:t=this.InterpolantFactoryMethodSmooth;break}if(t===void 0){let n="unsupported interpolation for "+this.ValueTypeName+" keyframe track named "+this.name;if(this.createInterpolant===void 0)if(e!==this.DefaultInterpolation)this.setInterpolation(this.DefaultInterpolation);else throw new Error(n);return console.warn("THREE.KeyframeTrack:",n),this}return this.createInterpolant=t,this}getInterpolation(){switch(this.createInterpolant){case this.InterpolantFactoryMethodDiscrete:return Us;case this.InterpolantFactoryMethodLinear:return Jr;case this.InterpolantFactoryMethodSmooth:return qr}}getValueSize(){return this.values.length/this.times.length}shift(e){if(e!==0){let t=this.times;for(let n=0,s=t.length;n!==s;++n)t[n]+=e}return this}scale(e){if(e!==1){let t=this.times;for(let n=0,s=t.length;n!==s;++n)t[n]*=e}return this}trim(e,t){let n=this.times,s=n.length,r=0,a=s-1;for(;r!==s&&n[r]<e;)++r;for(;a!==-1&&n[a]>t;)--a;if(++a,r!==0||a!==s){r>=a&&(a=Math.max(a,1),r=a-1);let o=this.getValueSize();this.times=n.slice(r,a),this.values=this.values.slice(r*o,a*o)}return this}validate(){let e=!0,t=this.getValueSize();t-Math.floor(t)!==0&&(console.error("THREE.KeyframeTrack: Invalid value size in track.",this),e=!1);let n=this.times,s=this.values,r=n.length;r===0&&(console.error("THREE.KeyframeTrack: Track is empty.",this),e=!1);let a=null;for(let o=0;o!==r;o++){let l=n[o];if(typeof l=="number"&&isNaN(l)){console.error("THREE.KeyframeTrack: Time is not a valid number.",this,o,l),e=!1;break}if(a!==null&&a>l){console.error("THREE.KeyframeTrack: Out of order keys.",this,o,l,a),e=!1;break}a=l}if(s!==void 0&&_d(s))for(let o=0,l=s.length;o!==l;++o){let c=s[o];if(isNaN(c)){console.error("THREE.KeyframeTrack: Value is not a valid number.",this,o,c),e=!1;break}}return e}optimize(){let e=this.times.slice(),t=this.values.slice(),n=this.getValueSize(),s=this.getInterpolation()===qr,r=e.length-1,a=1;for(let o=1;o<r;++o){let l=!1,c=e[o],u=e[o+1];if(c!==u&&(o!==1||c!==e[0]))if(s)l=!0;else{let h=o*n,f=h-n,d=h+n;for(let g=0;g!==n;++g){let b=t[h+g];if(b!==t[f+g]||b!==t[d+g]){l=!0;break}}}if(l){if(o!==a){e[a]=e[o];let h=o*n,f=a*n;for(let d=0;d!==n;++d)t[f+d]=t[h+d]}++a}}if(r>0){e[a]=e[r];for(let o=r*n,l=a*n,c=0;c!==n;++c)t[l+c]=t[o+c];++a}return a!==e.length?(this.times=e.slice(0,a),this.values=t.slice(0,a*n)):(this.times=e,this.values=t),this}clone(){let e=this.times.slice(),t=this.values.slice(),n=this.constructor,s=new n(this.name,e,t);return s.createInterpolant=this.createInterpolant,s}};$t.prototype.ValueTypeName="";$t.prototype.TimeBufferType=Float32Array;$t.prototype.ValueBufferType=Float32Array;$t.prototype.DefaultInterpolation=Jr;var oi=class extends $t{constructor(e,t,n){super(e,t,n)}};oi.prototype.ValueTypeName="bool";oi.prototype.ValueBufferType=Array;oi.prototype.DefaultInterpolation=Us;oi.prototype.InterpolantFactoryMethodLinear=void 0;oi.prototype.InterpolantFactoryMethodSmooth=void 0;var ma=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}};ma.prototype.ValueTypeName="color";var ga=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}};ga.prototype.ValueTypeName="number";var ba=class extends Ai{constructor(e,t,n,s){super(e,t,n,s)}interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=(n-t)/(s-t),c=e*o;for(let u=c+o;c!==u;c+=4)Gn.slerpFlat(r,0,a,c-o,a,c,l);return r}},ir=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}InterpolantFactoryMethodLinear(e){return new ba(this.times,this.values,this.getValueSize(),e)}};ir.prototype.ValueTypeName="quaternion";ir.prototype.InterpolantFactoryMethodSmooth=void 0;var li=class extends $t{constructor(e,t,n){super(e,t,n)}};li.prototype.ValueTypeName="string";li.prototype.ValueBufferType=Array;li.prototype.DefaultInterpolation=Us;li.prototype.InterpolantFactoryMethodLinear=void 0;li.prototype.InterpolantFactoryMethodSmooth=void 0;var va=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}};va.prototype.ValueTypeName="vector";var Xr={enabled:!1,files:{},add:function(i,e){this.enabled!==!1&&(this.files[i]=e)},get:function(i){if(this.enabled!==!1)return this.files[i]},remove:function(i){delete this.files[i]},clear:function(){this.files={}}},xa=class{constructor(e,t,n){let s=this,r=!1,a=0,o=0,l,c=[];this.onStart=void 0,this.onLoad=e,this.onProgress=t,this.onError=n,this.abortController=new AbortController,this.itemStart=function(u){o++,r===!1&&s.onStart!==void 0&&s.onStart(u,a,o),r=!0},this.itemEnd=function(u){a++,s.onProgress!==void 0&&s.onProgress(u,a,o),a===o&&(r=!1,s.onLoad!==void 0&&s.onLoad())},this.itemError=function(u){s.onError!==void 0&&s.onError(u)},this.resolveURL=function(u){return l?l(u):u},this.setURLModifier=function(u){return l=u,this},this.addHandler=function(u,h){return c.push(u,h),this},this.removeHandler=function(u){let h=c.indexOf(u);return h!==-1&&c.splice(h,2),this},this.getHandler=function(u){for(let h=0,f=c.length;h<f;h+=2){let d=c[h],g=c[h+1];if(d.global&&(d.lastIndex=0),d.test(u))return g}return null},this.abort=function(){return this.abortController.abort(),this.abortController=new AbortController,this}}},Xh=new xa,hs=class{constructor(e){this.manager=e!==void 0?e:Xh,this.crossOrigin="anonymous",this.withCredentials=!1,this.path="",this.resourcePath="",this.requestHeader={}}load(){}loadAsync(e,t){let n=this;return new Promise(function(s,r){n.load(e,s,t,r)})}parse(){}setCrossOrigin(e){return this.crossOrigin=e,this}setWithCredentials(e){return this.withCredentials=e,this}setPath(e){return this.path=e,this}setResourcePath(e){return this.resourcePath=e,this}setRequestHeader(e){return this.requestHeader=e,this}abort(){return this}};hs.DEFAULT_MATERIAL_NAME="__DEFAULT";var Ji=new WeakMap,ya=class extends hs{constructor(e){super(e)}load(e,t,n,s){this.path!==void 0&&(e=this.path+e),e=this.manager.resolveURL(e);let r=this,a=Xr.get(`image:${e}`);if(a!==void 0){if(a.complete===!0)r.manager.itemStart(e),setTimeout(function(){t&&t(a),r.manager.itemEnd(e)},0);else{let h=Ji.get(a);h===void 0&&(h=[],Ji.set(a,h)),h.push({onLoad:t,onError:s})}return a}let o=es("img");function l(){u(),t&&t(this);let h=Ji.get(this)||[];for(let f=0;f<h.length;f++){let d=h[f];d.onLoad&&d.onLoad(this)}Ji.delete(this),r.manager.itemEnd(e)}function c(h){u(),s&&s(h),Xr.remove(`image:${e}`);let f=Ji.get(this)||[];for(let d=0;d<f.length;d++){let g=f[d];g.onError&&g.onError(h)}Ji.delete(this),r.manager.itemError(e),r.manager.itemEnd(e)}function u(){o.removeEventListener("load",l,!1),o.removeEventListener("error",c,!1)}return o.addEventListener("load",l,!1),o.addEventListener("error",c,!1),e.slice(0,5)!=="data:"&&this.crossOrigin!==void 0&&(o.crossOrigin=this.crossOrigin),Xr.add(`image:${e}`,o),r.manager.itemStart(e),o.src=e,o}};var sr=class extends hs{constructor(e){super(e)}load(e,t,n,s){let r=new Bt,a=new ya(this.manager);return a.setCrossOrigin(this.crossOrigin),a.setPath(this.path),a.load(e,function(o){r.image=o,r.needsUpdate=!0,t!==void 0&&t(r)},n,s),r}};var _a=class extends Vs{constructor(e=-1,t=1,n=1,s=-1,r=.1,a=2e3){super(),this.isOrthographicCamera=!0,this.type="OrthographicCamera",this.zoom=1,this.view=null,this.left=e,this.right=t,this.top=n,this.bottom=s,this.near=r,this.far=a,this.updateProjectionMatrix()}copy(e,t){return super.copy(e,t),this.left=e.left,this.right=e.right,this.top=e.top,this.bottom=e.bottom,this.near=e.near,this.far=e.far,this.zoom=e.zoom,this.view=e.view===null?null:Object.assign({},e.view),this}setViewOffset(e,t,n,s,r,a){this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=e,this.view.fullHeight=t,this.view.offsetX=n,this.view.offsetY=s,this.view.width=r,this.view.height=a,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let e=(this.right-this.left)/(2*this.zoom),t=(this.top-this.bottom)/(2*this.zoom),n=(this.right+this.left)/2,s=(this.top+this.bottom)/2,r=n-e,a=n+e,o=s+t,l=s-t;if(this.view!==null&&this.view.enabled){let c=(this.right-this.left)/this.view.fullWidth/this.zoom,u=(this.top-this.bottom)/this.view.fullHeight/this.zoom;r+=c*this.view.offsetX,a=r+c*this.view.width,o-=u*this.view.offsetY,l=o-u*this.view.height}this.projectionMatrix.makeOrthographic(r,a,o,l,this.near,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(e){let t=super.toJSON(e);return t.object.zoom=this.zoom,t.object.left=this.left,t.object.right=this.right,t.object.top=this.top,t.object.bottom=this.bottom,t.object.near=this.near,t.object.far=this.far,this.view!==null&&(t.object.view=Object.assign({},this.view)),t}};var Ma=class extends _t{constructor(e=[]){super(),this.isArrayCamera=!0,this.isMultiViewCamera=!1,this.cameras=e}};var Ul="\\[\\]\\.:\\/",Md=new RegExp("["+Ul+"]","g"),Nl="[^"+Ul+"]",wd="[^"+Ul.replace("\\.","")+"]",Sd=/((?:WC+[\/:])*)/.source.replace("WC",Nl),Ed=/(WCOD+)?/.source.replace("WCOD",wd),Ad=/(?:\.(WC+)(?:\[(.+)\])?)?/.source.replace("WC",Nl),Td=/\.(WC+)(?:\[(.+)\])?/.source.replace("WC",Nl),Rd=new RegExp("^"+Sd+Ed+Ad+Td+"$"),Cd=["material","materials","bones","map"],ml=class{constructor(e,t,n){let s=n||ct.parseTrackName(t);this._targetGroup=e,this._bindings=e.subscribe_(t,s)}getValue(e,t){this.bind();let n=this._targetGroup.nCachedObjects_,s=this._bindings[n];s!==void 0&&s.getValue(e,t)}setValue(e,t){let n=this._bindings;for(let s=this._targetGroup.nCachedObjects_,r=n.length;s!==r;++s)n[s].setValue(e,t)}bind(){let e=this._bindings;for(let t=this._targetGroup.nCachedObjects_,n=e.length;t!==n;++t)e[t].bind()}unbind(){let e=this._bindings;for(let t=this._targetGroup.nCachedObjects_,n=e.length;t!==n;++t)e[t].unbind()}},ct=class i{constructor(e,t,n){this.path=t,this.parsedPath=n||i.parseTrackName(t),this.node=i.findNode(e,this.parsedPath.nodeName),this.rootNode=e,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}static create(e,t,n){return e&&e.isAnimationObjectGroup?new i.Composite(e,t,n):new i(e,t,n)}static sanitizeNodeName(e){return e.replace(/\s/g,"_").replace(Md,"")}static parseTrackName(e){let t=Rd.exec(e);if(t===null)throw new Error("PropertyBinding: Cannot parse trackName: "+e);let n={nodeName:t[2],objectName:t[3],objectIndex:t[4],propertyName:t[5],propertyIndex:t[6]},s=n.nodeName&&n.nodeName.lastIndexOf(".");if(s!==void 0&&s!==-1){let r=n.nodeName.substring(s+1);Cd.indexOf(r)!==-1&&(n.nodeName=n.nodeName.substring(0,s),n.objectName=r)}if(n.propertyName===null||n.propertyName.length===0)throw new Error("PropertyBinding: can not parse propertyName from trackName: "+e);return n}static findNode(e,t){if(t===void 0||t===""||t==="."||t===-1||t===e.name||t===e.uuid)return e;if(e.skeleton){let n=e.skeleton.getBoneByName(t);if(n!==void 0)return n}if(e.children){let n=function(r){for(let a=0;a<r.length;a++){let o=r[a];if(o.name===t||o.uuid===t)return o;let l=n(o.children);if(l)return l}return null},s=n(e.children);if(s)return s}return null}_getValue_unavailable(){}_setValue_unavailable(){}_getValue_direct(e,t){e[t]=this.targetObject[this.propertyName]}_getValue_array(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)e[t++]=n[s]}_getValue_arrayElement(e,t){e[t]=this.resolvedProperty[this.propertyIndex]}_getValue_toArray(e,t){this.resolvedProperty.toArray(e,t)}_setValue_direct(e,t){this.targetObject[this.propertyName]=e[t]}_setValue_direct_setNeedsUpdate(e,t){this.targetObject[this.propertyName]=e[t],this.targetObject.needsUpdate=!0}_setValue_direct_setMatrixWorldNeedsUpdate(e,t){this.targetObject[this.propertyName]=e[t],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_array(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=e[t++]}_setValue_array_setNeedsUpdate(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=e[t++];this.targetObject.needsUpdate=!0}_setValue_array_setMatrixWorldNeedsUpdate(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=e[t++];this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_arrayElement(e,t){this.resolvedProperty[this.propertyIndex]=e[t]}_setValue_arrayElement_setNeedsUpdate(e,t){this.resolvedProperty[this.propertyIndex]=e[t],this.targetObject.needsUpdate=!0}_setValue_arrayElement_setMatrixWorldNeedsUpdate(e,t){this.resolvedProperty[this.propertyIndex]=e[t],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_fromArray(e,t){this.resolvedProperty.fromArray(e,t)}_setValue_fromArray_setNeedsUpdate(e,t){this.resolvedProperty.fromArray(e,t),this.targetObject.needsUpdate=!0}_setValue_fromArray_setMatrixWorldNeedsUpdate(e,t){this.resolvedProperty.fromArray(e,t),this.targetObject.matrixWorldNeedsUpdate=!0}_getValue_unbound(e,t){this.bind(),this.getValue(e,t)}_setValue_unbound(e,t){this.bind(),this.setValue(e,t)}bind(){let e=this.node,t=this.parsedPath,n=t.objectName,s=t.propertyName,r=t.propertyIndex;if(e||(e=i.findNode(this.rootNode,t.nodeName),this.node=e),this.getValue=this._getValue_unavailable,this.setValue=this._setValue_unavailable,!e){console.warn("THREE.PropertyBinding: No target node found for track: "+this.path+".");return}if(n){let c=t.objectIndex;switch(n){case"materials":if(!e.material){console.error("THREE.PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!e.material.materials){console.error("THREE.PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.",this);return}e=e.material.materials;break;case"bones":if(!e.skeleton){console.error("THREE.PropertyBinding: Can not bind to bones as node does not have a skeleton.",this);return}e=e.skeleton.bones;for(let u=0;u<e.length;u++)if(e[u].name===c){c=u;break}break;case"map":if("map"in e){e=e.map;break}if(!e.material){console.error("THREE.PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!e.material.map){console.error("THREE.PropertyBinding: Can not bind to material.map as node.material does not have a map.",this);return}e=e.material.map;break;default:if(e[n]===void 0){console.error("THREE.PropertyBinding: Can not bind to objectName of node undefined.",this);return}e=e[n]}if(c!==void 0){if(e[c]===void 0){console.error("THREE.PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.",this,e);return}e=e[c]}}let a=e[s];if(a===void 0){let c=t.nodeName;console.error("THREE.PropertyBinding: Trying to update property for track: "+c+"."+s+" but it wasn't found.",e);return}let o=this.Versioning.None;this.targetObject=e,e.isMaterial===!0?o=this.Versioning.NeedsUpdate:e.isObject3D===!0&&(o=this.Versioning.MatrixWorldNeedsUpdate);let l=this.BindingType.Direct;if(r!==void 0){if(s==="morphTargetInfluences"){if(!e.geometry){console.error("THREE.PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.",this);return}if(!e.geometry.morphAttributes){console.error("THREE.PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.",this);return}e.morphTargetDictionary[r]!==void 0&&(r=e.morphTargetDictionary[r])}l=this.BindingType.ArrayElement,this.resolvedProperty=a,this.propertyIndex=r}else a.fromArray!==void 0&&a.toArray!==void 0?(l=this.BindingType.HasFromToArray,this.resolvedProperty=a):Array.isArray(a)?(l=this.BindingType.EntireArray,this.resolvedProperty=a):this.propertyName=s;this.getValue=this.GetterByBindingType[l],this.setValue=this.SetterByBindingTypeAndVersioning[l][o]}unbind(){this.node=null,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}};ct.Composite=ml;ct.prototype.BindingType={Direct:0,EntireArray:1,ArrayElement:2,HasFromToArray:3};ct.prototype.Versioning={None:0,NeedsUpdate:1,MatrixWorldNeedsUpdate:2};ct.prototype.GetterByBindingType=[ct.prototype._getValue_direct,ct.prototype._getValue_array,ct.prototype._getValue_arrayElement,ct.prototype._getValue_toArray];ct.prototype.SetterByBindingTypeAndVersioning=[[ct.prototype._setValue_direct,ct.prototype._setValue_direct_setNeedsUpdate,ct.prototype._setValue_direct_setMatrixWorldNeedsUpdate],[ct.prototype._setValue_array,ct.prototype._setValue_array_setNeedsUpdate,ct.prototype._setValue_array_setMatrixWorldNeedsUpdate],[ct.prototype._setValue_arrayElement,ct.prototype._setValue_arrayElement_setNeedsUpdate,ct.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate],[ct.prototype._setValue_fromArray,ct.prototype._setValue_fromArray_setNeedsUpdate,ct.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate]];var rv=new Float32Array(1);var Kc=new Oe,rr=class{constructor(e,t,n=0,s=1/0){this.ray=new wi(e,t),this.near=n,this.far=s,this.camera=null,this.layers=new is,this.params={Mesh:{},Line:{threshold:1},LOD:{},Points:{threshold:1},Sprite:{}}}set(e,t){this.ray.set(e,t)}setFromCamera(e,t){t.isPerspectiveCamera?(this.ray.origin.setFromMatrixPosition(t.matrixWorld),this.ray.direction.set(e.x,e.y,.5).unproject(t).sub(this.ray.origin).normalize(),this.camera=t):t.isOrthographicCamera?(this.ray.origin.set(e.x,e.y,(t.near+t.far)/(t.near-t.far)).unproject(t),this.ray.direction.set(0,0,-1).transformDirection(t.matrixWorld),this.camera=t):console.error("THREE.Raycaster: Unsupported camera type: "+t.type)}setFromXRController(e){return Kc.identity().extractRotation(e.matrixWorld),this.ray.origin.setFromMatrixPosition(e.matrixWorld),this.ray.direction.set(0,0,-1).applyMatrix4(Kc),this}intersectObject(e,t=!0,n=[]){return gl(e,this,n,t),n.sort(Jc),n}intersectObjects(e,t=!0,n=[]){for(let s=0,r=e.length;s<r;s++)gl(e[s],this,n,t);return n.sort(Jc),n}};function Jc(i,e){return i.distance-e.distance}function gl(i,e,t,n){let s=!0;if(i.layers.test(e.layers)&&i.raycast(e,t)===!1&&(s=!1),s===!0&&n===!0){let r=i.children;for(let a=0,o=r.length;a<o;a++)gl(r[a],e,t,!0)}}function zl(i,e,t,n){let s=Pd(n);switch(t){case Rl:return i*e;case ps:return i*e/s.components*s.byteLength;case za:return i*e/s.components*s.byteLength;case Pl:return i*e*2/s.components*s.byteLength;case Oa:return i*e*2/s.components*s.byteLength;case Cl:return i*e*3/s.components*s.byteLength;case on:return i*e*4/s.components*s.byteLength;case ka:return i*e*4/s.components*s.byteLength;case lr:case cr:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*8;case hr:case ur:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*16;case Va:case Ha:return Math.max(i,16)*Math.max(e,8)/4;case Ba:case Ga:return Math.max(i,8)*Math.max(e,8)/2;case Wa:case qa:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*8;case Xa:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*16;case ja:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*16;case Ya:return Math.floor((i+4)/5)*Math.floor((e+3)/4)*16;case Ka:return Math.floor((i+4)/5)*Math.floor((e+4)/5)*16;case Ja:return Math.floor((i+5)/6)*Math.floor((e+4)/5)*16;case Za:return Math.floor((i+5)/6)*Math.floor((e+5)/6)*16;case $a:return Math.floor((i+7)/8)*Math.floor((e+4)/5)*16;case Qa:return Math.floor((i+7)/8)*Math.floor((e+5)/6)*16;case eo:return Math.floor((i+7)/8)*Math.floor((e+7)/8)*16;case to:return Math.floor((i+9)/10)*Math.floor((e+4)/5)*16;case no:return Math.floor((i+9)/10)*Math.floor((e+5)/6)*16;case io:return Math.floor((i+9)/10)*Math.floor((e+7)/8)*16;case so:return Math.floor((i+9)/10)*Math.floor((e+9)/10)*16;case ro:return Math.floor((i+11)/12)*Math.floor((e+9)/10)*16;case ao:return Math.floor((i+11)/12)*Math.floor((e+11)/12)*16;case oo:case lo:case co:return Math.ceil(i/4)*Math.ceil(e/4)*16;case ho:case uo:return Math.ceil(i/4)*Math.ceil(e/4)*8;case fo:case po:return Math.ceil(i/4)*Math.ceil(e/4)*16}throw new Error(`Unable to determine texture byte length for ${t} format.`)}function Pd(i){switch(i){case an:case Sl:return{byteLength:1,components:1};case us:case El:case ui:return{byteLength:2,components:1};case Ua:case Na:return{byteLength:2,components:4};case hi:case Fa:case yn:return{byteLength:4,components:1};case Al:case Tl:return{byteLength:4,components:3}}throw new Error(`Unknown texture type ${i}.`)}typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register",{detail:{revision:"180"}}));typeof window<"u"&&(window.__THREE__?console.warn("WARNING: Multiple instances of Three.js being imported."):window.__THREE__="180");/**
 * @license
 * Copyright 2010-2025 Three.js Authors
 * SPDX-License-Identifier: MIT
 */function gu(){let i=null,e=!1,t=null,n=null;function s(r,a){t(r,a),n=i.requestAnimationFrame(s)}return{start:function(){e!==!0&&t!==null&&(n=i.requestAnimationFrame(s),e=!0)},stop:function(){i.cancelAnimationFrame(n),e=!1},setAnimationLoop:function(r){t=r},setContext:function(r){i=r}}}function Dd(i){let e=new WeakMap;function t(o,l){let c=o.array,u=o.usage,h=c.byteLength,f=i.createBuffer();i.bindBuffer(l,f),i.bufferData(l,c,u),o.onUploadCallback();let d;if(c instanceof Float32Array)d=i.FLOAT;else if(typeof Float16Array<"u"&&c instanceof Float16Array)d=i.HALF_FLOAT;else if(c instanceof Uint16Array)o.isFloat16BufferAttribute?d=i.HALF_FLOAT:d=i.UNSIGNED_SHORT;else if(c instanceof Int16Array)d=i.SHORT;else if(c instanceof Uint32Array)d=i.UNSIGNED_INT;else if(c instanceof Int32Array)d=i.INT;else if(c instanceof Int8Array)d=i.BYTE;else if(c instanceof Uint8Array)d=i.UNSIGNED_BYTE;else if(c instanceof Uint8ClampedArray)d=i.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+c);return{buffer:f,type:d,bytesPerElement:c.BYTES_PER_ELEMENT,version:o.version,size:h}}function n(o,l,c){let u=l.array,h=l.updateRanges;if(i.bindBuffer(c,o),h.length===0)i.bufferSubData(c,0,u);else{h.sort((d,g)=>d.start-g.start);let f=0;for(let d=1;d<h.length;d++){let g=h[f],b=h[d];b.start<=g.start+g.count+1?g.count=Math.max(g.count,b.start+b.count-g.start):(++f,h[f]=b)}h.length=f+1;for(let d=0,g=h.length;d<g;d++){let b=h[d];i.bufferSubData(c,b.start*u.BYTES_PER_ELEMENT,u,b.start,b.count)}l.clearUpdateRanges()}l.onUploadCallback()}function s(o){return o.isInterleavedBufferAttribute&&(o=o.data),e.get(o)}function r(o){o.isInterleavedBufferAttribute&&(o=o.data);let l=e.get(o);l&&(i.deleteBuffer(l.buffer),e.delete(o))}function a(o,l){if(o.isInterleavedBufferAttribute&&(o=o.data),o.isGLBufferAttribute){let u=e.get(o);(!u||u.version<o.version)&&e.set(o,{buffer:o.buffer,type:o.type,bytesPerElement:o.elementSize,version:o.version});return}let c=e.get(o);if(c===void 0)e.set(o,t(o,l));else if(c.version<o.version){if(c.size!==o.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");n(c.buffer,o,l),c.version=o.version}}return{get:s,remove:r,update:a}}var Ld=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,Fd=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,Ud=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,Nd=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,zd=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,Od=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,kd=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,Bd=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,Vd=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec3 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 ).rgb;
	}
#endif`,Gd=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,Hd=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,Wd=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,qd=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,Xd=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,jd=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,Yd=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,Kd=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,Jd=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,Zd=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,$d=`#if defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#elif defined( USE_COLOR )
	diffuseColor.rgb *= vColor;
#endif`,Qd=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR )
	varying vec3 vColor;
#endif`,ep=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec3 vColor;
#endif`,tp=`#if defined( USE_COLOR_ALPHA )
	vColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
	vColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.xyz *= instanceColor.xyz;
#endif
#ifdef USE_BATCHING_COLOR
	vec3 batchingColor = getBatchingColor( getIndirectIndex( gl_DrawID ) );
	vColor.xyz *= batchingColor.xyz;
#endif`,np=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
vec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz );
}
mat3 transposeMat3( const in mat3 m ) {
	mat3 tmp;
	tmp[ 0 ] = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x );
	tmp[ 1 ] = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y );
	tmp[ 2 ] = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z );
	return tmp;
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,ip=`#ifdef ENVMAP_TYPE_CUBE_UV
	#define cubeUV_minMipLevel 4.0
	#define cubeUV_minTileSize 16.0
	float getFace( vec3 direction ) {
		vec3 absDirection = abs( direction );
		float face = - 1.0;
		if ( absDirection.x > absDirection.z ) {
			if ( absDirection.x > absDirection.y )
				face = direction.x > 0.0 ? 0.0 : 3.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		} else {
			if ( absDirection.z > absDirection.y )
				face = direction.z > 0.0 ? 2.0 : 5.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		}
		return face;
	}
	vec2 getUV( vec3 direction, float face ) {
		vec2 uv;
		if ( face == 0.0 ) {
			uv = vec2( direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 1.0 ) {
			uv = vec2( - direction.x, - direction.z ) / abs( direction.y );
		} else if ( face == 2.0 ) {
			uv = vec2( - direction.x, direction.y ) / abs( direction.z );
		} else if ( face == 3.0 ) {
			uv = vec2( - direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 4.0 ) {
			uv = vec2( - direction.x, direction.z ) / abs( direction.y );
		} else {
			uv = vec2( direction.x, direction.y ) / abs( direction.z );
		}
		return 0.5 * ( uv + 1.0 );
	}
	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {
		float face = getFace( direction );
		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
		mipInt = max( mipInt, cubeUV_minMipLevel );
		float faceSize = exp2( mipInt );
		highp vec2 uv = getUV( direction, face ) * ( faceSize - 2.0 ) + 1.0;
		if ( face > 2.0 ) {
			uv.y += faceSize;
			face -= 3.0;
		}
		uv.x += face * faceSize;
		uv.x += filterInt * 3.0 * cubeUV_minTileSize;
		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );
		uv.x *= CUBEUV_TEXEL_WIDTH;
		uv.y *= CUBEUV_TEXEL_HEIGHT;
		#ifdef texture2DGradEXT
			return texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) ).rgb;
		#else
			return texture2D( envMap, uv ).rgb;
		#endif
	}
	#define cubeUV_r0 1.0
	#define cubeUV_m0 - 2.0
	#define cubeUV_r1 0.8
	#define cubeUV_m1 - 1.0
	#define cubeUV_r4 0.4
	#define cubeUV_m4 2.0
	#define cubeUV_r5 0.305
	#define cubeUV_m5 3.0
	#define cubeUV_r6 0.21
	#define cubeUV_m6 4.0
	float roughnessToMip( float roughness ) {
		float mip = 0.0;
		if ( roughness >= cubeUV_r1 ) {
			mip = ( cubeUV_r0 - roughness ) * ( cubeUV_m1 - cubeUV_m0 ) / ( cubeUV_r0 - cubeUV_r1 ) + cubeUV_m0;
		} else if ( roughness >= cubeUV_r4 ) {
			mip = ( cubeUV_r1 - roughness ) * ( cubeUV_m4 - cubeUV_m1 ) / ( cubeUV_r1 - cubeUV_r4 ) + cubeUV_m1;
		} else if ( roughness >= cubeUV_r5 ) {
			mip = ( cubeUV_r4 - roughness ) * ( cubeUV_m5 - cubeUV_m4 ) / ( cubeUV_r4 - cubeUV_r5 ) + cubeUV_m4;
		} else if ( roughness >= cubeUV_r6 ) {
			mip = ( cubeUV_r5 - roughness ) * ( cubeUV_m6 - cubeUV_m5 ) / ( cubeUV_r5 - cubeUV_r6 ) + cubeUV_m5;
		} else {
			mip = - 2.0 * log2( 1.16 * roughness );		}
		return mip;
	}
	vec4 textureCubeUV( sampler2D envMap, vec3 sampleDir, float roughness ) {
		float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
		float mipF = fract( mip );
		float mipInt = floor( mip );
		vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );
		if ( mipF == 0.0 ) {
			return vec4( color0, 1.0 );
		} else {
			vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );
			return vec4( mix( color0, color1, mipF ), 1.0 );
		}
	}
#endif`,sp=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
	#ifdef FLIP_SIDED
		transformedTangent = - transformedTangent;
	#endif
#endif`,rp=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,ap=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,op=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,lp=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,cp="gl_FragColor = linearToOutputTexel( gl_FragColor );",hp=`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,up=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * vec3( flipEnvMap * reflectVec.x, reflectVec.yz ) );
	#else
		vec4 envColor = vec4( 0.0 );
	#endif
	#ifdef ENVMAP_BLENDING_MULTIPLY
		outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_MIX )
		outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_ADD )
		outgoingLight += envColor.xyz * specularStrength * reflectivity;
	#endif
#endif`,fp=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform float flipEnvMap;
	uniform mat3 envMapRotation;
	#ifdef ENVMAP_TYPE_CUBE
		uniform samplerCube envMap;
	#else
		uniform sampler2D envMap;
	#endif
	
#endif`,dp=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,pp=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,mp=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,gp=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,bp=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,vp=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,xp=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,yp=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,_p=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,Mp=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,wp=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,Sp=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif`,Ep=`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, roughness * roughness) );
			reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_CUBE_UV
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
#endif`,Ap=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,Tp=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,Rp=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,Cp=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,Pp=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb * ( 1.0 - metalnessFactor );
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.0525 );material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = mix( min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.07, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,Ip=`struct PhysicalMaterial {
	vec3 diffuseColor;
	float roughness;
	vec3 specularColor;
	float specularF90;
	float dispersion;
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		float v = 0.5 / ( gv + gl );
		return saturate(v);
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = material.clearcoatRoughness;
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColor;
	float f90 = material.specularF90;
	float roughness = material.roughness;
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float V = V_GGX_SmithCorrelated_Anisotropic( material.alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( material.alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transposeMat3( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;
	float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;
	float DG = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );
	return saturate( DG * RECIPROCAL_PI );
}
vec2 DFGApprox( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	const vec4 c0 = vec4( - 1, - 0.0275, - 0.572, 0.022 );
	const vec4 c1 = vec4( 1, 0.0425, 1.04, - 0.04 );
	vec4 r = roughness * c0 + c1;
	float a004 = min( r.x * r.x, exp2( - 9.28 * dotNV ) ) * r.x + r.y;
	vec2 fab = vec2( - 1.04, 1.04 ) * a004 + r.zw;
	return fab;
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColor * t2.x + ( vec3( 1.0 ) - material.specularColor ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseColor * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
	#endif
	reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
	#endif
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnel, material.roughness, singleScattering, multiScattering );
	#else
		computeMultiscattering( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.roughness, singleScattering, multiScattering );
	#endif
	vec3 totalScattering = singleScattering + multiScattering;
	vec3 diffuse = material.diffuseColor * ( 1.0 - max( max( totalScattering.r, totalScattering.g ), totalScattering.b ) );
	reflectedLight.indirectSpecular += radiance * singleScattering;
	reflectedLight.indirectSpecular += multiScattering * cosineWeightedIrradiance;
	reflectedLight.indirectDiffuse += diffuse * cosineWeightedIrradiance;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,Dp=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );
	}
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,Lp=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
		iblIrradiance += getIBLIrradiance( geometryNormal );
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,Fp=`#if defined( RE_IndirectDiffuse )
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,Up=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,Np=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,zp=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Op=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,kp=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,Bp=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,Vp=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,Gp=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,Hp=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,Wp=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,qp=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,Xp=`#if defined( USE_MORPHCOLORS )
	vColor *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,jp=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Yp=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,Kp=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Jp=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,Zp=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,$p=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Qp=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,em=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
	#endif
#endif`,tm=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,nm=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,im=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,sm=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,rm=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,am=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,om=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return depth * ( near - far ) - near;
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return ( near * far ) / ( ( far - near ) * depth - far );
}`,lm=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,cm=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,hm=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,um=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,fm=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,dm=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,pm=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform sampler2D pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	float texture2DCompare( sampler2D depths, vec2 uv, float compare ) {
		float depth = unpackRGBAToDepth( texture2D( depths, uv ) );
		#ifdef USE_REVERSED_DEPTH_BUFFER
			return step( depth, compare );
		#else
			return step( compare, depth );
		#endif
	}
	vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {
		return unpackRGBATo2Half( texture2D( shadow, uv ) );
	}
	float VSMShadow( sampler2D shadow, vec2 uv, float compare ) {
		float occlusion = 1.0;
		vec2 distribution = texture2DDistribution( shadow, uv );
		#ifdef USE_REVERSED_DEPTH_BUFFER
			float hard_shadow = step( distribution.x, compare );
		#else
			float hard_shadow = step( compare, distribution.x );
		#endif
		if ( hard_shadow != 1.0 ) {
			float distance = compare - distribution.x;
			float variance = max( 0.00000, distribution.y * distribution.y );
			float softness_probability = variance / (variance + distance * distance );			softness_probability = clamp( ( softness_probability - 0.3 ) / ( 0.95 - 0.3 ), 0.0, 1.0 );			occlusion = clamp( max( hard_shadow, softness_probability ), 0.0, 1.0 );
		}
		return occlusion;
	}
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		float shadow = 1.0;
		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;
		bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
		bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
		if ( frustumTest ) {
		#if defined( SHADOWMAP_TYPE_PCF )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx0 = - texelSize.x * shadowRadius;
			float dy0 = - texelSize.y * shadowRadius;
			float dx1 = + texelSize.x * shadowRadius;
			float dy1 = + texelSize.y * shadowRadius;
			float dx2 = dx0 / 2.0;
			float dy2 = dy0 / 2.0;
			float dx3 = dx1 / 2.0;
			float dy3 = dy1 / 2.0;
			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy1 ), shadowCoord.z )
			) * ( 1.0 / 17.0 );
		#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx = texelSize.x;
			float dy = texelSize.y;
			vec2 uv = shadowCoord.xy;
			vec2 f = fract( uv * shadowMapSize + 0.5 );
			uv -= f * texelSize;
			shadow = (
				texture2DCompare( shadowMap, uv, shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, 0.0 ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 0.0 ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, dy ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 0.0, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( texture2DCompare( shadowMap, uv + vec2( dx, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( dx, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( mix( texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ),
						  f.x ),
					 mix( texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 2.0 * dy ), shadowCoord.z ),
						  f.x ),
					 f.y )
			) * ( 1.0 / 9.0 );
		#elif defined( SHADOWMAP_TYPE_VSM )
			shadow = VSMShadow( shadowMap, shadowCoord.xy, shadowCoord.z );
		#else
			shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );
		#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	vec2 cubeToUV( vec3 v, float texelSizeY ) {
		vec3 absV = abs( v );
		float scaleToCube = 1.0 / max( absV.x, max( absV.y, absV.z ) );
		absV *= scaleToCube;
		v *= scaleToCube * ( 1.0 - 2.0 * texelSizeY );
		vec2 planar = v.xy;
		float almostATexel = 1.5 * texelSizeY;
		float almostOne = 1.0 - almostATexel;
		if ( absV.z >= almostOne ) {
			if ( v.z > 0.0 )
				planar.x = 4.0 - v.x;
		} else if ( absV.x >= almostOne ) {
			float signX = sign( v.x );
			planar.x = v.z * signX + 2.0 * signX;
		} else if ( absV.y >= almostOne ) {
			float signY = sign( v.y );
			planar.x = v.x + 2.0 * signY + 2.0;
			planar.y = v.z * signY - 2.0;
		}
		return vec2( 0.125, 0.25 ) * planar + vec2( 0.375, 0.75 );
	}
	float getPointShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		
		float lightToPositionLength = length( lightToPosition );
		if ( lightToPositionLength - shadowCameraFar <= 0.0 && lightToPositionLength - shadowCameraNear >= 0.0 ) {
			float dp = ( lightToPositionLength - shadowCameraNear ) / ( shadowCameraFar - shadowCameraNear );			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			vec2 texelSize = vec2( 1.0 ) / ( shadowMapSize * vec2( 4.0, 2.0 ) );
			#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT ) || defined( SHADOWMAP_TYPE_VSM )
				vec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;
				shadow = (
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxx, texelSize.y ), dp )
				) * ( 1.0 / 9.0 );
			#else
				shadow = texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp );
			#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
#endif`,mm=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,gm=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	vec3 shadowWorldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,bm=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,vm=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,xm=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,ym=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,_m=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,Mm=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,wm=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,Sm=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,Em=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,Am=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = inverseTransformDirection( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseColor, material.specularColor, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,Tm=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		#else
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,Rm=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Cm=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Pm=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,Im=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`,Dm=`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,Lm=`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Fm=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,Um=`#ifdef ENVMAP_TYPE_CUBE
	uniform samplerCube envMap;
#elif defined( ENVMAP_TYPE_CUBE_UV )
	uniform sampler2D envMap;
#endif
uniform float flipEnvMap;
uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <cube_uv_reflection_fragment>
void main() {
	#ifdef ENVMAP_TYPE_CUBE
		vec4 texColor = textureCube( envMap, backgroundRotation * vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) );
	#elif defined( ENVMAP_TYPE_CUBE_UV )
		vec4 texColor = textureCubeUV( envMap, backgroundRotation * vWorldDirection, backgroundBlurriness );
	#else
		vec4 texColor = vec4( 0.0, 0.0, 0.0, 1.0 );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Nm=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,zm=`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Om=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,km=`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	#ifdef USE_REVERSED_DEPTH_BUFFER
		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];
	#else
		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;
	#endif
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,Bm=`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,Vm=`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main () {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = packDepthToRGBA( dist );
}`,Gm=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,Hm=`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Wm=`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,qm=`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,Xm=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,jm=`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Ym=`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Km=`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Jm=`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,Zm=`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,$m=`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,Qm=`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <packing>
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( packNormalToRGB( normal ), diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,eg=`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,tg=`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,ng=`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,ig=`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
		float sheenEnergyComp = 1.0 - 0.157 * max3( material.sheenColor );
		outgoingLight = outgoingLight * sheenEnergyComp + sheenSpecularDirect + sheenSpecularIndirect;
	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,sg=`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,rg=`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,ag=`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,og=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,lg=`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,cg=`uniform vec3 color;
uniform float opacity;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,hg=`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,ug=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,Be={alphahash_fragment:Ld,alphahash_pars_fragment:Fd,alphamap_fragment:Ud,alphamap_pars_fragment:Nd,alphatest_fragment:zd,alphatest_pars_fragment:Od,aomap_fragment:kd,aomap_pars_fragment:Bd,batching_pars_vertex:Vd,batching_vertex:Gd,begin_vertex:Hd,beginnormal_vertex:Wd,bsdfs:qd,iridescence_fragment:Xd,bumpmap_pars_fragment:jd,clipping_planes_fragment:Yd,clipping_planes_pars_fragment:Kd,clipping_planes_pars_vertex:Jd,clipping_planes_vertex:Zd,color_fragment:$d,color_pars_fragment:Qd,color_pars_vertex:ep,color_vertex:tp,common:np,cube_uv_reflection_fragment:ip,defaultnormal_vertex:sp,displacementmap_pars_vertex:rp,displacementmap_vertex:ap,emissivemap_fragment:op,emissivemap_pars_fragment:lp,colorspace_fragment:cp,colorspace_pars_fragment:hp,envmap_fragment:up,envmap_common_pars_fragment:fp,envmap_pars_fragment:dp,envmap_pars_vertex:pp,envmap_physical_pars_fragment:Ep,envmap_vertex:mp,fog_vertex:gp,fog_pars_vertex:bp,fog_fragment:vp,fog_pars_fragment:xp,gradientmap_pars_fragment:yp,lightmap_pars_fragment:_p,lights_lambert_fragment:Mp,lights_lambert_pars_fragment:wp,lights_pars_begin:Sp,lights_toon_fragment:Ap,lights_toon_pars_fragment:Tp,lights_phong_fragment:Rp,lights_phong_pars_fragment:Cp,lights_physical_fragment:Pp,lights_physical_pars_fragment:Ip,lights_fragment_begin:Dp,lights_fragment_maps:Lp,lights_fragment_end:Fp,logdepthbuf_fragment:Up,logdepthbuf_pars_fragment:Np,logdepthbuf_pars_vertex:zp,logdepthbuf_vertex:Op,map_fragment:kp,map_pars_fragment:Bp,map_particle_fragment:Vp,map_particle_pars_fragment:Gp,metalnessmap_fragment:Hp,metalnessmap_pars_fragment:Wp,morphinstance_vertex:qp,morphcolor_vertex:Xp,morphnormal_vertex:jp,morphtarget_pars_vertex:Yp,morphtarget_vertex:Kp,normal_fragment_begin:Jp,normal_fragment_maps:Zp,normal_pars_fragment:$p,normal_pars_vertex:Qp,normal_vertex:em,normalmap_pars_fragment:tm,clearcoat_normal_fragment_begin:nm,clearcoat_normal_fragment_maps:im,clearcoat_pars_fragment:sm,iridescence_pars_fragment:rm,opaque_fragment:am,packing:om,premultiplied_alpha_fragment:lm,project_vertex:cm,dithering_fragment:hm,dithering_pars_fragment:um,roughnessmap_fragment:fm,roughnessmap_pars_fragment:dm,shadowmap_pars_fragment:pm,shadowmap_pars_vertex:mm,shadowmap_vertex:gm,shadowmask_pars_fragment:bm,skinbase_vertex:vm,skinning_pars_vertex:xm,skinning_vertex:ym,skinnormal_vertex:_m,specularmap_fragment:Mm,specularmap_pars_fragment:wm,tonemapping_fragment:Sm,tonemapping_pars_fragment:Em,transmission_fragment:Am,transmission_pars_fragment:Tm,uv_pars_fragment:Rm,uv_pars_vertex:Cm,uv_vertex:Pm,worldpos_vertex:Im,background_vert:Dm,background_frag:Lm,backgroundCube_vert:Fm,backgroundCube_frag:Um,cube_vert:Nm,cube_frag:zm,depth_vert:Om,depth_frag:km,distanceRGBA_vert:Bm,distanceRGBA_frag:Vm,equirect_vert:Gm,equirect_frag:Hm,linedashed_vert:Wm,linedashed_frag:qm,meshbasic_vert:Xm,meshbasic_frag:jm,meshlambert_vert:Ym,meshlambert_frag:Km,meshmatcap_vert:Jm,meshmatcap_frag:Zm,meshnormal_vert:$m,meshnormal_frag:Qm,meshphong_vert:eg,meshphong_frag:tg,meshphysical_vert:ng,meshphysical_frag:ig,meshtoon_vert:sg,meshtoon_frag:rg,points_vert:ag,points_frag:og,shadow_vert:lg,shadow_frag:cg,sprite_vert:hg,sprite_frag:ug},oe={common:{diffuse:{value:new Ge(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new Ne},alphaMap:{value:null},alphaMapTransform:{value:new Ne},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new Ne}},envmap:{envMap:{value:null},envMapRotation:{value:new Ne},flipEnvMap:{value:-1},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new Ne}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new Ne}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new Ne},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new Ne},normalScale:{value:new xe(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new Ne},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new Ne}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new Ne}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new Ne}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new Ge(16777215)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMap:{value:[]},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotShadowMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMap:{value:[]},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null}},points:{diffuse:{value:new Ge(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new Ne},alphaTest:{value:0},uvTransform:{value:new Ne}},sprite:{diffuse:{value:new Ge(16777215)},opacity:{value:1},center:{value:new xe(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new Ne},alphaMap:{value:null},alphaMapTransform:{value:new Ne},alphaTest:{value:0}}},Pn={basic:{uniforms:Nt([oe.common,oe.specularmap,oe.envmap,oe.aomap,oe.lightmap,oe.fog]),vertexShader:Be.meshbasic_vert,fragmentShader:Be.meshbasic_frag},lambert:{uniforms:Nt([oe.common,oe.specularmap,oe.envmap,oe.aomap,oe.lightmap,oe.emissivemap,oe.bumpmap,oe.normalmap,oe.displacementmap,oe.fog,oe.lights,{emissive:{value:new Ge(0)}}]),vertexShader:Be.meshlambert_vert,fragmentShader:Be.meshlambert_frag},phong:{uniforms:Nt([oe.common,oe.specularmap,oe.envmap,oe.aomap,oe.lightmap,oe.emissivemap,oe.bumpmap,oe.normalmap,oe.displacementmap,oe.fog,oe.lights,{emissive:{value:new Ge(0)},specular:{value:new Ge(1118481)},shininess:{value:30}}]),vertexShader:Be.meshphong_vert,fragmentShader:Be.meshphong_frag},standard:{uniforms:Nt([oe.common,oe.envmap,oe.aomap,oe.lightmap,oe.emissivemap,oe.bumpmap,oe.normalmap,oe.displacementmap,oe.roughnessmap,oe.metalnessmap,oe.fog,oe.lights,{emissive:{value:new Ge(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:Be.meshphysical_vert,fragmentShader:Be.meshphysical_frag},toon:{uniforms:Nt([oe.common,oe.aomap,oe.lightmap,oe.emissivemap,oe.bumpmap,oe.normalmap,oe.displacementmap,oe.gradientmap,oe.fog,oe.lights,{emissive:{value:new Ge(0)}}]),vertexShader:Be.meshtoon_vert,fragmentShader:Be.meshtoon_frag},matcap:{uniforms:Nt([oe.common,oe.bumpmap,oe.normalmap,oe.displacementmap,oe.fog,{matcap:{value:null}}]),vertexShader:Be.meshmatcap_vert,fragmentShader:Be.meshmatcap_frag},points:{uniforms:Nt([oe.points,oe.fog]),vertexShader:Be.points_vert,fragmentShader:Be.points_frag},dashed:{uniforms:Nt([oe.common,oe.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:Be.linedashed_vert,fragmentShader:Be.linedashed_frag},depth:{uniforms:Nt([oe.common,oe.displacementmap]),vertexShader:Be.depth_vert,fragmentShader:Be.depth_frag},normal:{uniforms:Nt([oe.common,oe.bumpmap,oe.normalmap,oe.displacementmap,{opacity:{value:1}}]),vertexShader:Be.meshnormal_vert,fragmentShader:Be.meshnormal_frag},sprite:{uniforms:Nt([oe.sprite,oe.fog]),vertexShader:Be.sprite_vert,fragmentShader:Be.sprite_frag},background:{uniforms:{uvTransform:{value:new Ne},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:Be.background_vert,fragmentShader:Be.background_frag},backgroundCube:{uniforms:{envMap:{value:null},flipEnvMap:{value:-1},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new Ne}},vertexShader:Be.backgroundCube_vert,fragmentShader:Be.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:Be.cube_vert,fragmentShader:Be.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:Be.equirect_vert,fragmentShader:Be.equirect_frag},distanceRGBA:{uniforms:Nt([oe.common,oe.displacementmap,{referencePosition:{value:new L},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:Be.distanceRGBA_vert,fragmentShader:Be.distanceRGBA_frag},shadow:{uniforms:Nt([oe.lights,oe.fog,{color:{value:new Ge(0)},opacity:{value:1}}]),vertexShader:Be.shadow_vert,fragmentShader:Be.shadow_frag}};Pn.physical={uniforms:Nt([Pn.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new Ne},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new Ne},clearcoatNormalScale:{value:new xe(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new Ne},dispersion:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new Ne},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new Ne},sheen:{value:0},sheenColor:{value:new Ge(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new Ne},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new Ne},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new Ne},transmissionSamplerSize:{value:new xe},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new Ne},attenuationDistance:{value:0},attenuationColor:{value:new Ge(0)},specularColor:{value:new Ge(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new Ne},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new Ne},anisotropyVector:{value:new xe},anisotropyMap:{value:null},anisotropyMapTransform:{value:new Ne}}]),vertexShader:Be.meshphysical_vert,fragmentShader:Be.meshphysical_frag};var go={r:0,b:0,g:0},Pi=new Tn,fg=new Oe;function dg(i,e,t,n,s,r,a){let o=new Ge(0),l=r===!0?0:1,c,u,h=null,f=0,d=null;function g(x){let v=x.isScene===!0?x.background:null;return v&&v.isTexture&&(v=(x.backgroundBlurriness>0?t:e).get(v)),v}function b(x){let v=!1,S=g(x);S===null?p(o,l):S&&S.isColor&&(p(S,1),v=!0);let A=i.xr.getEnvironmentBlendMode();A==="additive"?n.buffers.color.setClear(0,0,0,1,a):A==="alpha-blend"&&n.buffers.color.setClear(0,0,0,0,a),(i.autoClear||v)&&(n.buffers.depth.setTest(!0),n.buffers.depth.setMask(!0),n.buffers.color.setMask(!0),i.clear(i.autoClearColor,i.autoClearDepth,i.autoClearStencil))}function m(x,v){let S=g(v);S&&(S.isCubeTexture||S.mapping===ar)?(u===void 0&&(u=new Ye(new ss(1,1,1),new at({name:"BackgroundCubeMaterial",uniforms:Ci(Pn.backgroundCube.uniforms),vertexShader:Pn.backgroundCube.vertexShader,fragmentShader:Pn.backgroundCube.fragmentShader,side:It,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),u.geometry.deleteAttribute("normal"),u.geometry.deleteAttribute("uv"),u.onBeforeRender=function(A,R,P){this.matrixWorld.copyPosition(P.matrixWorld)},Object.defineProperty(u.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),s.update(u)),Pi.copy(v.backgroundRotation),Pi.x*=-1,Pi.y*=-1,Pi.z*=-1,S.isCubeTexture&&S.isRenderTargetTexture===!1&&(Pi.y*=-1,Pi.z*=-1),u.material.uniforms.envMap.value=S,u.material.uniforms.flipEnvMap.value=S.isCubeTexture&&S.isRenderTargetTexture===!1?-1:1,u.material.uniforms.backgroundBlurriness.value=v.backgroundBlurriness,u.material.uniforms.backgroundIntensity.value=v.backgroundIntensity,u.material.uniforms.backgroundRotation.value.setFromMatrix4(fg.makeRotationFromEuler(Pi)),u.material.toneMapped=Ke.getTransfer(S.colorSpace)!==tt,(h!==S||f!==S.version||d!==i.toneMapping)&&(u.material.needsUpdate=!0,h=S,f=S.version,d=i.toneMapping),u.layers.enableAll(),x.unshift(u,u.geometry,u.material,0,0,null)):S&&S.isTexture&&(c===void 0&&(c=new Ye(new vn(2,2),new at({name:"BackgroundMaterial",uniforms:Ci(Pn.background.uniforms),vertexShader:Pn.background.vertexShader,fragmentShader:Pn.background.fragmentShader,side:pn,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),c.geometry.deleteAttribute("normal"),Object.defineProperty(c.material,"map",{get:function(){return this.uniforms.t2D.value}}),s.update(c)),c.material.uniforms.t2D.value=S,c.material.uniforms.backgroundIntensity.value=v.backgroundIntensity,c.material.toneMapped=Ke.getTransfer(S.colorSpace)!==tt,S.matrixAutoUpdate===!0&&S.updateMatrix(),c.material.uniforms.uvTransform.value.copy(S.matrix),(h!==S||f!==S.version||d!==i.toneMapping)&&(c.material.needsUpdate=!0,h=S,f=S.version,d=i.toneMapping),c.layers.enableAll(),x.unshift(c,c.geometry,c.material,0,0,null))}function p(x,v){x.getRGB(go,Ll(i)),n.buffers.color.setClear(go.r,go.g,go.b,v,a)}function _(){u!==void 0&&(u.geometry.dispose(),u.material.dispose(),u=void 0),c!==void 0&&(c.geometry.dispose(),c.material.dispose(),c=void 0)}return{getClearColor:function(){return o},setClearColor:function(x,v=1){o.set(x),l=v,p(o,l)},getClearAlpha:function(){return l},setClearAlpha:function(x){l=x,p(o,l)},render:b,addToRenderList:m,dispose:_}}function pg(i,e){let t=i.getParameter(i.MAX_VERTEX_ATTRIBS),n={},s=f(null),r=s,a=!1;function o(M,C,U,k,N){let W=!1,D=h(k,U,C);r!==D&&(r=D,c(r.object)),W=d(M,k,U,N),W&&g(M,k,U,N),N!==null&&e.update(N,i.ELEMENT_ARRAY_BUFFER),(W||a)&&(a=!1,v(M,C,U,k),N!==null&&i.bindBuffer(i.ELEMENT_ARRAY_BUFFER,e.get(N).buffer))}function l(){return i.createVertexArray()}function c(M){return i.bindVertexArray(M)}function u(M){return i.deleteVertexArray(M)}function h(M,C,U){let k=U.wireframe===!0,N=n[M.id];N===void 0&&(N={},n[M.id]=N);let W=N[C.id];W===void 0&&(W={},N[C.id]=W);let D=W[k];return D===void 0&&(D=f(l()),W[k]=D),D}function f(M){let C=[],U=[],k=[];for(let N=0;N<t;N++)C[N]=0,U[N]=0,k[N]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:C,enabledAttributes:U,attributeDivisors:k,object:M,attributes:{},index:null}}function d(M,C,U,k){let N=r.attributes,W=C.attributes,D=0,Y=U.getAttributes();for(let V in Y)if(Y[V].location>=0){let ie=N[V],re=W[V];if(re===void 0&&(V==="instanceMatrix"&&M.instanceMatrix&&(re=M.instanceMatrix),V==="instanceColor"&&M.instanceColor&&(re=M.instanceColor)),ie===void 0||ie.attribute!==re||re&&ie.data!==re.data)return!0;D++}return r.attributesNum!==D||r.index!==k}function g(M,C,U,k){let N={},W=C.attributes,D=0,Y=U.getAttributes();for(let V in Y)if(Y[V].location>=0){let ie=W[V];ie===void 0&&(V==="instanceMatrix"&&M.instanceMatrix&&(ie=M.instanceMatrix),V==="instanceColor"&&M.instanceColor&&(ie=M.instanceColor));let re={};re.attribute=ie,ie&&ie.data&&(re.data=ie.data),N[V]=re,D++}r.attributes=N,r.attributesNum=D,r.index=k}function b(){let M=r.newAttributes;for(let C=0,U=M.length;C<U;C++)M[C]=0}function m(M){p(M,0)}function p(M,C){let U=r.newAttributes,k=r.enabledAttributes,N=r.attributeDivisors;U[M]=1,k[M]===0&&(i.enableVertexAttribArray(M),k[M]=1),N[M]!==C&&(i.vertexAttribDivisor(M,C),N[M]=C)}function _(){let M=r.newAttributes,C=r.enabledAttributes;for(let U=0,k=C.length;U<k;U++)C[U]!==M[U]&&(i.disableVertexAttribArray(U),C[U]=0)}function x(M,C,U,k,N,W,D){D===!0?i.vertexAttribIPointer(M,C,U,N,W):i.vertexAttribPointer(M,C,U,k,N,W)}function v(M,C,U,k){b();let N=k.attributes,W=U.getAttributes(),D=C.defaultAttributeValues;for(let Y in W){let V=W[Y];if(V.location>=0){let Z=N[Y];if(Z===void 0&&(Y==="instanceMatrix"&&M.instanceMatrix&&(Z=M.instanceMatrix),Y==="instanceColor"&&M.instanceColor&&(Z=M.instanceColor)),Z!==void 0){let ie=Z.normalized,re=Z.itemSize,Re=e.get(Z);if(Re===void 0)continue;let Xe=Re.buffer,et=Re.type,Ve=Re.bytesPerElement,j=et===i.INT||et===i.UNSIGNED_INT||Z.gpuType===Fa;if(Z.isInterleavedBufferAttribute){let J=Z.data,fe=J.stride,Pe=Z.offset;if(J.isInstancedInterleavedBuffer){for(let ye=0;ye<V.locationSize;ye++)p(V.location+ye,J.meshPerAttribute);M.isInstancedMesh!==!0&&k._maxInstanceCount===void 0&&(k._maxInstanceCount=J.meshPerAttribute*J.count)}else for(let ye=0;ye<V.locationSize;ye++)m(V.location+ye);i.bindBuffer(i.ARRAY_BUFFER,Xe);for(let ye=0;ye<V.locationSize;ye++)x(V.location+ye,re/V.locationSize,et,ie,fe*Ve,(Pe+re/V.locationSize*ye)*Ve,j)}else{if(Z.isInstancedBufferAttribute){for(let J=0;J<V.locationSize;J++)p(V.location+J,Z.meshPerAttribute);M.isInstancedMesh!==!0&&k._maxInstanceCount===void 0&&(k._maxInstanceCount=Z.meshPerAttribute*Z.count)}else for(let J=0;J<V.locationSize;J++)m(V.location+J);i.bindBuffer(i.ARRAY_BUFFER,Xe);for(let J=0;J<V.locationSize;J++)x(V.location+J,re/V.locationSize,et,ie,re*Ve,re/V.locationSize*J*Ve,j)}}else if(D!==void 0){let ie=D[Y];if(ie!==void 0)switch(ie.length){case 2:i.vertexAttrib2fv(V.location,ie);break;case 3:i.vertexAttrib3fv(V.location,ie);break;case 4:i.vertexAttrib4fv(V.location,ie);break;default:i.vertexAttrib1fv(V.location,ie)}}}}_()}function S(){P();for(let M in n){let C=n[M];for(let U in C){let k=C[U];for(let N in k)u(k[N].object),delete k[N];delete C[U]}delete n[M]}}function A(M){if(n[M.id]===void 0)return;let C=n[M.id];for(let U in C){let k=C[U];for(let N in k)u(k[N].object),delete k[N];delete C[U]}delete n[M.id]}function R(M){for(let C in n){let U=n[C];if(U[M.id]===void 0)continue;let k=U[M.id];for(let N in k)u(k[N].object),delete k[N];delete U[M.id]}}function P(){w(),a=!0,r!==s&&(r=s,c(r.object))}function w(){s.geometry=null,s.program=null,s.wireframe=!1}return{setup:o,reset:P,resetDefaultState:w,dispose:S,releaseStatesOfGeometry:A,releaseStatesOfProgram:R,initAttributes:b,enableAttribute:m,disableUnusedAttributes:_}}function mg(i,e,t){let n;function s(c){n=c}function r(c,u){i.drawArrays(n,c,u),t.update(u,n,1)}function a(c,u,h){h!==0&&(i.drawArraysInstanced(n,c,u,h),t.update(u,n,h))}function o(c,u,h){if(h===0)return;e.get("WEBGL_multi_draw").multiDrawArraysWEBGL(n,c,0,u,0,h);let d=0;for(let g=0;g<h;g++)d+=u[g];t.update(d,n,1)}function l(c,u,h,f){if(h===0)return;let d=e.get("WEBGL_multi_draw");if(d===null)for(let g=0;g<c.length;g++)a(c[g],u[g],f[g]);else{d.multiDrawArraysInstancedWEBGL(n,c,0,u,0,f,0,h);let g=0;for(let b=0;b<h;b++)g+=u[b]*f[b];t.update(g,n,1)}}this.setMode=s,this.render=r,this.renderInstances=a,this.renderMultiDraw=o,this.renderMultiDrawInstances=l}function gg(i,e,t,n){let s;function r(){if(s!==void 0)return s;if(e.has("EXT_texture_filter_anisotropic")===!0){let R=e.get("EXT_texture_filter_anisotropic");s=i.getParameter(R.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else s=0;return s}function a(R){return!(R!==on&&n.convert(R)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_FORMAT))}function o(R){let P=R===ui&&(e.has("EXT_color_buffer_half_float")||e.has("EXT_color_buffer_float"));return!(R!==an&&n.convert(R)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_TYPE)&&R!==yn&&!P)}function l(R){if(R==="highp"){if(i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.HIGH_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.HIGH_FLOAT).precision>0)return"highp";R="mediump"}return R==="mediump"&&i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.MEDIUM_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let c=t.precision!==void 0?t.precision:"highp",u=l(c);u!==c&&(console.warn("THREE.WebGLRenderer:",c,"not supported, using",u,"instead."),c=u);let h=t.logarithmicDepthBuffer===!0,f=t.reversedDepthBuffer===!0&&e.has("EXT_clip_control"),d=i.getParameter(i.MAX_TEXTURE_IMAGE_UNITS),g=i.getParameter(i.MAX_VERTEX_TEXTURE_IMAGE_UNITS),b=i.getParameter(i.MAX_TEXTURE_SIZE),m=i.getParameter(i.MAX_CUBE_MAP_TEXTURE_SIZE),p=i.getParameter(i.MAX_VERTEX_ATTRIBS),_=i.getParameter(i.MAX_VERTEX_UNIFORM_VECTORS),x=i.getParameter(i.MAX_VARYING_VECTORS),v=i.getParameter(i.MAX_FRAGMENT_UNIFORM_VECTORS),S=g>0,A=i.getParameter(i.MAX_SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:r,getMaxPrecision:l,textureFormatReadable:a,textureTypeReadable:o,precision:c,logarithmicDepthBuffer:h,reversedDepthBuffer:f,maxTextures:d,maxVertexTextures:g,maxTextureSize:b,maxCubemapSize:m,maxAttributes:p,maxVertexUniforms:_,maxVaryings:x,maxFragmentUniforms:v,vertexTextures:S,maxSamples:A}}function bg(i){let e=this,t=null,n=0,s=!1,r=!1,a=new sn,o=new Ne,l={value:null,needsUpdate:!1};this.uniform=l,this.numPlanes=0,this.numIntersection=0,this.init=function(h,f){let d=h.length!==0||f||n!==0||s;return s=f,n=h.length,d},this.beginShadows=function(){r=!0,u(null)},this.endShadows=function(){r=!1},this.setGlobalState=function(h,f){t=u(h,f,0)},this.setState=function(h,f,d){let g=h.clippingPlanes,b=h.clipIntersection,m=h.clipShadows,p=i.get(h);if(!s||g===null||g.length===0||r&&!m)r?u(null):c();else{let _=r?0:n,x=_*4,v=p.clippingState||null;l.value=v,v=u(g,f,x,d);for(let S=0;S!==x;++S)v[S]=t[S];p.clippingState=v,this.numIntersection=b?this.numPlanes:0,this.numPlanes+=_}};function c(){l.value!==t&&(l.value=t,l.needsUpdate=n>0),e.numPlanes=n,e.numIntersection=0}function u(h,f,d,g){let b=h!==null?h.length:0,m=null;if(b!==0){if(m=l.value,g!==!0||m===null){let p=d+b*4,_=f.matrixWorldInverse;o.getNormalMatrix(_),(m===null||m.length<p)&&(m=new Float32Array(p));for(let x=0,v=d;x!==b;++x,v+=4)a.copy(h[x]).applyMatrix4(_,o),a.normal.toArray(m,v),m[v+3]=a.constant}l.value=m,l.needsUpdate=!0}return e.numPlanes=b,e.numIntersection=0,m}}function vg(i){let e=new WeakMap;function t(a,o){return o===Pa?a.mapping=Ti:o===Ia&&(a.mapping=Ri),a}function n(a){if(a&&a.isTexture){let o=a.mapping;if(o===Pa||o===Ia)if(e.has(a)){let l=e.get(a).texture;return t(l,a.mapping)}else{let l=a.image;if(l&&l.height>0){let c=new ia(l.height);return c.fromEquirectangularTexture(i,a),e.set(a,c),a.addEventListener("dispose",s),t(c.texture,a.mapping)}else return null}}return a}function s(a){let o=a.target;o.removeEventListener("dispose",s);let l=e.get(o);l!==void 0&&(e.delete(o),l.dispose())}function r(){e=new WeakMap}return{get:n,dispose:r}}var gs=4,jh=[.125,.215,.35,.446,.526,.582],Li=20,Ol=new _a,Yh=new Ge,kl=null,Bl=0,Vl=0,Gl=!1,Di=(1+Math.sqrt(5))/2,ms=1/Di,Kh=[new L(-Di,ms,0),new L(Di,ms,0),new L(-ms,0,Di),new L(ms,0,Di),new L(0,Di,-ms),new L(0,Di,ms),new L(-1,1,-1),new L(1,1,-1),new L(-1,1,1),new L(1,1,1)],xg=new L,xo=class{constructor(e){this._renderer=e,this._pingPongRenderTarget=null,this._lodMax=0,this._cubeSize=0,this._lodPlanes=[],this._sizeLods=[],this._sigmas=[],this._blurMaterial=null,this._cubemapMaterial=null,this._equirectMaterial=null,this._compileMaterial(this._blurMaterial)}fromScene(e,t=0,n=.1,s=100,r={}){let{size:a=256,position:o=xg}=r;kl=this._renderer.getRenderTarget(),Bl=this._renderer.getActiveCubeFace(),Vl=this._renderer.getActiveMipmapLevel(),Gl=this._renderer.xr.enabled,this._renderer.xr.enabled=!1,this._setSize(a);let l=this._allocateTargets();return l.depthBuffer=!0,this._sceneToCubeUV(e,n,s,l,o),t>0&&this._blur(l,0,0,t),this._applyPMREM(l),this._cleanup(l),l}fromEquirectangular(e,t=null){return this._fromTexture(e,t)}fromCubemap(e,t=null){return this._fromTexture(e,t)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=$h(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=Zh(),this._compileMaterial(this._equirectMaterial))}dispose(){this._dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose()}_setSize(e){this._lodMax=Math.floor(Math.log2(e)),this._cubeSize=Math.pow(2,this._lodMax)}_dispose(){this._blurMaterial!==null&&this._blurMaterial.dispose(),this._pingPongRenderTarget!==null&&this._pingPongRenderTarget.dispose();for(let e=0;e<this._lodPlanes.length;e++)this._lodPlanes[e].dispose()}_cleanup(e){this._renderer.setRenderTarget(kl,Bl,Vl),this._renderer.xr.enabled=Gl,e.scissorTest=!1,bo(e,0,0,e.width,e.height)}_fromTexture(e,t){e.mapping===Ti||e.mapping===Ri?this._setSize(e.image.length===0?16:e.image[0].width||e.image[0].image.width):this._setSize(e.image.width/4),kl=this._renderer.getRenderTarget(),Bl=this._renderer.getActiveCubeFace(),Vl=this._renderer.getActiveMipmapLevel(),Gl=this._renderer.xr.enabled,this._renderer.xr.enabled=!1;let n=t||this._allocateTargets();return this._textureToCubeUV(e,n),this._applyPMREM(n),this._cleanup(n),n}_allocateTargets(){let e=3*Math.max(this._cubeSize,112),t=4*this._cubeSize,n={magFilter:Jt,minFilter:Jt,generateMipmaps:!1,type:ui,format:on,colorSpace:mn,depthBuffer:!1},s=Jh(e,t,n);if(this._pingPongRenderTarget===null||this._pingPongRenderTarget.width!==e||this._pingPongRenderTarget.height!==t){this._pingPongRenderTarget!==null&&this._dispose(),this._pingPongRenderTarget=Jh(e,t,n);let{_lodMax:r}=this;({sizeLods:this._sizeLods,lodPlanes:this._lodPlanes,sigmas:this._sigmas}=yg(r)),this._blurMaterial=_g(r,e,t)}return s}_compileMaterial(e){let t=new Ye(this._lodPlanes[0],e);this._renderer.compile(t,Ol)}_sceneToCubeUV(e,t,n,s,r){let l=new _t(90,1,t,n),c=[1,-1,1,1,1,1],u=[1,1,1,-1,-1,-1],h=this._renderer,f=h.autoClear,d=h.toneMapping;h.getClearColor(Yh),h.toneMapping=Xn,h.autoClear=!1,h.state.buffers.depth.getReversed()&&(h.setRenderTarget(s),h.clearDepth(),h.setRenderTarget(null));let b=new Hn({name:"PMREM.Background",side:It,depthWrite:!1,depthTest:!1}),m=new Ye(new ss,b),p=!1,_=e.background;_?_.isColor&&(b.color.copy(_),e.background=null,p=!0):(b.color.copy(Yh),p=!0);for(let x=0;x<6;x++){let v=x%3;v===0?(l.up.set(0,c[x],0),l.position.set(r.x,r.y,r.z),l.lookAt(r.x+u[x],r.y,r.z)):v===1?(l.up.set(0,0,c[x]),l.position.set(r.x,r.y,r.z),l.lookAt(r.x,r.y+u[x],r.z)):(l.up.set(0,c[x],0),l.position.set(r.x,r.y,r.z),l.lookAt(r.x,r.y,r.z+u[x]));let S=this._cubeSize;bo(s,v*S,x>2?S:0,S,S),h.setRenderTarget(s),p&&h.render(m,l),h.render(e,l)}m.geometry.dispose(),m.material.dispose(),h.toneMapping=d,h.autoClear=f,e.background=_}_textureToCubeUV(e,t){let n=this._renderer,s=e.mapping===Ti||e.mapping===Ri;s?(this._cubemapMaterial===null&&(this._cubemapMaterial=$h()),this._cubemapMaterial.uniforms.flipEnvMap.value=e.isRenderTargetTexture===!1?-1:1):this._equirectMaterial===null&&(this._equirectMaterial=Zh());let r=s?this._cubemapMaterial:this._equirectMaterial,a=new Ye(this._lodPlanes[0],r),o=r.uniforms;o.envMap.value=e;let l=this._cubeSize;bo(t,0,0,3*l,2*l),n.setRenderTarget(t),n.render(a,Ol)}_applyPMREM(e){let t=this._renderer,n=t.autoClear;t.autoClear=!1;let s=this._lodPlanes.length;for(let r=1;r<s;r++){let a=Math.sqrt(this._sigmas[r]*this._sigmas[r]-this._sigmas[r-1]*this._sigmas[r-1]),o=Kh[(s-r-1)%Kh.length];this._blur(e,r-1,r,a,o)}t.autoClear=n}_blur(e,t,n,s,r){let a=this._pingPongRenderTarget;this._halfBlur(e,a,t,n,s,"latitudinal",r),this._halfBlur(a,e,n,n,s,"longitudinal",r)}_halfBlur(e,t,n,s,r,a,o){let l=this._renderer,c=this._blurMaterial;a!=="latitudinal"&&a!=="longitudinal"&&console.error("blur direction must be either latitudinal or longitudinal!");let u=3,h=new Ye(this._lodPlanes[s],c),f=c.uniforms,d=this._sizeLods[n]-1,g=isFinite(r)?Math.PI/(2*d):2*Math.PI/(2*Li-1),b=r/g,m=isFinite(r)?1+Math.floor(u*b):Li;m>Li&&console.warn(`sigmaRadians, ${r}, is too large and will clip, as it requested ${m} samples when the maximum is set to ${Li}`);let p=[],_=0;for(let R=0;R<Li;++R){let P=R/b,w=Math.exp(-P*P/2);p.push(w),R===0?_+=w:R<m&&(_+=2*w)}for(let R=0;R<p.length;R++)p[R]=p[R]/_;f.envMap.value=e.texture,f.samples.value=m,f.weights.value=p,f.latitudinal.value=a==="latitudinal",o&&(f.poleAxis.value=o);let{_lodMax:x}=this;f.dTheta.value=g,f.mipInt.value=x-n;let v=this._sizeLods[s],S=3*v*(s>x-gs?s-x+gs:0),A=4*(this._cubeSize-v);bo(t,S,A,3*v,2*v),l.setRenderTarget(t),l.render(h,Ol)}};function yg(i){let e=[],t=[],n=[],s=i,r=i-gs+1+jh.length;for(let a=0;a<r;a++){let o=Math.pow(2,s);t.push(o);let l=1/o;a>i-gs?l=jh[a-i+gs-1]:a===0&&(l=0),n.push(l);let c=1/(o-2),u=-c,h=1+c,f=[u,u,h,u,h,h,u,u,h,h,u,h],d=6,g=6,b=3,m=2,p=1,_=new Float32Array(b*g*d),x=new Float32Array(m*g*d),v=new Float32Array(p*g*d);for(let A=0;A<d;A++){let R=A%3*2/3-1,P=A>2?0:-1,w=[R,P,0,R+2/3,P,0,R+2/3,P+1,0,R,P,0,R+2/3,P+1,0,R,P+1,0];_.set(w,b*g*A),x.set(f,m*g*A);let M=[A,A,A,A,A,A];v.set(M,p*g*A)}let S=new ht;S.setAttribute("position",new je(_,b)),S.setAttribute("uv",new je(x,m)),S.setAttribute("faceIndex",new je(v,p)),e.push(S),s>gs&&s--}return{lodPlanes:e,sizeLods:t,sigmas:n}}function Jh(i,e,t){let n=new rn(i,e,t);return n.texture.mapping=ar,n.texture.name="PMREM.cubeUv",n.scissorTest=!0,n}function bo(i,e,t,n,s){i.viewport.set(e,t,n,s),i.scissor.set(e,t,n,s)}function _g(i,e,t){let n=new Float32Array(Li),s=new L(0,1,0);return new at({name:"SphericalGaussianBlur",defines:{n:Li,CUBEUV_TEXEL_WIDTH:1/e,CUBEUV_TEXEL_HEIGHT:1/t,CUBEUV_MAX_MIP:`${i}.0`},uniforms:{envMap:{value:null},samples:{value:1},weights:{value:n},latitudinal:{value:!1},dTheta:{value:0},mipInt:{value:0},poleAxis:{value:s}},vertexShader:$l(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;
			uniform int samples;
			uniform float weights[ n ];
			uniform bool latitudinal;
			uniform float dTheta;
			uniform float mipInt;
			uniform vec3 poleAxis;

			#define ENVMAP_TYPE_CUBE_UV
			#include <cube_uv_reflection_fragment>

			vec3 getSample( float theta, vec3 axis ) {

				float cosTheta = cos( theta );
				// Rodrigues' axis-angle rotation
				vec3 sampleDirection = vOutputDirection * cosTheta
					+ cross( axis, vOutputDirection ) * sin( theta )
					+ axis * dot( axis, vOutputDirection ) * ( 1.0 - cosTheta );

				return bilinearCubeUV( envMap, sampleDirection, mipInt );

			}

			void main() {

				vec3 axis = latitudinal ? poleAxis : cross( poleAxis, vOutputDirection );

				if ( all( equal( axis, vec3( 0.0 ) ) ) ) {

					axis = vec3( vOutputDirection.z, 0.0, - vOutputDirection.x );

				}

				axis = normalize( axis );

				gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
				gl_FragColor.rgb += weights[ 0 ] * getSample( 0.0, axis );

				for ( int i = 1; i < n; i++ ) {

					if ( i >= samples ) {

						break;

					}

					float theta = dTheta * float( i );
					gl_FragColor.rgb += weights[ i ] * getSample( -1.0 * theta, axis );
					gl_FragColor.rgb += weights[ i ] * getSample( theta, axis );

				}

			}
		`,blending:qn,depthTest:!1,depthWrite:!1})}function Zh(){return new at({name:"EquirectangularToCubeUV",uniforms:{envMap:{value:null}},vertexShader:$l(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;

			#include <common>

			void main() {

				vec3 outputDirection = normalize( vOutputDirection );
				vec2 uv = equirectUv( outputDirection );

				gl_FragColor = vec4( texture2D ( envMap, uv ).rgb, 1.0 );

			}
		`,blending:qn,depthTest:!1,depthWrite:!1})}function $h(){return new at({name:"CubemapToCubeUV",uniforms:{envMap:{value:null},flipEnvMap:{value:-1}},vertexShader:$l(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			uniform float flipEnvMap;

			varying vec3 vOutputDirection;

			uniform samplerCube envMap;

			void main() {

				gl_FragColor = textureCube( envMap, vec3( flipEnvMap * vOutputDirection.x, vOutputDirection.yz ) );

			}
		`,blending:qn,depthTest:!1,depthWrite:!1})}function $l(){return`

		precision mediump float;
		precision mediump int;

		attribute float faceIndex;

		varying vec3 vOutputDirection;

		// RH coordinate system; PMREM face-indexing convention
		vec3 getDirection( vec2 uv, float face ) {

			uv = 2.0 * uv - 1.0;

			vec3 direction = vec3( uv, 1.0 );

			if ( face == 0.0 ) {

				direction = direction.zyx; // ( 1, v, u ) pos x

			} else if ( face == 1.0 ) {

				direction = direction.xzy;
				direction.xz *= -1.0; // ( -u, 1, -v ) pos y

			} else if ( face == 2.0 ) {

				direction.x *= -1.0; // ( -u, v, 1 ) pos z

			} else if ( face == 3.0 ) {

				direction = direction.zyx;
				direction.xz *= -1.0; // ( -1, v, -u ) neg x

			} else if ( face == 4.0 ) {

				direction = direction.xzy;
				direction.xy *= -1.0; // ( -u, -1, v ) neg y

			} else if ( face == 5.0 ) {

				direction.z *= -1.0; // ( u, v, -1 ) neg z

			}

			return direction;

		}

		void main() {

			vOutputDirection = getDirection( uv, faceIndex );
			gl_Position = vec4( position, 1.0 );

		}
	`}function Mg(i){let e=new WeakMap,t=null;function n(o){if(o&&o.isTexture){let l=o.mapping,c=l===Pa||l===Ia,u=l===Ti||l===Ri;if(c||u){let h=e.get(o),f=h!==void 0?h.texture.pmremVersion:0;if(o.isRenderTargetTexture&&o.pmremVersion!==f)return t===null&&(t=new xo(i)),h=c?t.fromEquirectangular(o,h):t.fromCubemap(o,h),h.texture.pmremVersion=o.pmremVersion,e.set(o,h),h.texture;if(h!==void 0)return h.texture;{let d=o.image;return c&&d&&d.height>0||u&&d&&s(d)?(t===null&&(t=new xo(i)),h=c?t.fromEquirectangular(o):t.fromCubemap(o),h.texture.pmremVersion=o.pmremVersion,e.set(o,h),o.addEventListener("dispose",r),h.texture):null}}}return o}function s(o){let l=0,c=6;for(let u=0;u<c;u++)o[u]!==void 0&&l++;return l===c}function r(o){let l=o.target;l.removeEventListener("dispose",r);let c=e.get(l);c!==void 0&&(e.delete(l),c.dispose())}function a(){e=new WeakMap,t!==null&&(t.dispose(),t=null)}return{get:n,dispose:a}}function wg(i){let e={};function t(n){if(e[n]!==void 0)return e[n];let s;switch(n){case"WEBGL_depth_texture":s=i.getExtension("WEBGL_depth_texture")||i.getExtension("MOZ_WEBGL_depth_texture")||i.getExtension("WEBKIT_WEBGL_depth_texture");break;case"EXT_texture_filter_anisotropic":s=i.getExtension("EXT_texture_filter_anisotropic")||i.getExtension("MOZ_EXT_texture_filter_anisotropic")||i.getExtension("WEBKIT_EXT_texture_filter_anisotropic");break;case"WEBGL_compressed_texture_s3tc":s=i.getExtension("WEBGL_compressed_texture_s3tc")||i.getExtension("MOZ_WEBGL_compressed_texture_s3tc")||i.getExtension("WEBKIT_WEBGL_compressed_texture_s3tc");break;case"WEBGL_compressed_texture_pvrtc":s=i.getExtension("WEBGL_compressed_texture_pvrtc")||i.getExtension("WEBKIT_WEBGL_compressed_texture_pvrtc");break;default:s=i.getExtension(n)}return e[n]=s,s}return{has:function(n){return t(n)!==null},init:function(){t("EXT_color_buffer_float"),t("WEBGL_clip_cull_distance"),t("OES_texture_float_linear"),t("EXT_color_buffer_half_float"),t("WEBGL_multisampled_render_to_texture"),t("WEBGL_render_shared_exponent")},get:function(n){let s=t(n);return s===null&&ts("THREE.WebGLRenderer: "+n+" extension not supported."),s}}}function Sg(i,e,t,n){let s={},r=new WeakMap;function a(h){let f=h.target;f.index!==null&&e.remove(f.index);for(let g in f.attributes)e.remove(f.attributes[g]);f.removeEventListener("dispose",a),delete s[f.id];let d=r.get(f);d&&(e.remove(d),r.delete(f)),n.releaseStatesOfGeometry(f),f.isInstancedBufferGeometry===!0&&delete f._maxInstanceCount,t.memory.geometries--}function o(h,f){return s[f.id]===!0||(f.addEventListener("dispose",a),s[f.id]=!0,t.memory.geometries++),f}function l(h){let f=h.attributes;for(let d in f)e.update(f[d],i.ARRAY_BUFFER)}function c(h){let f=[],d=h.index,g=h.attributes.position,b=0;if(d!==null){let _=d.array;b=d.version;for(let x=0,v=_.length;x<v;x+=3){let S=_[x+0],A=_[x+1],R=_[x+2];f.push(S,A,A,R,R,S)}}else if(g!==void 0){let _=g.array;b=g.version;for(let x=0,v=_.length/3-1;x<v;x+=3){let S=x+0,A=x+1,R=x+2;f.push(S,A,A,R,R,S)}}else return;let m=new(Dl(f)?Bs:ks)(f,1);m.version=b;let p=r.get(h);p&&e.remove(p),r.set(h,m)}function u(h){let f=r.get(h);if(f){let d=h.index;d!==null&&f.version<d.version&&c(h)}else c(h);return r.get(h)}return{get:o,update:l,getWireframeAttribute:u}}function Eg(i,e,t){let n;function s(f){n=f}let r,a;function o(f){r=f.type,a=f.bytesPerElement}function l(f,d){i.drawElements(n,d,r,f*a),t.update(d,n,1)}function c(f,d,g){g!==0&&(i.drawElementsInstanced(n,d,r,f*a,g),t.update(d,n,g))}function u(f,d,g){if(g===0)return;e.get("WEBGL_multi_draw").multiDrawElementsWEBGL(n,d,0,r,f,0,g);let m=0;for(let p=0;p<g;p++)m+=d[p];t.update(m,n,1)}function h(f,d,g,b){if(g===0)return;let m=e.get("WEBGL_multi_draw");if(m===null)for(let p=0;p<f.length;p++)c(f[p]/a,d[p],b[p]);else{m.multiDrawElementsInstancedWEBGL(n,d,0,r,f,0,b,0,g);let p=0;for(let _=0;_<g;_++)p+=d[_]*b[_];t.update(p,n,1)}}this.setMode=s,this.setIndex=o,this.render=l,this.renderInstances=c,this.renderMultiDraw=u,this.renderMultiDrawInstances=h}function Ag(i){let e={geometries:0,textures:0},t={frame:0,calls:0,triangles:0,points:0,lines:0};function n(r,a,o){switch(t.calls++,a){case i.TRIANGLES:t.triangles+=o*(r/3);break;case i.LINES:t.lines+=o*(r/2);break;case i.LINE_STRIP:t.lines+=o*(r-1);break;case i.LINE_LOOP:t.lines+=o*r;break;case i.POINTS:t.points+=o*r;break;default:console.error("THREE.WebGLInfo: Unknown draw mode:",a);break}}function s(){t.calls=0,t.triangles=0,t.points=0,t.lines=0}return{memory:e,render:t,programs:null,autoReset:!0,reset:s,update:n}}function Tg(i,e,t){let n=new WeakMap,s=new rt;function r(a,o,l){let c=a.morphTargetInfluences,u=o.morphAttributes.position||o.morphAttributes.normal||o.morphAttributes.color,h=u!==void 0?u.length:0,f=n.get(o);if(f===void 0||f.count!==h){let w=function(){R.dispose(),n.delete(o),o.removeEventListener("dispose",w)};f!==void 0&&f.texture.dispose();let d=o.morphAttributes.position!==void 0,g=o.morphAttributes.normal!==void 0,b=o.morphAttributes.color!==void 0,m=o.morphAttributes.position||[],p=o.morphAttributes.normal||[],_=o.morphAttributes.color||[],x=0;d===!0&&(x=1),g===!0&&(x=2),b===!0&&(x=3);let v=o.attributes.position.count*x,S=1;v>e.maxTextureSize&&(S=Math.ceil(v/e.maxTextureSize),v=e.maxTextureSize);let A=new Float32Array(v*S*4*h),R=new Os(A,v,S,h);R.type=yn,R.needsUpdate=!0;let P=x*4;for(let M=0;M<h;M++){let C=m[M],U=p[M],k=_[M],N=v*S*4*M;for(let W=0;W<C.count;W++){let D=W*P;d===!0&&(s.fromBufferAttribute(C,W),A[N+D+0]=s.x,A[N+D+1]=s.y,A[N+D+2]=s.z,A[N+D+3]=0),g===!0&&(s.fromBufferAttribute(U,W),A[N+D+4]=s.x,A[N+D+5]=s.y,A[N+D+6]=s.z,A[N+D+7]=0),b===!0&&(s.fromBufferAttribute(k,W),A[N+D+8]=s.x,A[N+D+9]=s.y,A[N+D+10]=s.z,A[N+D+11]=k.itemSize===4?s.w:1)}}f={count:h,texture:R,size:new xe(v,S)},n.set(o,f),o.addEventListener("dispose",w)}if(a.isInstancedMesh===!0&&a.morphTexture!==null)l.getUniforms().setValue(i,"morphTexture",a.morphTexture,t);else{let d=0;for(let b=0;b<c.length;b++)d+=c[b];let g=o.morphTargetsRelative?1:1-d;l.getUniforms().setValue(i,"morphTargetBaseInfluence",g),l.getUniforms().setValue(i,"morphTargetInfluences",c)}l.getUniforms().setValue(i,"morphTargetsTexture",f.texture,t),l.getUniforms().setValue(i,"morphTargetsTextureSize",f.size)}return{update:r}}function Rg(i,e,t,n){let s=new WeakMap;function r(l){let c=n.render.frame,u=l.geometry,h=e.get(l,u);if(s.get(h)!==c&&(e.update(h),s.set(h,c)),l.isInstancedMesh&&(l.hasEventListener("dispose",o)===!1&&l.addEventListener("dispose",o),s.get(l)!==c&&(t.update(l.instanceMatrix,i.ARRAY_BUFFER),l.instanceColor!==null&&t.update(l.instanceColor,i.ARRAY_BUFFER),s.set(l,c))),l.isSkinnedMesh){let f=l.skeleton;s.get(f)!==c&&(f.update(),s.set(f,c))}return h}function a(){s=new WeakMap}function o(l){let c=l.target;c.removeEventListener("dispose",o),t.remove(c.instanceMatrix),c.instanceColor!==null&&t.remove(c.instanceColor)}return{update:r,dispose:a}}var bu=new Bt,Qh=new qs(1,1),vu=new Os,xu=new ta,yu=new Gs,eu=[],tu=[],nu=new Float32Array(16),iu=new Float32Array(9),su=new Float32Array(4);function vs(i,e,t){let n=i[0];if(n<=0||n>0)return i;let s=e*t,r=eu[s];if(r===void 0&&(r=new Float32Array(s),eu[s]=r),e!==0){n.toArray(r,0);for(let a=1,o=0;a!==e;++a)o+=t,i[a].toArray(r,o)}return r}function St(i,e){if(i.length!==e.length)return!1;for(let t=0,n=i.length;t<n;t++)if(i[t]!==e[t])return!1;return!0}function Et(i,e){for(let t=0,n=e.length;t<n;t++)i[t]=e[t]}function _o(i,e){let t=tu[e];t===void 0&&(t=new Int32Array(e),tu[e]=t);for(let n=0;n!==e;++n)t[n]=i.allocateTextureUnit();return t}function Cg(i,e){let t=this.cache;t[0]!==e&&(i.uniform1f(this.addr,e),t[0]=e)}function Pg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(i.uniform2f(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(St(t,e))return;i.uniform2fv(this.addr,e),Et(t,e)}}function Ig(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(i.uniform3f(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else if(e.r!==void 0)(t[0]!==e.r||t[1]!==e.g||t[2]!==e.b)&&(i.uniform3f(this.addr,e.r,e.g,e.b),t[0]=e.r,t[1]=e.g,t[2]=e.b);else{if(St(t,e))return;i.uniform3fv(this.addr,e),Et(t,e)}}function Dg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(i.uniform4f(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(St(t,e))return;i.uniform4fv(this.addr,e),Et(t,e)}}function Lg(i,e){let t=this.cache,n=e.elements;if(n===void 0){if(St(t,e))return;i.uniformMatrix2fv(this.addr,!1,e),Et(t,e)}else{if(St(t,n))return;su.set(n),i.uniformMatrix2fv(this.addr,!1,su),Et(t,n)}}function Fg(i,e){let t=this.cache,n=e.elements;if(n===void 0){if(St(t,e))return;i.uniformMatrix3fv(this.addr,!1,e),Et(t,e)}else{if(St(t,n))return;iu.set(n),i.uniformMatrix3fv(this.addr,!1,iu),Et(t,n)}}function Ug(i,e){let t=this.cache,n=e.elements;if(n===void 0){if(St(t,e))return;i.uniformMatrix4fv(this.addr,!1,e),Et(t,e)}else{if(St(t,n))return;nu.set(n),i.uniformMatrix4fv(this.addr,!1,nu),Et(t,n)}}function Ng(i,e){let t=this.cache;t[0]!==e&&(i.uniform1i(this.addr,e),t[0]=e)}function zg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(i.uniform2i(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(St(t,e))return;i.uniform2iv(this.addr,e),Et(t,e)}}function Og(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(i.uniform3i(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else{if(St(t,e))return;i.uniform3iv(this.addr,e),Et(t,e)}}function kg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(i.uniform4i(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(St(t,e))return;i.uniform4iv(this.addr,e),Et(t,e)}}function Bg(i,e){let t=this.cache;t[0]!==e&&(i.uniform1ui(this.addr,e),t[0]=e)}function Vg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(i.uniform2ui(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(St(t,e))return;i.uniform2uiv(this.addr,e),Et(t,e)}}function Gg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(i.uniform3ui(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else{if(St(t,e))return;i.uniform3uiv(this.addr,e),Et(t,e)}}function Hg(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(i.uniform4ui(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(St(t,e))return;i.uniform4uiv(this.addr,e),Et(t,e)}}function Wg(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s);let r;this.type===i.SAMPLER_2D_SHADOW?(Qh.compareFunction=Il,r=Qh):r=bu,t.setTexture2D(e||r,s)}function qg(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),t.setTexture3D(e||xu,s)}function Xg(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),t.setTextureCube(e||yu,s)}function jg(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),t.setTexture2DArray(e||vu,s)}function Yg(i){switch(i){case 5126:return Cg;case 35664:return Pg;case 35665:return Ig;case 35666:return Dg;case 35674:return Lg;case 35675:return Fg;case 35676:return Ug;case 5124:case 35670:return Ng;case 35667:case 35671:return zg;case 35668:case 35672:return Og;case 35669:case 35673:return kg;case 5125:return Bg;case 36294:return Vg;case 36295:return Gg;case 36296:return Hg;case 35678:case 36198:case 36298:case 36306:case 35682:return Wg;case 35679:case 36299:case 36307:return qg;case 35680:case 36300:case 36308:case 36293:return Xg;case 36289:case 36303:case 36311:case 36292:return jg}}function Kg(i,e){i.uniform1fv(this.addr,e)}function Jg(i,e){let t=vs(e,this.size,2);i.uniform2fv(this.addr,t)}function Zg(i,e){let t=vs(e,this.size,3);i.uniform3fv(this.addr,t)}function $g(i,e){let t=vs(e,this.size,4);i.uniform4fv(this.addr,t)}function Qg(i,e){let t=vs(e,this.size,4);i.uniformMatrix2fv(this.addr,!1,t)}function e0(i,e){let t=vs(e,this.size,9);i.uniformMatrix3fv(this.addr,!1,t)}function t0(i,e){let t=vs(e,this.size,16);i.uniformMatrix4fv(this.addr,!1,t)}function n0(i,e){i.uniform1iv(this.addr,e)}function i0(i,e){i.uniform2iv(this.addr,e)}function s0(i,e){i.uniform3iv(this.addr,e)}function r0(i,e){i.uniform4iv(this.addr,e)}function a0(i,e){i.uniform1uiv(this.addr,e)}function o0(i,e){i.uniform2uiv(this.addr,e)}function l0(i,e){i.uniform3uiv(this.addr,e)}function c0(i,e){i.uniform4uiv(this.addr,e)}function h0(i,e,t){let n=this.cache,s=e.length,r=_o(t,s);St(n,r)||(i.uniform1iv(this.addr,r),Et(n,r));for(let a=0;a!==s;++a)t.setTexture2D(e[a]||bu,r[a])}function u0(i,e,t){let n=this.cache,s=e.length,r=_o(t,s);St(n,r)||(i.uniform1iv(this.addr,r),Et(n,r));for(let a=0;a!==s;++a)t.setTexture3D(e[a]||xu,r[a])}function f0(i,e,t){let n=this.cache,s=e.length,r=_o(t,s);St(n,r)||(i.uniform1iv(this.addr,r),Et(n,r));for(let a=0;a!==s;++a)t.setTextureCube(e[a]||yu,r[a])}function d0(i,e,t){let n=this.cache,s=e.length,r=_o(t,s);St(n,r)||(i.uniform1iv(this.addr,r),Et(n,r));for(let a=0;a!==s;++a)t.setTexture2DArray(e[a]||vu,r[a])}function p0(i){switch(i){case 5126:return Kg;case 35664:return Jg;case 35665:return Zg;case 35666:return $g;case 35674:return Qg;case 35675:return e0;case 35676:return t0;case 5124:case 35670:return n0;case 35667:case 35671:return i0;case 35668:case 35672:return s0;case 35669:case 35673:return r0;case 5125:return a0;case 36294:return o0;case 36295:return l0;case 36296:return c0;case 35678:case 36198:case 36298:case 36306:case 35682:return h0;case 35679:case 36299:case 36307:return u0;case 35680:case 36300:case 36308:case 36293:return f0;case 36289:case 36303:case 36311:case 36292:return d0}}var Wl=class{constructor(e,t,n){this.id=e,this.addr=n,this.cache=[],this.type=t.type,this.setValue=Yg(t.type)}},ql=class{constructor(e,t,n){this.id=e,this.addr=n,this.cache=[],this.type=t.type,this.size=t.size,this.setValue=p0(t.type)}},Xl=class{constructor(e){this.id=e,this.seq=[],this.map={}}setValue(e,t,n){let s=this.seq;for(let r=0,a=s.length;r!==a;++r){let o=s[r];o.setValue(e,t[o.id],n)}}},Hl=/(\w+)(\])?(\[|\.)?/g;function ru(i,e){i.seq.push(e),i.map[e.id]=e}function m0(i,e,t){let n=i.name,s=n.length;for(Hl.lastIndex=0;;){let r=Hl.exec(n),a=Hl.lastIndex,o=r[1],l=r[2]==="]",c=r[3];if(l&&(o=o|0),c===void 0||c==="["&&a+2===s){ru(t,c===void 0?new Wl(o,i,e):new ql(o,i,e));break}else{let h=t.map[o];h===void 0&&(h=new Xl(o),ru(t,h)),t=h}}}var bs=class{constructor(e,t){this.seq=[],this.map={};let n=e.getProgramParameter(t,e.ACTIVE_UNIFORMS);for(let s=0;s<n;++s){let r=e.getActiveUniform(t,s),a=e.getUniformLocation(t,r.name);m0(r,a,this)}}setValue(e,t,n,s){let r=this.map[t];r!==void 0&&r.setValue(e,n,s)}setOptional(e,t,n){let s=t[n];s!==void 0&&this.setValue(e,n,s)}static upload(e,t,n,s){for(let r=0,a=t.length;r!==a;++r){let o=t[r],l=n[o.id];l.needsUpdate!==!1&&o.setValue(e,l.value,s)}}static seqWithValue(e,t){let n=[];for(let s=0,r=e.length;s!==r;++s){let a=e[s];a.id in t&&n.push(a)}return n}};function au(i,e,t){let n=i.createShader(e);return i.shaderSource(n,t),i.compileShader(n),n}var g0=37297,b0=0;function v0(i,e){let t=i.split(`
`),n=[],s=Math.max(e-6,0),r=Math.min(e+6,t.length);for(let a=s;a<r;a++){let o=a+1;n.push(`${o===e?">":" "} ${o}: ${t[a]}`)}return n.join(`
`)}var ou=new Ne;function x0(i){Ke._getMatrix(ou,Ke.workingColorSpace,i);let e=`mat3( ${ou.elements.map(t=>t.toFixed(4))} )`;switch(Ke.getTransfer(i)){case Ns:return[e,"LinearTransferOETF"];case tt:return[e,"sRGBTransferOETF"];default:return console.warn("THREE.WebGLProgram: Unsupported color space: ",i),[e,"LinearTransferOETF"]}}function lu(i,e,t){let n=i.getShaderParameter(e,i.COMPILE_STATUS),r=(i.getShaderInfoLog(e)||"").trim();if(n&&r==="")return"";let a=/ERROR: 0:(\d+)/.exec(r);if(a){let o=parseInt(a[1]);return t.toUpperCase()+`

`+r+`

`+v0(i.getShaderSource(e),o)}else return r}function y0(i,e){let t=x0(e);return[`vec4 ${i}( vec4 value ) {`,`	return ${t[1]}( vec4( value.rgb * ${t[0]}, value.a ) );`,"}"].join(`
`)}function _0(i,e){let t;switch(e){case yh:t="Linear";break;case _h:t="Reinhard";break;case Mh:t="Cineon";break;case wh:t="ACESFilmic";break;case Eh:t="AgX";break;case Ah:t="Neutral";break;case Sh:t="Custom";break;default:console.warn("THREE.WebGLProgram: Unsupported toneMapping:",e),t="Linear"}return"vec3 "+i+"( vec3 color ) { return "+t+"ToneMapping( color ); }"}var vo=new L;function M0(){Ke.getLuminanceCoefficients(vo);let i=vo.x.toFixed(4),e=vo.y.toFixed(4),t=vo.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${i}, ${e}, ${t} );`,"	return dot( weights, rgb );","}"].join(`
`)}function w0(i){return[i.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",i.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter(fr).join(`
`)}function S0(i){let e=[];for(let t in i){let n=i[t];n!==!1&&e.push("#define "+t+" "+n)}return e.join(`
`)}function E0(i,e){let t={},n=i.getProgramParameter(e,i.ACTIVE_ATTRIBUTES);for(let s=0;s<n;s++){let r=i.getActiveAttrib(e,s),a=r.name,o=1;r.type===i.FLOAT_MAT2&&(o=2),r.type===i.FLOAT_MAT3&&(o=3),r.type===i.FLOAT_MAT4&&(o=4),t[a]={type:r.type,location:i.getAttribLocation(e,a),locationSize:o}}return t}function fr(i){return i!==""}function cu(i,e){let t=e.numSpotLightShadows+e.numSpotLightMaps-e.numSpotLightShadowsWithMaps;return i.replace(/NUM_DIR_LIGHTS/g,e.numDirLights).replace(/NUM_SPOT_LIGHTS/g,e.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,e.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,t).replace(/NUM_RECT_AREA_LIGHTS/g,e.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,e.numPointLights).replace(/NUM_HEMI_LIGHTS/g,e.numHemiLights).replace(/NUM_DIR_LIGHT_SHADOWS/g,e.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,e.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,e.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,e.numPointLightShadows)}function hu(i,e){return i.replace(/NUM_CLIPPING_PLANES/g,e.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,e.numClippingPlanes-e.numClipIntersection)}var A0=/^[ \t]*#include +<([\w\d./]+)>/gm;function jl(i){return i.replace(A0,R0)}var T0=new Map;function R0(i,e){let t=Be[e];if(t===void 0){let n=T0.get(e);if(n!==void 0)t=Be[n],console.warn('THREE.WebGLRenderer: Shader chunk "%s" has been deprecated. Use "%s" instead.',e,n);else throw new Error("Can not resolve #include <"+e+">")}return jl(t)}var C0=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function uu(i){return i.replace(C0,P0)}function P0(i,e,t,n){let s="";for(let r=parseInt(e);r<parseInt(t);r++)s+=n.replace(/\[\s*i\s*\]/g,"[ "+r+" ]").replace(/UNROLLED_LOOP_INDEX/g,r);return s}function fu(i){let e=`precision ${i.precision} float;
	precision ${i.precision} int;
	precision ${i.precision} sampler2D;
	precision ${i.precision} samplerCube;
	precision ${i.precision} sampler3D;
	precision ${i.precision} sampler2DArray;
	precision ${i.precision} sampler2DShadow;
	precision ${i.precision} samplerCubeShadow;
	precision ${i.precision} sampler2DArrayShadow;
	precision ${i.precision} isampler2D;
	precision ${i.precision} isampler3D;
	precision ${i.precision} isamplerCube;
	precision ${i.precision} isampler2DArray;
	precision ${i.precision} usampler2D;
	precision ${i.precision} usampler3D;
	precision ${i.precision} usamplerCube;
	precision ${i.precision} usampler2DArray;
	`;return i.precision==="highp"?e+=`
#define HIGH_PRECISION`:i.precision==="mediump"?e+=`
#define MEDIUM_PRECISION`:i.precision==="lowp"&&(e+=`
#define LOW_PRECISION`),e}function I0(i){let e="SHADOWMAP_TYPE_BASIC";return i.shadowMapType===vl?e="SHADOWMAP_TYPE_PCF":i.shadowMapType===Qc?e="SHADOWMAP_TYPE_PCF_SOFT":i.shadowMapType===Cn&&(e="SHADOWMAP_TYPE_VSM"),e}function D0(i){let e="ENVMAP_TYPE_CUBE";if(i.envMap)switch(i.envMapMode){case Ti:case Ri:e="ENVMAP_TYPE_CUBE";break;case ar:e="ENVMAP_TYPE_CUBE_UV";break}return e}function L0(i){let e="ENVMAP_MODE_REFLECTION";if(i.envMap)switch(i.envMapMode){case Ri:e="ENVMAP_MODE_REFRACTION";break}return e}function F0(i){let e="ENVMAP_BLENDING_NONE";if(i.envMap)switch(i.combine){case Ml:e="ENVMAP_BLENDING_MULTIPLY";break;case vh:e="ENVMAP_BLENDING_MIX";break;case xh:e="ENVMAP_BLENDING_ADD";break}return e}function U0(i){let e=i.envMapCubeUVHeight;if(e===null)return null;let t=Math.log2(e)-2,n=1/e;return{texelWidth:1/(3*Math.max(Math.pow(2,t),112)),texelHeight:n,maxMip:t}}function N0(i,e,t,n){let s=i.getContext(),r=t.defines,a=t.vertexShader,o=t.fragmentShader,l=I0(t),c=D0(t),u=L0(t),h=F0(t),f=U0(t),d=w0(t),g=S0(r),b=s.createProgram(),m,p,_=t.glslVersion?"#version "+t.glslVersion+`
`:"";t.isRawShaderMaterial?(m=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g].filter(fr).join(`
`),m.length>0&&(m+=`
`),p=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g].filter(fr).join(`
`),p.length>0&&(p+=`
`)):(m=[fu(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g,t.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",t.batching?"#define USE_BATCHING":"",t.batchingColor?"#define USE_BATCHING_COLOR":"",t.instancing?"#define USE_INSTANCING":"",t.instancingColor?"#define USE_INSTANCING_COLOR":"",t.instancingMorph?"#define USE_INSTANCING_MORPH":"",t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.map?"#define USE_MAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+u:"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.displacementMap?"#define USE_DISPLACEMENTMAP":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.mapUv?"#define MAP_UV "+t.mapUv:"",t.alphaMapUv?"#define ALPHAMAP_UV "+t.alphaMapUv:"",t.lightMapUv?"#define LIGHTMAP_UV "+t.lightMapUv:"",t.aoMapUv?"#define AOMAP_UV "+t.aoMapUv:"",t.emissiveMapUv?"#define EMISSIVEMAP_UV "+t.emissiveMapUv:"",t.bumpMapUv?"#define BUMPMAP_UV "+t.bumpMapUv:"",t.normalMapUv?"#define NORMALMAP_UV "+t.normalMapUv:"",t.displacementMapUv?"#define DISPLACEMENTMAP_UV "+t.displacementMapUv:"",t.metalnessMapUv?"#define METALNESSMAP_UV "+t.metalnessMapUv:"",t.roughnessMapUv?"#define ROUGHNESSMAP_UV "+t.roughnessMapUv:"",t.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+t.anisotropyMapUv:"",t.clearcoatMapUv?"#define CLEARCOATMAP_UV "+t.clearcoatMapUv:"",t.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+t.clearcoatNormalMapUv:"",t.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+t.clearcoatRoughnessMapUv:"",t.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+t.iridescenceMapUv:"",t.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+t.iridescenceThicknessMapUv:"",t.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+t.sheenColorMapUv:"",t.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+t.sheenRoughnessMapUv:"",t.specularMapUv?"#define SPECULARMAP_UV "+t.specularMapUv:"",t.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+t.specularColorMapUv:"",t.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+t.specularIntensityMapUv:"",t.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+t.transmissionMapUv:"",t.thicknessMapUv?"#define THICKNESSMAP_UV "+t.thicknessMapUv:"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.flatShading?"#define FLAT_SHADED":"",t.skinning?"#define USE_SKINNING":"",t.morphTargets?"#define USE_MORPHTARGETS":"",t.morphNormals&&t.flatShading===!1?"#define USE_MORPHNORMALS":"",t.morphColors?"#define USE_MORPHCOLORS":"",t.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+t.morphTextureStride:"",t.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+t.morphTargetsCount:"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+l:"",t.sizeAttenuation?"#define USE_SIZEATTENUATION":"",t.numLightProbes>0?"#define USE_LIGHT_PROBES":"",t.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",t.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter(fr).join(`
`),p=[fu(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g,t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",t.map?"#define USE_MAP":"",t.matcap?"#define USE_MATCAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+c:"",t.envMap?"#define "+u:"",t.envMap?"#define "+h:"",f?"#define CUBEUV_TEXEL_WIDTH "+f.texelWidth:"",f?"#define CUBEUV_TEXEL_HEIGHT "+f.texelHeight:"",f?"#define CUBEUV_MAX_MIP "+f.maxMip+".0":"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoat?"#define USE_CLEARCOAT":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.dispersion?"#define USE_DISPERSION":"",t.iridescence?"#define USE_IRIDESCENCE":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaTest?"#define USE_ALPHATEST":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.sheen?"#define USE_SHEEN":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors||t.instancingColor||t.batchingColor?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.gradientMap?"#define USE_GRADIENTMAP":"",t.flatShading?"#define FLAT_SHADED":"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+l:"",t.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",t.numLightProbes>0?"#define USE_LIGHT_PROBES":"",t.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",t.decodeVideoTextureEmissive?"#define DECODE_VIDEO_TEXTURE_EMISSIVE":"",t.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",t.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",t.toneMapping!==Xn?"#define TONE_MAPPING":"",t.toneMapping!==Xn?Be.tonemapping_pars_fragment:"",t.toneMapping!==Xn?_0("toneMapping",t.toneMapping):"",t.dithering?"#define DITHERING":"",t.opaque?"#define OPAQUE":"",Be.colorspace_pars_fragment,y0("linearToOutputTexel",t.outputColorSpace),M0(),t.useDepthPacking?"#define DEPTH_PACKING "+t.depthPacking:"",`
`].filter(fr).join(`
`)),a=jl(a),a=cu(a,t),a=hu(a,t),o=jl(o),o=cu(o,t),o=hu(o,t),a=uu(a),o=uu(o),t.isRawShaderMaterial!==!0&&(_=`#version 300 es
`,m=[d,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+m,p=["#define varying in",t.glslVersion===_n?"":"layout(location = 0) out highp vec4 pc_fragColor;",t.glslVersion===_n?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+p);let x=_+m+a,v=_+p+o,S=au(s,s.VERTEX_SHADER,x),A=au(s,s.FRAGMENT_SHADER,v);s.attachShader(b,S),s.attachShader(b,A),t.index0AttributeName!==void 0?s.bindAttribLocation(b,0,t.index0AttributeName):t.morphTargets===!0&&s.bindAttribLocation(b,0,"position"),s.linkProgram(b);function R(C){if(i.debug.checkShaderErrors){let U=s.getProgramInfoLog(b)||"",k=s.getShaderInfoLog(S)||"",N=s.getShaderInfoLog(A)||"",W=U.trim(),D=k.trim(),Y=N.trim(),V=!0,Z=!0;if(s.getProgramParameter(b,s.LINK_STATUS)===!1)if(V=!1,typeof i.debug.onShaderError=="function")i.debug.onShaderError(s,b,S,A);else{let ie=lu(s,S,"vertex"),re=lu(s,A,"fragment");console.error("THREE.WebGLProgram: Shader Error "+s.getError()+" - VALIDATE_STATUS "+s.getProgramParameter(b,s.VALIDATE_STATUS)+`

Material Name: `+C.name+`
Material Type: `+C.type+`

Program Info Log: `+W+`
`+ie+`
`+re)}else W!==""?console.warn("THREE.WebGLProgram: Program Info Log:",W):(D===""||Y==="")&&(Z=!1);Z&&(C.diagnostics={runnable:V,programLog:W,vertexShader:{log:D,prefix:m},fragmentShader:{log:Y,prefix:p}})}s.deleteShader(S),s.deleteShader(A),P=new bs(s,b),w=E0(s,b)}let P;this.getUniforms=function(){return P===void 0&&R(this),P};let w;this.getAttributes=function(){return w===void 0&&R(this),w};let M=t.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return M===!1&&(M=s.getProgramParameter(b,g0)),M},this.destroy=function(){n.releaseStatesOfProgram(this),s.deleteProgram(b),this.program=void 0},this.type=t.shaderType,this.name=t.shaderName,this.id=b0++,this.cacheKey=e,this.usedTimes=1,this.program=b,this.vertexShader=S,this.fragmentShader=A,this}var z0=0,Yl=class{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(e){let t=e.vertexShader,n=e.fragmentShader,s=this._getShaderStage(t),r=this._getShaderStage(n),a=this._getShaderCacheForMaterial(e);return a.has(s)===!1&&(a.add(s),s.usedTimes++),a.has(r)===!1&&(a.add(r),r.usedTimes++),this}remove(e){let t=this.materialCache.get(e);for(let n of t)n.usedTimes--,n.usedTimes===0&&this.shaderCache.delete(n.code);return this.materialCache.delete(e),this}getVertexShaderID(e){return this._getShaderStage(e.vertexShader).id}getFragmentShaderID(e){return this._getShaderStage(e.fragmentShader).id}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(e){let t=this.materialCache,n=t.get(e);return n===void 0&&(n=new Set,t.set(e,n)),n}_getShaderStage(e){let t=this.shaderCache,n=t.get(e);return n===void 0&&(n=new Kl(e),t.set(e,n)),n}},Kl=class{constructor(e){this.id=z0++,this.code=e,this.usedTimes=0}};function O0(i,e,t,n,s,r,a){let o=new is,l=new Yl,c=new Set,u=[],h=s.logarithmicDepthBuffer,f=s.vertexTextures,d=s.precision,g={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distanceRGBA",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function b(w){return c.add(w),w===0?"uv":`uv${w}`}function m(w,M,C,U,k){let N=U.fog,W=k.geometry,D=w.isMeshStandardMaterial?U.environment:null,Y=(w.isMeshStandardMaterial?t:e).get(w.envMap||D),V=Y&&Y.mapping===ar?Y.image.height:null,Z=g[w.type];w.precision!==null&&(d=s.getMaxPrecision(w.precision),d!==w.precision&&console.warn("THREE.WebGLProgram.getParameters:",w.precision,"not supported, using",d,"instead."));let ie=W.morphAttributes.position||W.morphAttributes.normal||W.morphAttributes.color,re=ie!==void 0?ie.length:0,Re=0;W.morphAttributes.position!==void 0&&(Re=1),W.morphAttributes.normal!==void 0&&(Re=2),W.morphAttributes.color!==void 0&&(Re=3);let Xe,et,Ve,j;if(Z){let Qe=Pn[Z];Xe=Qe.vertexShader,et=Qe.fragmentShader}else Xe=w.vertexShader,et=w.fragmentShader,l.update(w),Ve=l.getVertexShaderID(w),j=l.getFragmentShaderID(w);let J=i.getRenderTarget(),fe=i.state.buffers.depth.getReversed(),Pe=k.isInstancedMesh===!0,ye=k.isBatchedMesh===!0,He=!!w.map,Mt=!!w.matcap,I=!!Y,dt=!!w.aoMap,Ue=!!w.lightMap,De=!!w.bumpMap,ge=!!w.normalMap,pt=!!w.displacementMap,be=!!w.emissiveMap,ke=!!w.metalnessMap,At=!!w.roughnessMap,xt=w.anisotropy>0,T=w.clearcoat>0,y=w.dispersion>0,B=w.iridescence>0,X=w.sheen>0,$=w.transmission>0,q=xt&&!!w.anisotropyMap,we=T&&!!w.clearcoatMap,se=T&&!!w.clearcoatNormalMap,ve=T&&!!w.clearcoatRoughnessMap,_e=B&&!!w.iridescenceMap,te=B&&!!w.iridescenceThicknessMap,he=X&&!!w.sheenColorMap,Ie=X&&!!w.sheenRoughnessMap,Me=!!w.specularMap,le=!!w.specularColorMap,ze=!!w.specularIntensityMap,F=$&&!!w.transmissionMap,ne=$&&!!w.thicknessMap,ae=!!w.gradientMap,de=!!w.alphaMap,Q=w.alphaTest>0,K=!!w.alphaHash,me=!!w.extensions,Fe=Xn;w.toneMapped&&(J===null||J.isXRRenderTarget===!0)&&(Fe=i.toneMapping);let ot={shaderID:Z,shaderType:w.type,shaderName:w.name,vertexShader:Xe,fragmentShader:et,defines:w.defines,customVertexShaderID:Ve,customFragmentShaderID:j,isRawShaderMaterial:w.isRawShaderMaterial===!0,glslVersion:w.glslVersion,precision:d,batching:ye,batchingColor:ye&&k._colorsTexture!==null,instancing:Pe,instancingColor:Pe&&k.instanceColor!==null,instancingMorph:Pe&&k.morphTexture!==null,supportsVertexTextures:f,outputColorSpace:J===null?i.outputColorSpace:J.isXRRenderTarget===!0?J.texture.colorSpace:mn,alphaToCoverage:!!w.alphaToCoverage,map:He,matcap:Mt,envMap:I,envMapMode:I&&Y.mapping,envMapCubeUVHeight:V,aoMap:dt,lightMap:Ue,bumpMap:De,normalMap:ge,displacementMap:f&&pt,emissiveMap:be,normalMapObjectSpace:ge&&w.normalMapType===Ih,normalMapTangentSpace:ge&&w.normalMapType===Ph,metalnessMap:ke,roughnessMap:At,anisotropy:xt,anisotropyMap:q,clearcoat:T,clearcoatMap:we,clearcoatNormalMap:se,clearcoatRoughnessMap:ve,dispersion:y,iridescence:B,iridescenceMap:_e,iridescenceThicknessMap:te,sheen:X,sheenColorMap:he,sheenRoughnessMap:Ie,specularMap:Me,specularColorMap:le,specularIntensityMap:ze,transmission:$,transmissionMap:F,thicknessMap:ne,gradientMap:ae,opaque:w.transparent===!1&&w.blending===_i&&w.alphaToCoverage===!1,alphaMap:de,alphaTest:Q,alphaHash:K,combine:w.combine,mapUv:He&&b(w.map.channel),aoMapUv:dt&&b(w.aoMap.channel),lightMapUv:Ue&&b(w.lightMap.channel),bumpMapUv:De&&b(w.bumpMap.channel),normalMapUv:ge&&b(w.normalMap.channel),displacementMapUv:pt&&b(w.displacementMap.channel),emissiveMapUv:be&&b(w.emissiveMap.channel),metalnessMapUv:ke&&b(w.metalnessMap.channel),roughnessMapUv:At&&b(w.roughnessMap.channel),anisotropyMapUv:q&&b(w.anisotropyMap.channel),clearcoatMapUv:we&&b(w.clearcoatMap.channel),clearcoatNormalMapUv:se&&b(w.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:ve&&b(w.clearcoatRoughnessMap.channel),iridescenceMapUv:_e&&b(w.iridescenceMap.channel),iridescenceThicknessMapUv:te&&b(w.iridescenceThicknessMap.channel),sheenColorMapUv:he&&b(w.sheenColorMap.channel),sheenRoughnessMapUv:Ie&&b(w.sheenRoughnessMap.channel),specularMapUv:Me&&b(w.specularMap.channel),specularColorMapUv:le&&b(w.specularColorMap.channel),specularIntensityMapUv:ze&&b(w.specularIntensityMap.channel),transmissionMapUv:F&&b(w.transmissionMap.channel),thicknessMapUv:ne&&b(w.thicknessMap.channel),alphaMapUv:de&&b(w.alphaMap.channel),vertexTangents:!!W.attributes.tangent&&(ge||xt),vertexColors:w.vertexColors,vertexAlphas:w.vertexColors===!0&&!!W.attributes.color&&W.attributes.color.itemSize===4,pointsUvs:k.isPoints===!0&&!!W.attributes.uv&&(He||de),fog:!!N,useFog:w.fog===!0,fogExp2:!!N&&N.isFogExp2,flatShading:w.flatShading===!0&&w.wireframe===!1,sizeAttenuation:w.sizeAttenuation===!0,logarithmicDepthBuffer:h,reversedDepthBuffer:fe,skinning:k.isSkinnedMesh===!0,morphTargets:W.morphAttributes.position!==void 0,morphNormals:W.morphAttributes.normal!==void 0,morphColors:W.morphAttributes.color!==void 0,morphTargetsCount:re,morphTextureStride:Re,numDirLights:M.directional.length,numPointLights:M.point.length,numSpotLights:M.spot.length,numSpotLightMaps:M.spotLightMap.length,numRectAreaLights:M.rectArea.length,numHemiLights:M.hemi.length,numDirLightShadows:M.directionalShadowMap.length,numPointLightShadows:M.pointShadowMap.length,numSpotLightShadows:M.spotShadowMap.length,numSpotLightShadowsWithMaps:M.numSpotLightShadowsWithMaps,numLightProbes:M.numLightProbes,numClippingPlanes:a.numPlanes,numClipIntersection:a.numIntersection,dithering:w.dithering,shadowMapEnabled:i.shadowMap.enabled&&C.length>0,shadowMapType:i.shadowMap.type,toneMapping:Fe,decodeVideoTexture:He&&w.map.isVideoTexture===!0&&Ke.getTransfer(w.map.colorSpace)===tt,decodeVideoTextureEmissive:be&&w.emissiveMap.isVideoTexture===!0&&Ke.getTransfer(w.emissiveMap.colorSpace)===tt,premultipliedAlpha:w.premultipliedAlpha,doubleSided:w.side===Ze,flipSided:w.side===It,useDepthPacking:w.depthPacking>=0,depthPacking:w.depthPacking||0,index0AttributeName:w.index0AttributeName,extensionClipCullDistance:me&&w.extensions.clipCullDistance===!0&&n.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(me&&w.extensions.multiDraw===!0||ye)&&n.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:n.has("KHR_parallel_shader_compile"),customProgramCacheKey:w.customProgramCacheKey()};return ot.vertexUv1s=c.has(1),ot.vertexUv2s=c.has(2),ot.vertexUv3s=c.has(3),c.clear(),ot}function p(w){let M=[];if(w.shaderID?M.push(w.shaderID):(M.push(w.customVertexShaderID),M.push(w.customFragmentShaderID)),w.defines!==void 0)for(let C in w.defines)M.push(C),M.push(w.defines[C]);return w.isRawShaderMaterial===!1&&(_(M,w),x(M,w),M.push(i.outputColorSpace)),M.push(w.customProgramCacheKey),M.join()}function _(w,M){w.push(M.precision),w.push(M.outputColorSpace),w.push(M.envMapMode),w.push(M.envMapCubeUVHeight),w.push(M.mapUv),w.push(M.alphaMapUv),w.push(M.lightMapUv),w.push(M.aoMapUv),w.push(M.bumpMapUv),w.push(M.normalMapUv),w.push(M.displacementMapUv),w.push(M.emissiveMapUv),w.push(M.metalnessMapUv),w.push(M.roughnessMapUv),w.push(M.anisotropyMapUv),w.push(M.clearcoatMapUv),w.push(M.clearcoatNormalMapUv),w.push(M.clearcoatRoughnessMapUv),w.push(M.iridescenceMapUv),w.push(M.iridescenceThicknessMapUv),w.push(M.sheenColorMapUv),w.push(M.sheenRoughnessMapUv),w.push(M.specularMapUv),w.push(M.specularColorMapUv),w.push(M.specularIntensityMapUv),w.push(M.transmissionMapUv),w.push(M.thicknessMapUv),w.push(M.combine),w.push(M.fogExp2),w.push(M.sizeAttenuation),w.push(M.morphTargetsCount),w.push(M.morphAttributeCount),w.push(M.numDirLights),w.push(M.numPointLights),w.push(M.numSpotLights),w.push(M.numSpotLightMaps),w.push(M.numHemiLights),w.push(M.numRectAreaLights),w.push(M.numDirLightShadows),w.push(M.numPointLightShadows),w.push(M.numSpotLightShadows),w.push(M.numSpotLightShadowsWithMaps),w.push(M.numLightProbes),w.push(M.shadowMapType),w.push(M.toneMapping),w.push(M.numClippingPlanes),w.push(M.numClipIntersection),w.push(M.depthPacking)}function x(w,M){o.disableAll(),M.supportsVertexTextures&&o.enable(0),M.instancing&&o.enable(1),M.instancingColor&&o.enable(2),M.instancingMorph&&o.enable(3),M.matcap&&o.enable(4),M.envMap&&o.enable(5),M.normalMapObjectSpace&&o.enable(6),M.normalMapTangentSpace&&o.enable(7),M.clearcoat&&o.enable(8),M.iridescence&&o.enable(9),M.alphaTest&&o.enable(10),M.vertexColors&&o.enable(11),M.vertexAlphas&&o.enable(12),M.vertexUv1s&&o.enable(13),M.vertexUv2s&&o.enable(14),M.vertexUv3s&&o.enable(15),M.vertexTangents&&o.enable(16),M.anisotropy&&o.enable(17),M.alphaHash&&o.enable(18),M.batching&&o.enable(19),M.dispersion&&o.enable(20),M.batchingColor&&o.enable(21),M.gradientMap&&o.enable(22),w.push(o.mask),o.disableAll(),M.fog&&o.enable(0),M.useFog&&o.enable(1),M.flatShading&&o.enable(2),M.logarithmicDepthBuffer&&o.enable(3),M.reversedDepthBuffer&&o.enable(4),M.skinning&&o.enable(5),M.morphTargets&&o.enable(6),M.morphNormals&&o.enable(7),M.morphColors&&o.enable(8),M.premultipliedAlpha&&o.enable(9),M.shadowMapEnabled&&o.enable(10),M.doubleSided&&o.enable(11),M.flipSided&&o.enable(12),M.useDepthPacking&&o.enable(13),M.dithering&&o.enable(14),M.transmission&&o.enable(15),M.sheen&&o.enable(16),M.opaque&&o.enable(17),M.pointsUvs&&o.enable(18),M.decodeVideoTexture&&o.enable(19),M.decodeVideoTextureEmissive&&o.enable(20),M.alphaToCoverage&&o.enable(21),w.push(o.mask)}function v(w){let M=g[w.type],C;if(M){let U=Pn[M];C=mo.clone(U.uniforms)}else C=w.uniforms;return C}function S(w,M){let C;for(let U=0,k=u.length;U<k;U++){let N=u[U];if(N.cacheKey===M){C=N,++C.usedTimes;break}}return C===void 0&&(C=new N0(i,M,w,r),u.push(C)),C}function A(w){if(--w.usedTimes===0){let M=u.indexOf(w);u[M]=u[u.length-1],u.pop(),w.destroy()}}function R(w){l.remove(w)}function P(){l.dispose()}return{getParameters:m,getProgramCacheKey:p,getUniforms:v,acquireProgram:S,releaseProgram:A,releaseShaderCache:R,programs:u,dispose:P}}function k0(){let i=new WeakMap;function e(a){return i.has(a)}function t(a){let o=i.get(a);return o===void 0&&(o={},i.set(a,o)),o}function n(a){i.delete(a)}function s(a,o,l){i.get(a)[o]=l}function r(){i=new WeakMap}return{has:e,get:t,remove:n,update:s,dispose:r}}function B0(i,e){return i.groupOrder!==e.groupOrder?i.groupOrder-e.groupOrder:i.renderOrder!==e.renderOrder?i.renderOrder-e.renderOrder:i.material.id!==e.material.id?i.material.id-e.material.id:i.z!==e.z?i.z-e.z:i.id-e.id}function du(i,e){return i.groupOrder!==e.groupOrder?i.groupOrder-e.groupOrder:i.renderOrder!==e.renderOrder?i.renderOrder-e.renderOrder:i.z!==e.z?e.z-i.z:i.id-e.id}function pu(){let i=[],e=0,t=[],n=[],s=[];function r(){e=0,t.length=0,n.length=0,s.length=0}function a(h,f,d,g,b,m){let p=i[e];return p===void 0?(p={id:h.id,object:h,geometry:f,material:d,groupOrder:g,renderOrder:h.renderOrder,z:b,group:m},i[e]=p):(p.id=h.id,p.object=h,p.geometry=f,p.material=d,p.groupOrder=g,p.renderOrder=h.renderOrder,p.z=b,p.group=m),e++,p}function o(h,f,d,g,b,m){let p=a(h,f,d,g,b,m);d.transmission>0?n.push(p):d.transparent===!0?s.push(p):t.push(p)}function l(h,f,d,g,b,m){let p=a(h,f,d,g,b,m);d.transmission>0?n.unshift(p):d.transparent===!0?s.unshift(p):t.unshift(p)}function c(h,f){t.length>1&&t.sort(h||B0),n.length>1&&n.sort(f||du),s.length>1&&s.sort(f||du)}function u(){for(let h=e,f=i.length;h<f;h++){let d=i[h];if(d.id===null)break;d.id=null,d.object=null,d.geometry=null,d.material=null,d.group=null}}return{opaque:t,transmissive:n,transparent:s,init:r,push:o,unshift:l,finish:u,sort:c}}function V0(){let i=new WeakMap;function e(n,s){let r=i.get(n),a;return r===void 0?(a=new pu,i.set(n,[a])):s>=r.length?(a=new pu,r.push(a)):a=r[s],a}function t(){i=new WeakMap}return{get:e,dispose:t}}function G0(){let i={};return{get:function(e){if(i[e.id]!==void 0)return i[e.id];let t;switch(e.type){case"DirectionalLight":t={direction:new L,color:new Ge};break;case"SpotLight":t={position:new L,direction:new L,color:new Ge,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":t={position:new L,color:new Ge,distance:0,decay:0};break;case"HemisphereLight":t={direction:new L,skyColor:new Ge,groundColor:new Ge};break;case"RectAreaLight":t={color:new Ge,position:new L,halfWidth:new L,halfHeight:new L};break}return i[e.id]=t,t}}}function H0(){let i={};return{get:function(e){if(i[e.id]!==void 0)return i[e.id];let t;switch(e.type){case"DirectionalLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new xe};break;case"SpotLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new xe};break;case"PointLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new xe,shadowCameraNear:1,shadowCameraFar:1e3};break}return i[e.id]=t,t}}}var W0=0;function q0(i,e){return(e.castShadow?2:0)-(i.castShadow?2:0)+(e.map?1:0)-(i.map?1:0)}function X0(i){let e=new G0,t=H0(),n={version:0,hash:{directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let c=0;c<9;c++)n.probe.push(new L);let s=new L,r=new Oe,a=new Oe;function o(c){let u=0,h=0,f=0;for(let w=0;w<9;w++)n.probe[w].set(0,0,0);let d=0,g=0,b=0,m=0,p=0,_=0,x=0,v=0,S=0,A=0,R=0;c.sort(q0);for(let w=0,M=c.length;w<M;w++){let C=c[w],U=C.color,k=C.intensity,N=C.distance,W=C.shadow&&C.shadow.map?C.shadow.map.texture:null;if(C.isAmbientLight)u+=U.r*k,h+=U.g*k,f+=U.b*k;else if(C.isLightProbe){for(let D=0;D<9;D++)n.probe[D].addScaledVector(C.sh.coefficients[D],k);R++}else if(C.isDirectionalLight){let D=e.get(C);if(D.color.copy(C.color).multiplyScalar(C.intensity),C.castShadow){let Y=C.shadow,V=t.get(C);V.shadowIntensity=Y.intensity,V.shadowBias=Y.bias,V.shadowNormalBias=Y.normalBias,V.shadowRadius=Y.radius,V.shadowMapSize=Y.mapSize,n.directionalShadow[d]=V,n.directionalShadowMap[d]=W,n.directionalShadowMatrix[d]=C.shadow.matrix,_++}n.directional[d]=D,d++}else if(C.isSpotLight){let D=e.get(C);D.position.setFromMatrixPosition(C.matrixWorld),D.color.copy(U).multiplyScalar(k),D.distance=N,D.coneCos=Math.cos(C.angle),D.penumbraCos=Math.cos(C.angle*(1-C.penumbra)),D.decay=C.decay,n.spot[b]=D;let Y=C.shadow;if(C.map&&(n.spotLightMap[S]=C.map,S++,Y.updateMatrices(C),C.castShadow&&A++),n.spotLightMatrix[b]=Y.matrix,C.castShadow){let V=t.get(C);V.shadowIntensity=Y.intensity,V.shadowBias=Y.bias,V.shadowNormalBias=Y.normalBias,V.shadowRadius=Y.radius,V.shadowMapSize=Y.mapSize,n.spotShadow[b]=V,n.spotShadowMap[b]=W,v++}b++}else if(C.isRectAreaLight){let D=e.get(C);D.color.copy(U).multiplyScalar(k),D.halfWidth.set(C.width*.5,0,0),D.halfHeight.set(0,C.height*.5,0),n.rectArea[m]=D,m++}else if(C.isPointLight){let D=e.get(C);if(D.color.copy(C.color).multiplyScalar(C.intensity),D.distance=C.distance,D.decay=C.decay,C.castShadow){let Y=C.shadow,V=t.get(C);V.shadowIntensity=Y.intensity,V.shadowBias=Y.bias,V.shadowNormalBias=Y.normalBias,V.shadowRadius=Y.radius,V.shadowMapSize=Y.mapSize,V.shadowCameraNear=Y.camera.near,V.shadowCameraFar=Y.camera.far,n.pointShadow[g]=V,n.pointShadowMap[g]=W,n.pointShadowMatrix[g]=C.shadow.matrix,x++}n.point[g]=D,g++}else if(C.isHemisphereLight){let D=e.get(C);D.skyColor.copy(C.color).multiplyScalar(k),D.groundColor.copy(C.groundColor).multiplyScalar(k),n.hemi[p]=D,p++}}m>0&&(i.has("OES_texture_float_linear")===!0?(n.rectAreaLTC1=oe.LTC_FLOAT_1,n.rectAreaLTC2=oe.LTC_FLOAT_2):(n.rectAreaLTC1=oe.LTC_HALF_1,n.rectAreaLTC2=oe.LTC_HALF_2)),n.ambient[0]=u,n.ambient[1]=h,n.ambient[2]=f;let P=n.hash;(P.directionalLength!==d||P.pointLength!==g||P.spotLength!==b||P.rectAreaLength!==m||P.hemiLength!==p||P.numDirectionalShadows!==_||P.numPointShadows!==x||P.numSpotShadows!==v||P.numSpotMaps!==S||P.numLightProbes!==R)&&(n.directional.length=d,n.spot.length=b,n.rectArea.length=m,n.point.length=g,n.hemi.length=p,n.directionalShadow.length=_,n.directionalShadowMap.length=_,n.pointShadow.length=x,n.pointShadowMap.length=x,n.spotShadow.length=v,n.spotShadowMap.length=v,n.directionalShadowMatrix.length=_,n.pointShadowMatrix.length=x,n.spotLightMatrix.length=v+S-A,n.spotLightMap.length=S,n.numSpotLightShadowsWithMaps=A,n.numLightProbes=R,P.directionalLength=d,P.pointLength=g,P.spotLength=b,P.rectAreaLength=m,P.hemiLength=p,P.numDirectionalShadows=_,P.numPointShadows=x,P.numSpotShadows=v,P.numSpotMaps=S,P.numLightProbes=R,n.version=W0++)}function l(c,u){let h=0,f=0,d=0,g=0,b=0,m=u.matrixWorldInverse;for(let p=0,_=c.length;p<_;p++){let x=c[p];if(x.isDirectionalLight){let v=n.directional[h];v.direction.setFromMatrixPosition(x.matrixWorld),s.setFromMatrixPosition(x.target.matrixWorld),v.direction.sub(s),v.direction.transformDirection(m),h++}else if(x.isSpotLight){let v=n.spot[d];v.position.setFromMatrixPosition(x.matrixWorld),v.position.applyMatrix4(m),v.direction.setFromMatrixPosition(x.matrixWorld),s.setFromMatrixPosition(x.target.matrixWorld),v.direction.sub(s),v.direction.transformDirection(m),d++}else if(x.isRectAreaLight){let v=n.rectArea[g];v.position.setFromMatrixPosition(x.matrixWorld),v.position.applyMatrix4(m),a.identity(),r.copy(x.matrixWorld),r.premultiply(m),a.extractRotation(r),v.halfWidth.set(x.width*.5,0,0),v.halfHeight.set(0,x.height*.5,0),v.halfWidth.applyMatrix4(a),v.halfHeight.applyMatrix4(a),g++}else if(x.isPointLight){let v=n.point[f];v.position.setFromMatrixPosition(x.matrixWorld),v.position.applyMatrix4(m),f++}else if(x.isHemisphereLight){let v=n.hemi[b];v.direction.setFromMatrixPosition(x.matrixWorld),v.direction.transformDirection(m),b++}}}return{setup:o,setupView:l,state:n}}function mu(i){let e=new X0(i),t=[],n=[];function s(u){c.camera=u,t.length=0,n.length=0}function r(u){t.push(u)}function a(u){n.push(u)}function o(){e.setup(t)}function l(u){e.setupView(t,u)}let c={lightsArray:t,shadowsArray:n,camera:null,lights:e,transmissionRenderTarget:{}};return{init:s,state:c,setupLights:o,setupLightsView:l,pushLight:r,pushShadow:a}}function j0(i){let e=new WeakMap;function t(s,r=0){let a=e.get(s),o;return a===void 0?(o=new mu(i),e.set(s,[o])):r>=a.length?(o=new mu(i),a.push(o)):o=a[r],o}function n(){e=new WeakMap}return{get:t,dispose:n}}var Y0=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,K0=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
#include <packing>
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = unpackRGBATo2Half( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ) );
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = unpackRGBAToDepth( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ) );
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( squared_mean - mean * mean );
	gl_FragColor = pack2HalfToRGBA( vec2( mean, std_dev ) );
}`;function J0(i,e,t){let n=new Rn,s=new xe,r=new xe,a=new rt,o=new ha({depthPacking:Ch}),l=new ua,c={},u=t.maxTextureSize,h={[pn]:It,[It]:pn,[Ze]:Ze},f=new at({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new xe},radius:{value:4}},vertexShader:Y0,fragmentShader:K0}),d=f.clone();d.defines.HORIZONTAL_PASS=1;let g=new ht;g.setAttribute("position",new je(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));let b=new Ye(g,f),m=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=vl;let p=this.type;this.render=function(A,R,P){if(m.enabled===!1||m.autoUpdate===!1&&m.needsUpdate===!1||A.length===0)return;let w=i.getRenderTarget(),M=i.getActiveCubeFace(),C=i.getActiveMipmapLevel(),U=i.state;U.setBlending(qn),U.buffers.depth.getReversed()===!0?U.buffers.color.setClear(0,0,0,0):U.buffers.color.setClear(1,1,1,1),U.buffers.depth.setTest(!0),U.setScissorTest(!1);let k=p!==Cn&&this.type===Cn,N=p===Cn&&this.type!==Cn;for(let W=0,D=A.length;W<D;W++){let Y=A[W],V=Y.shadow;if(V===void 0){console.warn("THREE.WebGLShadowMap:",Y,"has no shadow.");continue}if(V.autoUpdate===!1&&V.needsUpdate===!1)continue;s.copy(V.mapSize);let Z=V.getFrameExtents();if(s.multiply(Z),r.copy(V.mapSize),(s.x>u||s.y>u)&&(s.x>u&&(r.x=Math.floor(u/Z.x),s.x=r.x*Z.x,V.mapSize.x=r.x),s.y>u&&(r.y=Math.floor(u/Z.y),s.y=r.y*Z.y,V.mapSize.y=r.y)),V.map===null||k===!0||N===!0){let re=this.type!==Cn?{minFilter:Gt,magFilter:Gt}:{};V.map!==null&&V.map.dispose(),V.map=new rn(s.x,s.y,re),V.map.texture.name=Y.name+".shadowMap",V.camera.updateProjectionMatrix()}i.setRenderTarget(V.map),i.clear();let ie=V.getViewportCount();for(let re=0;re<ie;re++){let Re=V.getViewport(re);a.set(r.x*Re.x,r.y*Re.y,r.x*Re.z,r.y*Re.w),U.viewport(a),V.updateMatrices(Y,re),n=V.getFrustum(),v(R,P,V.camera,Y,this.type)}V.isPointLightShadow!==!0&&this.type===Cn&&_(V,P),V.needsUpdate=!1}p=this.type,m.needsUpdate=!1,i.setRenderTarget(w,M,C)};function _(A,R){let P=e.update(b);f.defines.VSM_SAMPLES!==A.blurSamples&&(f.defines.VSM_SAMPLES=A.blurSamples,d.defines.VSM_SAMPLES=A.blurSamples,f.needsUpdate=!0,d.needsUpdate=!0),A.mapPass===null&&(A.mapPass=new rn(s.x,s.y)),f.uniforms.shadow_pass.value=A.map.texture,f.uniforms.resolution.value=A.mapSize,f.uniforms.radius.value=A.radius,i.setRenderTarget(A.mapPass),i.clear(),i.renderBufferDirect(R,null,P,f,b,null),d.uniforms.shadow_pass.value=A.mapPass.texture,d.uniforms.resolution.value=A.mapSize,d.uniforms.radius.value=A.radius,i.setRenderTarget(A.map),i.clear(),i.renderBufferDirect(R,null,P,d,b,null)}function x(A,R,P,w){let M=null,C=P.isPointLight===!0?A.customDistanceMaterial:A.customDepthMaterial;if(C!==void 0)M=C;else if(M=P.isPointLight===!0?l:o,i.localClippingEnabled&&R.clipShadows===!0&&Array.isArray(R.clippingPlanes)&&R.clippingPlanes.length!==0||R.displacementMap&&R.displacementScale!==0||R.alphaMap&&R.alphaTest>0||R.map&&R.alphaTest>0||R.alphaToCoverage===!0){let U=M.uuid,k=R.uuid,N=c[U];N===void 0&&(N={},c[U]=N);let W=N[k];W===void 0&&(W=M.clone(),N[k]=W,R.addEventListener("dispose",S)),M=W}if(M.visible=R.visible,M.wireframe=R.wireframe,w===Cn?M.side=R.shadowSide!==null?R.shadowSide:R.side:M.side=R.shadowSide!==null?R.shadowSide:h[R.side],M.alphaMap=R.alphaMap,M.alphaTest=R.alphaToCoverage===!0?.5:R.alphaTest,M.map=R.map,M.clipShadows=R.clipShadows,M.clippingPlanes=R.clippingPlanes,M.clipIntersection=R.clipIntersection,M.displacementMap=R.displacementMap,M.displacementScale=R.displacementScale,M.displacementBias=R.displacementBias,M.wireframeLinewidth=R.wireframeLinewidth,M.linewidth=R.linewidth,P.isPointLight===!0&&M.isMeshDistanceMaterial===!0){let U=i.properties.get(M);U.light=P}return M}function v(A,R,P,w,M){if(A.visible===!1)return;if(A.layers.test(R.layers)&&(A.isMesh||A.isLine||A.isPoints)&&(A.castShadow||A.receiveShadow&&M===Cn)&&(!A.frustumCulled||n.intersectsObject(A))){A.modelViewMatrix.multiplyMatrices(P.matrixWorldInverse,A.matrixWorld);let k=e.update(A),N=A.material;if(Array.isArray(N)){let W=k.groups;for(let D=0,Y=W.length;D<Y;D++){let V=W[D],Z=N[V.materialIndex];if(Z&&Z.visible){let ie=x(A,Z,w,M);A.onBeforeShadow(i,A,R,P,k,ie,V),i.renderBufferDirect(P,null,k,ie,A,V),A.onAfterShadow(i,A,R,P,k,ie,V)}}}else if(N.visible){let W=x(A,N,w,M);A.onBeforeShadow(i,A,R,P,k,W,null),i.renderBufferDirect(P,null,k,W,A,null),A.onAfterShadow(i,A,R,P,k,W,null)}}let U=A.children;for(let k=0,N=U.length;k<N;k++)v(U[k],R,P,w,M)}function S(A){A.target.removeEventListener("dispose",S);for(let P in c){let w=c[P],M=A.target.uuid;M in w&&(w[M].dispose(),delete w[M])}}}var Z0={[wa]:Sa,[Ea]:Ra,[Aa]:Ca,[Mi]:Ta,[Sa]:wa,[Ra]:Ea,[Ca]:Aa,[Ta]:Mi};function $0(i,e){function t(){let F=!1,ne=new rt,ae=null,de=new rt(0,0,0,0);return{setMask:function(Q){ae!==Q&&!F&&(i.colorMask(Q,Q,Q,Q),ae=Q)},setLocked:function(Q){F=Q},setClear:function(Q,K,me,Fe,ot){ot===!0&&(Q*=Fe,K*=Fe,me*=Fe),ne.set(Q,K,me,Fe),de.equals(ne)===!1&&(i.clearColor(Q,K,me,Fe),de.copy(ne))},reset:function(){F=!1,ae=null,de.set(-1,0,0,0)}}}function n(){let F=!1,ne=!1,ae=null,de=null,Q=null;return{setReversed:function(K){if(ne!==K){let me=e.get("EXT_clip_control");K?me.clipControlEXT(me.LOWER_LEFT_EXT,me.ZERO_TO_ONE_EXT):me.clipControlEXT(me.LOWER_LEFT_EXT,me.NEGATIVE_ONE_TO_ONE_EXT),ne=K;let Fe=Q;Q=null,this.setClear(Fe)}},getReversed:function(){return ne},setTest:function(K){K?J(i.DEPTH_TEST):fe(i.DEPTH_TEST)},setMask:function(K){ae!==K&&!F&&(i.depthMask(K),ae=K)},setFunc:function(K){if(ne&&(K=Z0[K]),de!==K){switch(K){case wa:i.depthFunc(i.NEVER);break;case Sa:i.depthFunc(i.ALWAYS);break;case Ea:i.depthFunc(i.LESS);break;case Mi:i.depthFunc(i.LEQUAL);break;case Aa:i.depthFunc(i.EQUAL);break;case Ta:i.depthFunc(i.GEQUAL);break;case Ra:i.depthFunc(i.GREATER);break;case Ca:i.depthFunc(i.NOTEQUAL);break;default:i.depthFunc(i.LEQUAL)}de=K}},setLocked:function(K){F=K},setClear:function(K){Q!==K&&(ne&&(K=1-K),i.clearDepth(K),Q=K)},reset:function(){F=!1,ae=null,de=null,Q=null,ne=!1}}}function s(){let F=!1,ne=null,ae=null,de=null,Q=null,K=null,me=null,Fe=null,ot=null;return{setTest:function(Qe){F||(Qe?J(i.STENCIL_TEST):fe(i.STENCIL_TEST))},setMask:function(Qe){ne!==Qe&&!F&&(i.stencilMask(Qe),ne=Qe)},setFunc:function(Qe,In,Sn){(ae!==Qe||de!==In||Q!==Sn)&&(i.stencilFunc(Qe,In,Sn),ae=Qe,de=In,Q=Sn)},setOp:function(Qe,In,Sn){(K!==Qe||me!==In||Fe!==Sn)&&(i.stencilOp(Qe,In,Sn),K=Qe,me=In,Fe=Sn)},setLocked:function(Qe){F=Qe},setClear:function(Qe){ot!==Qe&&(i.clearStencil(Qe),ot=Qe)},reset:function(){F=!1,ne=null,ae=null,de=null,Q=null,K=null,me=null,Fe=null,ot=null}}}let r=new t,a=new n,o=new s,l=new WeakMap,c=new WeakMap,u={},h={},f=new WeakMap,d=[],g=null,b=!1,m=null,p=null,_=null,x=null,v=null,S=null,A=null,R=new Ge(0,0,0),P=0,w=!1,M=null,C=null,U=null,k=null,N=null,W=i.getParameter(i.MAX_COMBINED_TEXTURE_IMAGE_UNITS),D=!1,Y=0,V=i.getParameter(i.VERSION);V.indexOf("WebGL")!==-1?(Y=parseFloat(/^WebGL (\d)/.exec(V)[1]),D=Y>=1):V.indexOf("OpenGL ES")!==-1&&(Y=parseFloat(/^OpenGL ES (\d)/.exec(V)[1]),D=Y>=2);let Z=null,ie={},re=i.getParameter(i.SCISSOR_BOX),Re=i.getParameter(i.VIEWPORT),Xe=new rt().fromArray(re),et=new rt().fromArray(Re);function Ve(F,ne,ae,de){let Q=new Uint8Array(4),K=i.createTexture();i.bindTexture(F,K),i.texParameteri(F,i.TEXTURE_MIN_FILTER,i.NEAREST),i.texParameteri(F,i.TEXTURE_MAG_FILTER,i.NEAREST);for(let me=0;me<ae;me++)F===i.TEXTURE_3D||F===i.TEXTURE_2D_ARRAY?i.texImage3D(ne,0,i.RGBA,1,1,de,0,i.RGBA,i.UNSIGNED_BYTE,Q):i.texImage2D(ne+me,0,i.RGBA,1,1,0,i.RGBA,i.UNSIGNED_BYTE,Q);return K}let j={};j[i.TEXTURE_2D]=Ve(i.TEXTURE_2D,i.TEXTURE_2D,1),j[i.TEXTURE_CUBE_MAP]=Ve(i.TEXTURE_CUBE_MAP,i.TEXTURE_CUBE_MAP_POSITIVE_X,6),j[i.TEXTURE_2D_ARRAY]=Ve(i.TEXTURE_2D_ARRAY,i.TEXTURE_2D_ARRAY,1,1),j[i.TEXTURE_3D]=Ve(i.TEXTURE_3D,i.TEXTURE_3D,1,1),r.setClear(0,0,0,1),a.setClear(1),o.setClear(0),J(i.DEPTH_TEST),a.setFunc(Mi),De(!1),ge(bl),J(i.CULL_FACE),dt(qn);function J(F){u[F]!==!0&&(i.enable(F),u[F]=!0)}function fe(F){u[F]!==!1&&(i.disable(F),u[F]=!1)}function Pe(F,ne){return h[F]!==ne?(i.bindFramebuffer(F,ne),h[F]=ne,F===i.DRAW_FRAMEBUFFER&&(h[i.FRAMEBUFFER]=ne),F===i.FRAMEBUFFER&&(h[i.DRAW_FRAMEBUFFER]=ne),!0):!1}function ye(F,ne){let ae=d,de=!1;if(F){ae=f.get(ne),ae===void 0&&(ae=[],f.set(ne,ae));let Q=F.textures;if(ae.length!==Q.length||ae[0]!==i.COLOR_ATTACHMENT0){for(let K=0,me=Q.length;K<me;K++)ae[K]=i.COLOR_ATTACHMENT0+K;ae.length=Q.length,de=!0}}else ae[0]!==i.BACK&&(ae[0]=i.BACK,de=!0);de&&i.drawBuffers(ae)}function He(F){return g!==F?(i.useProgram(F),g=F,!0):!1}let Mt={[ri]:i.FUNC_ADD,[th]:i.FUNC_SUBTRACT,[nh]:i.FUNC_REVERSE_SUBTRACT};Mt[ih]=i.MIN,Mt[sh]=i.MAX;let I={[rh]:i.ZERO,[ah]:i.ONE,[oh]:i.SRC_COLOR,[jr]:i.SRC_ALPHA,[dh]:i.SRC_ALPHA_SATURATE,[uh]:i.DST_COLOR,[ch]:i.DST_ALPHA,[lh]:i.ONE_MINUS_SRC_COLOR,[Yr]:i.ONE_MINUS_SRC_ALPHA,[fh]:i.ONE_MINUS_DST_COLOR,[hh]:i.ONE_MINUS_DST_ALPHA,[ph]:i.CONSTANT_COLOR,[mh]:i.ONE_MINUS_CONSTANT_COLOR,[gh]:i.CONSTANT_ALPHA,[bh]:i.ONE_MINUS_CONSTANT_ALPHA};function dt(F,ne,ae,de,Q,K,me,Fe,ot,Qe){if(F===qn){b===!0&&(fe(i.BLEND),b=!1);return}if(b===!1&&(J(i.BLEND),b=!0),F!==eh){if(F!==m||Qe!==w){if((p!==ri||v!==ri)&&(i.blendEquation(i.FUNC_ADD),p=ri,v=ri),Qe)switch(F){case _i:i.blendFuncSeparate(i.ONE,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case xl:i.blendFunc(i.ONE,i.ONE);break;case yl:i.blendFuncSeparate(i.ZERO,i.ONE_MINUS_SRC_COLOR,i.ZERO,i.ONE);break;case _l:i.blendFuncSeparate(i.DST_COLOR,i.ONE_MINUS_SRC_ALPHA,i.ZERO,i.ONE);break;default:console.error("THREE.WebGLState: Invalid blending: ",F);break}else switch(F){case _i:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case xl:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE,i.ONE,i.ONE);break;case yl:console.error("THREE.WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true");break;case _l:console.error("THREE.WebGLState: MultiplyBlending requires material.premultipliedAlpha = true");break;default:console.error("THREE.WebGLState: Invalid blending: ",F);break}_=null,x=null,S=null,A=null,R.set(0,0,0),P=0,m=F,w=Qe}return}Q=Q||ne,K=K||ae,me=me||de,(ne!==p||Q!==v)&&(i.blendEquationSeparate(Mt[ne],Mt[Q]),p=ne,v=Q),(ae!==_||de!==x||K!==S||me!==A)&&(i.blendFuncSeparate(I[ae],I[de],I[K],I[me]),_=ae,x=de,S=K,A=me),(Fe.equals(R)===!1||ot!==P)&&(i.blendColor(Fe.r,Fe.g,Fe.b,ot),R.copy(Fe),P=ot),m=F,w=!1}function Ue(F,ne){F.side===Ze?fe(i.CULL_FACE):J(i.CULL_FACE);let ae=F.side===It;ne&&(ae=!ae),De(ae),F.blending===_i&&F.transparent===!1?dt(qn):dt(F.blending,F.blendEquation,F.blendSrc,F.blendDst,F.blendEquationAlpha,F.blendSrcAlpha,F.blendDstAlpha,F.blendColor,F.blendAlpha,F.premultipliedAlpha),a.setFunc(F.depthFunc),a.setTest(F.depthTest),a.setMask(F.depthWrite),r.setMask(F.colorWrite);let de=F.stencilWrite;o.setTest(de),de&&(o.setMask(F.stencilWriteMask),o.setFunc(F.stencilFunc,F.stencilRef,F.stencilFuncMask),o.setOp(F.stencilFail,F.stencilZFail,F.stencilZPass)),be(F.polygonOffset,F.polygonOffsetFactor,F.polygonOffsetUnits),F.alphaToCoverage===!0?J(i.SAMPLE_ALPHA_TO_COVERAGE):fe(i.SAMPLE_ALPHA_TO_COVERAGE)}function De(F){M!==F&&(F?i.frontFace(i.CW):i.frontFace(i.CCW),M=F)}function ge(F){F!==Zc?(J(i.CULL_FACE),F!==C&&(F===bl?i.cullFace(i.BACK):F===$c?i.cullFace(i.FRONT):i.cullFace(i.FRONT_AND_BACK))):fe(i.CULL_FACE),C=F}function pt(F){F!==U&&(D&&i.lineWidth(F),U=F)}function be(F,ne,ae){F?(J(i.POLYGON_OFFSET_FILL),(k!==ne||N!==ae)&&(i.polygonOffset(ne,ae),k=ne,N=ae)):fe(i.POLYGON_OFFSET_FILL)}function ke(F){F?J(i.SCISSOR_TEST):fe(i.SCISSOR_TEST)}function At(F){F===void 0&&(F=i.TEXTURE0+W-1),Z!==F&&(i.activeTexture(F),Z=F)}function xt(F,ne,ae){ae===void 0&&(Z===null?ae=i.TEXTURE0+W-1:ae=Z);let de=ie[ae];de===void 0&&(de={type:void 0,texture:void 0},ie[ae]=de),(de.type!==F||de.texture!==ne)&&(Z!==ae&&(i.activeTexture(ae),Z=ae),i.bindTexture(F,ne||j[F]),de.type=F,de.texture=ne)}function T(){let F=ie[Z];F!==void 0&&F.type!==void 0&&(i.bindTexture(F.type,null),F.type=void 0,F.texture=void 0)}function y(){try{i.compressedTexImage2D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function B(){try{i.compressedTexImage3D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function X(){try{i.texSubImage2D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function $(){try{i.texSubImage3D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function q(){try{i.compressedTexSubImage2D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function we(){try{i.compressedTexSubImage3D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function se(){try{i.texStorage2D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function ve(){try{i.texStorage3D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function _e(){try{i.texImage2D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function te(){try{i.texImage3D(...arguments)}catch(F){console.error("THREE.WebGLState:",F)}}function he(F){Xe.equals(F)===!1&&(i.scissor(F.x,F.y,F.z,F.w),Xe.copy(F))}function Ie(F){et.equals(F)===!1&&(i.viewport(F.x,F.y,F.z,F.w),et.copy(F))}function Me(F,ne){let ae=c.get(ne);ae===void 0&&(ae=new WeakMap,c.set(ne,ae));let de=ae.get(F);de===void 0&&(de=i.getUniformBlockIndex(ne,F.name),ae.set(F,de))}function le(F,ne){let de=c.get(ne).get(F);l.get(ne)!==de&&(i.uniformBlockBinding(ne,de,F.__bindingPointIndex),l.set(ne,de))}function ze(){i.disable(i.BLEND),i.disable(i.CULL_FACE),i.disable(i.DEPTH_TEST),i.disable(i.POLYGON_OFFSET_FILL),i.disable(i.SCISSOR_TEST),i.disable(i.STENCIL_TEST),i.disable(i.SAMPLE_ALPHA_TO_COVERAGE),i.blendEquation(i.FUNC_ADD),i.blendFunc(i.ONE,i.ZERO),i.blendFuncSeparate(i.ONE,i.ZERO,i.ONE,i.ZERO),i.blendColor(0,0,0,0),i.colorMask(!0,!0,!0,!0),i.clearColor(0,0,0,0),i.depthMask(!0),i.depthFunc(i.LESS),a.setReversed(!1),i.clearDepth(1),i.stencilMask(4294967295),i.stencilFunc(i.ALWAYS,0,4294967295),i.stencilOp(i.KEEP,i.KEEP,i.KEEP),i.clearStencil(0),i.cullFace(i.BACK),i.frontFace(i.CCW),i.polygonOffset(0,0),i.activeTexture(i.TEXTURE0),i.bindFramebuffer(i.FRAMEBUFFER,null),i.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),i.bindFramebuffer(i.READ_FRAMEBUFFER,null),i.useProgram(null),i.lineWidth(1),i.scissor(0,0,i.canvas.width,i.canvas.height),i.viewport(0,0,i.canvas.width,i.canvas.height),u={},Z=null,ie={},h={},f=new WeakMap,d=[],g=null,b=!1,m=null,p=null,_=null,x=null,v=null,S=null,A=null,R=new Ge(0,0,0),P=0,w=!1,M=null,C=null,U=null,k=null,N=null,Xe.set(0,0,i.canvas.width,i.canvas.height),et.set(0,0,i.canvas.width,i.canvas.height),r.reset(),a.reset(),o.reset()}return{buffers:{color:r,depth:a,stencil:o},enable:J,disable:fe,bindFramebuffer:Pe,drawBuffers:ye,useProgram:He,setBlending:dt,setMaterial:Ue,setFlipSided:De,setCullFace:ge,setLineWidth:pt,setPolygonOffset:be,setScissorTest:ke,activeTexture:At,bindTexture:xt,unbindTexture:T,compressedTexImage2D:y,compressedTexImage3D:B,texImage2D:_e,texImage3D:te,updateUBOMapping:Me,uniformBlockBinding:le,texStorage2D:se,texStorage3D:ve,texSubImage2D:X,texSubImage3D:$,compressedTexSubImage2D:q,compressedTexSubImage3D:we,scissor:he,viewport:Ie,reset:ze}}function Q0(i,e,t,n,s,r,a){let o=e.has("WEBGL_multisampled_render_to_texture")?e.get("WEBGL_multisampled_render_to_texture"):null,l=typeof navigator>"u"?!1:/OculusBrowser/g.test(navigator.userAgent),c=new xe,u=new WeakMap,h,f=new WeakMap,d=!1;try{d=typeof OffscreenCanvas<"u"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function g(T,y){return d?new OffscreenCanvas(T,y):es("canvas")}function b(T,y,B){let X=1,$=xt(T);if(($.width>B||$.height>B)&&(X=B/Math.max($.width,$.height)),X<1)if(typeof HTMLImageElement<"u"&&T instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&T instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&T instanceof ImageBitmap||typeof VideoFrame<"u"&&T instanceof VideoFrame){let q=Math.floor(X*$.width),we=Math.floor(X*$.height);h===void 0&&(h=g(q,we));let se=y?g(q,we):h;return se.width=q,se.height=we,se.getContext("2d").drawImage(T,0,0,q,we),console.warn("THREE.WebGLRenderer: Texture has been resized from ("+$.width+"x"+$.height+") to ("+q+"x"+we+")."),se}else return"data"in T&&console.warn("THREE.WebGLRenderer: Image in DataTexture is too big ("+$.width+"x"+$.height+")."),T;return T}function m(T){return T.generateMipmaps}function p(T){i.generateMipmap(T)}function _(T){return T.isWebGLCubeRenderTarget?i.TEXTURE_CUBE_MAP:T.isWebGL3DRenderTarget?i.TEXTURE_3D:T.isWebGLArrayRenderTarget||T.isCompressedArrayTexture?i.TEXTURE_2D_ARRAY:i.TEXTURE_2D}function x(T,y,B,X,$=!1){if(T!==null){if(i[T]!==void 0)return i[T];console.warn("THREE.WebGLRenderer: Attempt to use non-existing WebGL internal format '"+T+"'")}let q=y;if(y===i.RED&&(B===i.FLOAT&&(q=i.R32F),B===i.HALF_FLOAT&&(q=i.R16F),B===i.UNSIGNED_BYTE&&(q=i.R8)),y===i.RED_INTEGER&&(B===i.UNSIGNED_BYTE&&(q=i.R8UI),B===i.UNSIGNED_SHORT&&(q=i.R16UI),B===i.UNSIGNED_INT&&(q=i.R32UI),B===i.BYTE&&(q=i.R8I),B===i.SHORT&&(q=i.R16I),B===i.INT&&(q=i.R32I)),y===i.RG&&(B===i.FLOAT&&(q=i.RG32F),B===i.HALF_FLOAT&&(q=i.RG16F),B===i.UNSIGNED_BYTE&&(q=i.RG8)),y===i.RG_INTEGER&&(B===i.UNSIGNED_BYTE&&(q=i.RG8UI),B===i.UNSIGNED_SHORT&&(q=i.RG16UI),B===i.UNSIGNED_INT&&(q=i.RG32UI),B===i.BYTE&&(q=i.RG8I),B===i.SHORT&&(q=i.RG16I),B===i.INT&&(q=i.RG32I)),y===i.RGB_INTEGER&&(B===i.UNSIGNED_BYTE&&(q=i.RGB8UI),B===i.UNSIGNED_SHORT&&(q=i.RGB16UI),B===i.UNSIGNED_INT&&(q=i.RGB32UI),B===i.BYTE&&(q=i.RGB8I),B===i.SHORT&&(q=i.RGB16I),B===i.INT&&(q=i.RGB32I)),y===i.RGBA_INTEGER&&(B===i.UNSIGNED_BYTE&&(q=i.RGBA8UI),B===i.UNSIGNED_SHORT&&(q=i.RGBA16UI),B===i.UNSIGNED_INT&&(q=i.RGBA32UI),B===i.BYTE&&(q=i.RGBA8I),B===i.SHORT&&(q=i.RGBA16I),B===i.INT&&(q=i.RGBA32I)),y===i.RGB&&(B===i.UNSIGNED_INT_5_9_9_9_REV&&(q=i.RGB9_E5),B===i.UNSIGNED_INT_10F_11F_11F_REV&&(q=i.R11F_G11F_B10F)),y===i.RGBA){let we=$?Ns:Ke.getTransfer(X);B===i.FLOAT&&(q=i.RGBA32F),B===i.HALF_FLOAT&&(q=i.RGBA16F),B===i.UNSIGNED_BYTE&&(q=we===tt?i.SRGB8_ALPHA8:i.RGBA8),B===i.UNSIGNED_SHORT_4_4_4_4&&(q=i.RGBA4),B===i.UNSIGNED_SHORT_5_5_5_1&&(q=i.RGB5_A1)}return(q===i.R16F||q===i.R32F||q===i.RG16F||q===i.RG32F||q===i.RGBA16F||q===i.RGBA32F)&&e.get("EXT_color_buffer_float"),q}function v(T,y){let B;return T?y===null||y===hi||y===fs?B=i.DEPTH24_STENCIL8:y===yn?B=i.DEPTH32F_STENCIL8:y===us&&(B=i.DEPTH24_STENCIL8,console.warn("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):y===null||y===hi||y===fs?B=i.DEPTH_COMPONENT24:y===yn?B=i.DEPTH_COMPONENT32F:y===us&&(B=i.DEPTH_COMPONENT16),B}function S(T,y){return m(T)===!0||T.isFramebufferTexture&&T.minFilter!==Gt&&T.minFilter!==Jt?Math.log2(Math.max(y.width,y.height))+1:T.mipmaps!==void 0&&T.mipmaps.length>0?T.mipmaps.length:T.isCompressedTexture&&Array.isArray(T.image)?y.mipmaps.length:1}function A(T){let y=T.target;y.removeEventListener("dispose",A),P(y),y.isVideoTexture&&u.delete(y)}function R(T){let y=T.target;y.removeEventListener("dispose",R),M(y)}function P(T){let y=n.get(T);if(y.__webglInit===void 0)return;let B=T.source,X=f.get(B);if(X){let $=X[y.__cacheKey];$.usedTimes--,$.usedTimes===0&&w(T),Object.keys(X).length===0&&f.delete(B)}n.remove(T)}function w(T){let y=n.get(T);i.deleteTexture(y.__webglTexture);let B=T.source,X=f.get(B);delete X[y.__cacheKey],a.memory.textures--}function M(T){let y=n.get(T);if(T.depthTexture&&(T.depthTexture.dispose(),n.remove(T.depthTexture)),T.isWebGLCubeRenderTarget)for(let X=0;X<6;X++){if(Array.isArray(y.__webglFramebuffer[X]))for(let $=0;$<y.__webglFramebuffer[X].length;$++)i.deleteFramebuffer(y.__webglFramebuffer[X][$]);else i.deleteFramebuffer(y.__webglFramebuffer[X]);y.__webglDepthbuffer&&i.deleteRenderbuffer(y.__webglDepthbuffer[X])}else{if(Array.isArray(y.__webglFramebuffer))for(let X=0;X<y.__webglFramebuffer.length;X++)i.deleteFramebuffer(y.__webglFramebuffer[X]);else i.deleteFramebuffer(y.__webglFramebuffer);if(y.__webglDepthbuffer&&i.deleteRenderbuffer(y.__webglDepthbuffer),y.__webglMultisampledFramebuffer&&i.deleteFramebuffer(y.__webglMultisampledFramebuffer),y.__webglColorRenderbuffer)for(let X=0;X<y.__webglColorRenderbuffer.length;X++)y.__webglColorRenderbuffer[X]&&i.deleteRenderbuffer(y.__webglColorRenderbuffer[X]);y.__webglDepthRenderbuffer&&i.deleteRenderbuffer(y.__webglDepthRenderbuffer)}let B=T.textures;for(let X=0,$=B.length;X<$;X++){let q=n.get(B[X]);q.__webglTexture&&(i.deleteTexture(q.__webglTexture),a.memory.textures--),n.remove(B[X])}n.remove(T)}let C=0;function U(){C=0}function k(){let T=C;return T>=s.maxTextures&&console.warn("THREE.WebGLTextures: Trying to use "+T+" texture units while this GPU supports only "+s.maxTextures),C+=1,T}function N(T){let y=[];return y.push(T.wrapS),y.push(T.wrapT),y.push(T.wrapR||0),y.push(T.magFilter),y.push(T.minFilter),y.push(T.anisotropy),y.push(T.internalFormat),y.push(T.format),y.push(T.type),y.push(T.generateMipmaps),y.push(T.premultiplyAlpha),y.push(T.flipY),y.push(T.unpackAlignment),y.push(T.colorSpace),y.join()}function W(T,y){let B=n.get(T);if(T.isVideoTexture&&ke(T),T.isRenderTargetTexture===!1&&T.isExternalTexture!==!0&&T.version>0&&B.__version!==T.version){let X=T.image;if(X===null)console.warn("THREE.WebGLRenderer: Texture marked for update but no image data found.");else if(X.complete===!1)console.warn("THREE.WebGLRenderer: Texture marked for update but image is incomplete");else{j(B,T,y);return}}else T.isExternalTexture&&(B.__webglTexture=T.sourceTexture?T.sourceTexture:null);t.bindTexture(i.TEXTURE_2D,B.__webglTexture,i.TEXTURE0+y)}function D(T,y){let B=n.get(T);if(T.isRenderTargetTexture===!1&&T.version>0&&B.__version!==T.version){j(B,T,y);return}t.bindTexture(i.TEXTURE_2D_ARRAY,B.__webglTexture,i.TEXTURE0+y)}function Y(T,y){let B=n.get(T);if(T.isRenderTargetTexture===!1&&T.version>0&&B.__version!==T.version){j(B,T,y);return}t.bindTexture(i.TEXTURE_3D,B.__webglTexture,i.TEXTURE0+y)}function V(T,y){let B=n.get(T);if(T.version>0&&B.__version!==T.version){J(B,T,y);return}t.bindTexture(i.TEXTURE_CUBE_MAP,B.__webglTexture,i.TEXTURE0+y)}let Z={[Bn]:i.REPEAT,[si]:i.CLAMP_TO_EDGE,[Kr]:i.MIRRORED_REPEAT},ie={[Gt]:i.NEAREST,[Th]:i.NEAREST_MIPMAP_NEAREST,[or]:i.NEAREST_MIPMAP_LINEAR,[Jt]:i.LINEAR,[Da]:i.LINEAR_MIPMAP_NEAREST,[ci]:i.LINEAR_MIPMAP_LINEAR},re={[Dh]:i.NEVER,[Oh]:i.ALWAYS,[Lh]:i.LESS,[Il]:i.LEQUAL,[Fh]:i.EQUAL,[zh]:i.GEQUAL,[Uh]:i.GREATER,[Nh]:i.NOTEQUAL};function Re(T,y){if(y.type===yn&&e.has("OES_texture_float_linear")===!1&&(y.magFilter===Jt||y.magFilter===Da||y.magFilter===or||y.magFilter===ci||y.minFilter===Jt||y.minFilter===Da||y.minFilter===or||y.minFilter===ci)&&console.warn("THREE.WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."),i.texParameteri(T,i.TEXTURE_WRAP_S,Z[y.wrapS]),i.texParameteri(T,i.TEXTURE_WRAP_T,Z[y.wrapT]),(T===i.TEXTURE_3D||T===i.TEXTURE_2D_ARRAY)&&i.texParameteri(T,i.TEXTURE_WRAP_R,Z[y.wrapR]),i.texParameteri(T,i.TEXTURE_MAG_FILTER,ie[y.magFilter]),i.texParameteri(T,i.TEXTURE_MIN_FILTER,ie[y.minFilter]),y.compareFunction&&(i.texParameteri(T,i.TEXTURE_COMPARE_MODE,i.COMPARE_REF_TO_TEXTURE),i.texParameteri(T,i.TEXTURE_COMPARE_FUNC,re[y.compareFunction])),e.has("EXT_texture_filter_anisotropic")===!0){if(y.magFilter===Gt||y.minFilter!==or&&y.minFilter!==ci||y.type===yn&&e.has("OES_texture_float_linear")===!1)return;if(y.anisotropy>1||n.get(y).__currentAnisotropy){let B=e.get("EXT_texture_filter_anisotropic");i.texParameterf(T,B.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(y.anisotropy,s.getMaxAnisotropy())),n.get(y).__currentAnisotropy=y.anisotropy}}}function Xe(T,y){let B=!1;T.__webglInit===void 0&&(T.__webglInit=!0,y.addEventListener("dispose",A));let X=y.source,$=f.get(X);$===void 0&&($={},f.set(X,$));let q=N(y);if(q!==T.__cacheKey){$[q]===void 0&&($[q]={texture:i.createTexture(),usedTimes:0},a.memory.textures++,B=!0),$[q].usedTimes++;let we=$[T.__cacheKey];we!==void 0&&($[T.__cacheKey].usedTimes--,we.usedTimes===0&&w(y)),T.__cacheKey=q,T.__webglTexture=$[q].texture}return B}function et(T,y,B){return Math.floor(Math.floor(T/B)/y)}function Ve(T,y,B,X){let q=T.updateRanges;if(q.length===0)t.texSubImage2D(i.TEXTURE_2D,0,0,0,y.width,y.height,B,X,y.data);else{q.sort((te,he)=>te.start-he.start);let we=0;for(let te=1;te<q.length;te++){let he=q[we],Ie=q[te],Me=he.start+he.count,le=et(Ie.start,y.width,4),ze=et(he.start,y.width,4);Ie.start<=Me+1&&le===ze&&et(Ie.start+Ie.count-1,y.width,4)===le?he.count=Math.max(he.count,Ie.start+Ie.count-he.start):(++we,q[we]=Ie)}q.length=we+1;let se=i.getParameter(i.UNPACK_ROW_LENGTH),ve=i.getParameter(i.UNPACK_SKIP_PIXELS),_e=i.getParameter(i.UNPACK_SKIP_ROWS);i.pixelStorei(i.UNPACK_ROW_LENGTH,y.width);for(let te=0,he=q.length;te<he;te++){let Ie=q[te],Me=Math.floor(Ie.start/4),le=Math.ceil(Ie.count/4),ze=Me%y.width,F=Math.floor(Me/y.width),ne=le,ae=1;i.pixelStorei(i.UNPACK_SKIP_PIXELS,ze),i.pixelStorei(i.UNPACK_SKIP_ROWS,F),t.texSubImage2D(i.TEXTURE_2D,0,ze,F,ne,ae,B,X,y.data)}T.clearUpdateRanges(),i.pixelStorei(i.UNPACK_ROW_LENGTH,se),i.pixelStorei(i.UNPACK_SKIP_PIXELS,ve),i.pixelStorei(i.UNPACK_SKIP_ROWS,_e)}}function j(T,y,B){let X=i.TEXTURE_2D;(y.isDataArrayTexture||y.isCompressedArrayTexture)&&(X=i.TEXTURE_2D_ARRAY),y.isData3DTexture&&(X=i.TEXTURE_3D);let $=Xe(T,y),q=y.source;t.bindTexture(X,T.__webglTexture,i.TEXTURE0+B);let we=n.get(q);if(q.version!==we.__version||$===!0){t.activeTexture(i.TEXTURE0+B);let se=Ke.getPrimaries(Ke.workingColorSpace),ve=y.colorSpace===jn?null:Ke.getPrimaries(y.colorSpace),_e=y.colorSpace===jn||se===ve?i.NONE:i.BROWSER_DEFAULT_WEBGL;i.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,y.flipY),i.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,y.premultiplyAlpha),i.pixelStorei(i.UNPACK_ALIGNMENT,y.unpackAlignment),i.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,_e);let te=b(y.image,!1,s.maxTextureSize);te=At(y,te);let he=r.convert(y.format,y.colorSpace),Ie=r.convert(y.type),Me=x(y.internalFormat,he,Ie,y.colorSpace,y.isVideoTexture);Re(X,y);let le,ze=y.mipmaps,F=y.isVideoTexture!==!0,ne=we.__version===void 0||$===!0,ae=q.dataReady,de=S(y,te);if(y.isDepthTexture)Me=v(y.format===ds,y.type),ne&&(F?t.texStorage2D(i.TEXTURE_2D,1,Me,te.width,te.height):t.texImage2D(i.TEXTURE_2D,0,Me,te.width,te.height,0,he,Ie,null));else if(y.isDataTexture)if(ze.length>0){F&&ne&&t.texStorage2D(i.TEXTURE_2D,de,Me,ze[0].width,ze[0].height);for(let Q=0,K=ze.length;Q<K;Q++)le=ze[Q],F?ae&&t.texSubImage2D(i.TEXTURE_2D,Q,0,0,le.width,le.height,he,Ie,le.data):t.texImage2D(i.TEXTURE_2D,Q,Me,le.width,le.height,0,he,Ie,le.data);y.generateMipmaps=!1}else F?(ne&&t.texStorage2D(i.TEXTURE_2D,de,Me,te.width,te.height),ae&&Ve(y,te,he,Ie)):t.texImage2D(i.TEXTURE_2D,0,Me,te.width,te.height,0,he,Ie,te.data);else if(y.isCompressedTexture)if(y.isCompressedArrayTexture){F&&ne&&t.texStorage3D(i.TEXTURE_2D_ARRAY,de,Me,ze[0].width,ze[0].height,te.depth);for(let Q=0,K=ze.length;Q<K;Q++)if(le=ze[Q],y.format!==on)if(he!==null)if(F){if(ae)if(y.layerUpdates.size>0){let me=zl(le.width,le.height,y.format,y.type);for(let Fe of y.layerUpdates){let ot=le.data.subarray(Fe*me/le.data.BYTES_PER_ELEMENT,(Fe+1)*me/le.data.BYTES_PER_ELEMENT);t.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,Q,0,0,Fe,le.width,le.height,1,he,ot)}y.clearLayerUpdates()}else t.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,Q,0,0,0,le.width,le.height,te.depth,he,le.data)}else t.compressedTexImage3D(i.TEXTURE_2D_ARRAY,Q,Me,le.width,le.height,te.depth,0,le.data,0,0);else console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else F?ae&&t.texSubImage3D(i.TEXTURE_2D_ARRAY,Q,0,0,0,le.width,le.height,te.depth,he,Ie,le.data):t.texImage3D(i.TEXTURE_2D_ARRAY,Q,Me,le.width,le.height,te.depth,0,he,Ie,le.data)}else{F&&ne&&t.texStorage2D(i.TEXTURE_2D,de,Me,ze[0].width,ze[0].height);for(let Q=0,K=ze.length;Q<K;Q++)le=ze[Q],y.format!==on?he!==null?F?ae&&t.compressedTexSubImage2D(i.TEXTURE_2D,Q,0,0,le.width,le.height,he,le.data):t.compressedTexImage2D(i.TEXTURE_2D,Q,Me,le.width,le.height,0,le.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):F?ae&&t.texSubImage2D(i.TEXTURE_2D,Q,0,0,le.width,le.height,he,Ie,le.data):t.texImage2D(i.TEXTURE_2D,Q,Me,le.width,le.height,0,he,Ie,le.data)}else if(y.isDataArrayTexture)if(F){if(ne&&t.texStorage3D(i.TEXTURE_2D_ARRAY,de,Me,te.width,te.height,te.depth),ae)if(y.layerUpdates.size>0){let Q=zl(te.width,te.height,y.format,y.type);for(let K of y.layerUpdates){let me=te.data.subarray(K*Q/te.data.BYTES_PER_ELEMENT,(K+1)*Q/te.data.BYTES_PER_ELEMENT);t.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,K,te.width,te.height,1,he,Ie,me)}y.clearLayerUpdates()}else t.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,0,te.width,te.height,te.depth,he,Ie,te.data)}else t.texImage3D(i.TEXTURE_2D_ARRAY,0,Me,te.width,te.height,te.depth,0,he,Ie,te.data);else if(y.isData3DTexture)F?(ne&&t.texStorage3D(i.TEXTURE_3D,de,Me,te.width,te.height,te.depth),ae&&t.texSubImage3D(i.TEXTURE_3D,0,0,0,0,te.width,te.height,te.depth,he,Ie,te.data)):t.texImage3D(i.TEXTURE_3D,0,Me,te.width,te.height,te.depth,0,he,Ie,te.data);else if(y.isFramebufferTexture){if(ne)if(F)t.texStorage2D(i.TEXTURE_2D,de,Me,te.width,te.height);else{let Q=te.width,K=te.height;for(let me=0;me<de;me++)t.texImage2D(i.TEXTURE_2D,me,Me,Q,K,0,he,Ie,null),Q>>=1,K>>=1}}else if(ze.length>0){if(F&&ne){let Q=xt(ze[0]);t.texStorage2D(i.TEXTURE_2D,de,Me,Q.width,Q.height)}for(let Q=0,K=ze.length;Q<K;Q++)le=ze[Q],F?ae&&t.texSubImage2D(i.TEXTURE_2D,Q,0,0,he,Ie,le):t.texImage2D(i.TEXTURE_2D,Q,Me,he,Ie,le);y.generateMipmaps=!1}else if(F){if(ne){let Q=xt(te);t.texStorage2D(i.TEXTURE_2D,de,Me,Q.width,Q.height)}ae&&t.texSubImage2D(i.TEXTURE_2D,0,0,0,he,Ie,te)}else t.texImage2D(i.TEXTURE_2D,0,Me,he,Ie,te);m(y)&&p(X),we.__version=q.version,y.onUpdate&&y.onUpdate(y)}T.__version=y.version}function J(T,y,B){if(y.image.length!==6)return;let X=Xe(T,y),$=y.source;t.bindTexture(i.TEXTURE_CUBE_MAP,T.__webglTexture,i.TEXTURE0+B);let q=n.get($);if($.version!==q.__version||X===!0){t.activeTexture(i.TEXTURE0+B);let we=Ke.getPrimaries(Ke.workingColorSpace),se=y.colorSpace===jn?null:Ke.getPrimaries(y.colorSpace),ve=y.colorSpace===jn||we===se?i.NONE:i.BROWSER_DEFAULT_WEBGL;i.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,y.flipY),i.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,y.premultiplyAlpha),i.pixelStorei(i.UNPACK_ALIGNMENT,y.unpackAlignment),i.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,ve);let _e=y.isCompressedTexture||y.image[0].isCompressedTexture,te=y.image[0]&&y.image[0].isDataTexture,he=[];for(let K=0;K<6;K++)!_e&&!te?he[K]=b(y.image[K],!0,s.maxCubemapSize):he[K]=te?y.image[K].image:y.image[K],he[K]=At(y,he[K]);let Ie=he[0],Me=r.convert(y.format,y.colorSpace),le=r.convert(y.type),ze=x(y.internalFormat,Me,le,y.colorSpace),F=y.isVideoTexture!==!0,ne=q.__version===void 0||X===!0,ae=$.dataReady,de=S(y,Ie);Re(i.TEXTURE_CUBE_MAP,y);let Q;if(_e){F&&ne&&t.texStorage2D(i.TEXTURE_CUBE_MAP,de,ze,Ie.width,Ie.height);for(let K=0;K<6;K++){Q=he[K].mipmaps;for(let me=0;me<Q.length;me++){let Fe=Q[me];y.format!==on?Me!==null?F?ae&&t.compressedTexSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me,0,0,Fe.width,Fe.height,Me,Fe.data):t.compressedTexImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me,ze,Fe.width,Fe.height,0,Fe.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):F?ae&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me,0,0,Fe.width,Fe.height,Me,le,Fe.data):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me,ze,Fe.width,Fe.height,0,Me,le,Fe.data)}}}else{if(Q=y.mipmaps,F&&ne){Q.length>0&&de++;let K=xt(he[0]);t.texStorage2D(i.TEXTURE_CUBE_MAP,de,ze,K.width,K.height)}for(let K=0;K<6;K++)if(te){F?ae&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,0,0,0,he[K].width,he[K].height,Me,le,he[K].data):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,0,ze,he[K].width,he[K].height,0,Me,le,he[K].data);for(let me=0;me<Q.length;me++){let ot=Q[me].image[K].image;F?ae&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me+1,0,0,ot.width,ot.height,Me,le,ot.data):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me+1,ze,ot.width,ot.height,0,Me,le,ot.data)}}else{F?ae&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,0,0,0,Me,le,he[K]):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,0,ze,Me,le,he[K]);for(let me=0;me<Q.length;me++){let Fe=Q[me];F?ae&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me+1,0,0,Me,le,Fe.image[K]):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+K,me+1,ze,Me,le,Fe.image[K])}}}m(y)&&p(i.TEXTURE_CUBE_MAP),q.__version=$.version,y.onUpdate&&y.onUpdate(y)}T.__version=y.version}function fe(T,y,B,X,$,q){let we=r.convert(B.format,B.colorSpace),se=r.convert(B.type),ve=x(B.internalFormat,we,se,B.colorSpace),_e=n.get(y),te=n.get(B);if(te.__renderTarget=y,!_e.__hasExternalTextures){let he=Math.max(1,y.width>>q),Ie=Math.max(1,y.height>>q);$===i.TEXTURE_3D||$===i.TEXTURE_2D_ARRAY?t.texImage3D($,q,ve,he,Ie,y.depth,0,we,se,null):t.texImage2D($,q,ve,he,Ie,0,we,se,null)}t.bindFramebuffer(i.FRAMEBUFFER,T),be(y)?o.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,X,$,te.__webglTexture,0,pt(y)):($===i.TEXTURE_2D||$>=i.TEXTURE_CUBE_MAP_POSITIVE_X&&$<=i.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&i.framebufferTexture2D(i.FRAMEBUFFER,X,$,te.__webglTexture,q),t.bindFramebuffer(i.FRAMEBUFFER,null)}function Pe(T,y,B){if(i.bindRenderbuffer(i.RENDERBUFFER,T),y.depthBuffer){let X=y.depthTexture,$=X&&X.isDepthTexture?X.type:null,q=v(y.stencilBuffer,$),we=y.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,se=pt(y);be(y)?o.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,se,q,y.width,y.height):B?i.renderbufferStorageMultisample(i.RENDERBUFFER,se,q,y.width,y.height):i.renderbufferStorage(i.RENDERBUFFER,q,y.width,y.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,we,i.RENDERBUFFER,T)}else{let X=y.textures;for(let $=0;$<X.length;$++){let q=X[$],we=r.convert(q.format,q.colorSpace),se=r.convert(q.type),ve=x(q.internalFormat,we,se,q.colorSpace),_e=pt(y);B&&be(y)===!1?i.renderbufferStorageMultisample(i.RENDERBUFFER,_e,ve,y.width,y.height):be(y)?o.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,_e,ve,y.width,y.height):i.renderbufferStorage(i.RENDERBUFFER,ve,y.width,y.height)}}i.bindRenderbuffer(i.RENDERBUFFER,null)}function ye(T,y){if(y&&y.isWebGLCubeRenderTarget)throw new Error("Depth Texture with cube render targets is not supported");if(t.bindFramebuffer(i.FRAMEBUFFER,T),!(y.depthTexture&&y.depthTexture.isDepthTexture))throw new Error("renderTarget.depthTexture must be an instance of THREE.DepthTexture");let X=n.get(y.depthTexture);X.__renderTarget=y,(!X.__webglTexture||y.depthTexture.image.width!==y.width||y.depthTexture.image.height!==y.height)&&(y.depthTexture.image.width=y.width,y.depthTexture.image.height=y.height,y.depthTexture.needsUpdate=!0),W(y.depthTexture,0);let $=X.__webglTexture,q=pt(y);if(y.depthTexture.format===Qi)be(y)?o.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,i.DEPTH_ATTACHMENT,i.TEXTURE_2D,$,0,q):i.framebufferTexture2D(i.FRAMEBUFFER,i.DEPTH_ATTACHMENT,i.TEXTURE_2D,$,0);else if(y.depthTexture.format===ds)be(y)?o.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,i.DEPTH_STENCIL_ATTACHMENT,i.TEXTURE_2D,$,0,q):i.framebufferTexture2D(i.FRAMEBUFFER,i.DEPTH_STENCIL_ATTACHMENT,i.TEXTURE_2D,$,0);else throw new Error("Unknown depthTexture format")}function He(T){let y=n.get(T),B=T.isWebGLCubeRenderTarget===!0;if(y.__boundDepthTexture!==T.depthTexture){let X=T.depthTexture;if(y.__depthDisposeCallback&&y.__depthDisposeCallback(),X){let $=()=>{delete y.__boundDepthTexture,delete y.__depthDisposeCallback,X.removeEventListener("dispose",$)};X.addEventListener("dispose",$),y.__depthDisposeCallback=$}y.__boundDepthTexture=X}if(T.depthTexture&&!y.__autoAllocateDepthBuffer){if(B)throw new Error("target.depthTexture not supported in Cube render targets");let X=T.texture.mipmaps;X&&X.length>0?ye(y.__webglFramebuffer[0],T):ye(y.__webglFramebuffer,T)}else if(B){y.__webglDepthbuffer=[];for(let X=0;X<6;X++)if(t.bindFramebuffer(i.FRAMEBUFFER,y.__webglFramebuffer[X]),y.__webglDepthbuffer[X]===void 0)y.__webglDepthbuffer[X]=i.createRenderbuffer(),Pe(y.__webglDepthbuffer[X],T,!1);else{let $=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,q=y.__webglDepthbuffer[X];i.bindRenderbuffer(i.RENDERBUFFER,q),i.framebufferRenderbuffer(i.FRAMEBUFFER,$,i.RENDERBUFFER,q)}}else{let X=T.texture.mipmaps;if(X&&X.length>0?t.bindFramebuffer(i.FRAMEBUFFER,y.__webglFramebuffer[0]):t.bindFramebuffer(i.FRAMEBUFFER,y.__webglFramebuffer),y.__webglDepthbuffer===void 0)y.__webglDepthbuffer=i.createRenderbuffer(),Pe(y.__webglDepthbuffer,T,!1);else{let $=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,q=y.__webglDepthbuffer;i.bindRenderbuffer(i.RENDERBUFFER,q),i.framebufferRenderbuffer(i.FRAMEBUFFER,$,i.RENDERBUFFER,q)}}t.bindFramebuffer(i.FRAMEBUFFER,null)}function Mt(T,y,B){let X=n.get(T);y!==void 0&&fe(X.__webglFramebuffer,T,T.texture,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,0),B!==void 0&&He(T)}function I(T){let y=T.texture,B=n.get(T),X=n.get(y);T.addEventListener("dispose",R);let $=T.textures,q=T.isWebGLCubeRenderTarget===!0,we=$.length>1;if(we||(X.__webglTexture===void 0&&(X.__webglTexture=i.createTexture()),X.__version=y.version,a.memory.textures++),q){B.__webglFramebuffer=[];for(let se=0;se<6;se++)if(y.mipmaps&&y.mipmaps.length>0){B.__webglFramebuffer[se]=[];for(let ve=0;ve<y.mipmaps.length;ve++)B.__webglFramebuffer[se][ve]=i.createFramebuffer()}else B.__webglFramebuffer[se]=i.createFramebuffer()}else{if(y.mipmaps&&y.mipmaps.length>0){B.__webglFramebuffer=[];for(let se=0;se<y.mipmaps.length;se++)B.__webglFramebuffer[se]=i.createFramebuffer()}else B.__webglFramebuffer=i.createFramebuffer();if(we)for(let se=0,ve=$.length;se<ve;se++){let _e=n.get($[se]);_e.__webglTexture===void 0&&(_e.__webglTexture=i.createTexture(),a.memory.textures++)}if(T.samples>0&&be(T)===!1){B.__webglMultisampledFramebuffer=i.createFramebuffer(),B.__webglColorRenderbuffer=[],t.bindFramebuffer(i.FRAMEBUFFER,B.__webglMultisampledFramebuffer);for(let se=0;se<$.length;se++){let ve=$[se];B.__webglColorRenderbuffer[se]=i.createRenderbuffer(),i.bindRenderbuffer(i.RENDERBUFFER,B.__webglColorRenderbuffer[se]);let _e=r.convert(ve.format,ve.colorSpace),te=r.convert(ve.type),he=x(ve.internalFormat,_e,te,ve.colorSpace,T.isXRRenderTarget===!0),Ie=pt(T);i.renderbufferStorageMultisample(i.RENDERBUFFER,Ie,he,T.width,T.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+se,i.RENDERBUFFER,B.__webglColorRenderbuffer[se])}i.bindRenderbuffer(i.RENDERBUFFER,null),T.depthBuffer&&(B.__webglDepthRenderbuffer=i.createRenderbuffer(),Pe(B.__webglDepthRenderbuffer,T,!0)),t.bindFramebuffer(i.FRAMEBUFFER,null)}}if(q){t.bindTexture(i.TEXTURE_CUBE_MAP,X.__webglTexture),Re(i.TEXTURE_CUBE_MAP,y);for(let se=0;se<6;se++)if(y.mipmaps&&y.mipmaps.length>0)for(let ve=0;ve<y.mipmaps.length;ve++)fe(B.__webglFramebuffer[se][ve],T,y,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+se,ve);else fe(B.__webglFramebuffer[se],T,y,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+se,0);m(y)&&p(i.TEXTURE_CUBE_MAP),t.unbindTexture()}else if(we){for(let se=0,ve=$.length;se<ve;se++){let _e=$[se],te=n.get(_e),he=i.TEXTURE_2D;(T.isWebGL3DRenderTarget||T.isWebGLArrayRenderTarget)&&(he=T.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),t.bindTexture(he,te.__webglTexture),Re(he,_e),fe(B.__webglFramebuffer,T,_e,i.COLOR_ATTACHMENT0+se,he,0),m(_e)&&p(he)}t.unbindTexture()}else{let se=i.TEXTURE_2D;if((T.isWebGL3DRenderTarget||T.isWebGLArrayRenderTarget)&&(se=T.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),t.bindTexture(se,X.__webglTexture),Re(se,y),y.mipmaps&&y.mipmaps.length>0)for(let ve=0;ve<y.mipmaps.length;ve++)fe(B.__webglFramebuffer[ve],T,y,i.COLOR_ATTACHMENT0,se,ve);else fe(B.__webglFramebuffer,T,y,i.COLOR_ATTACHMENT0,se,0);m(y)&&p(se),t.unbindTexture()}T.depthBuffer&&He(T)}function dt(T){let y=T.textures;for(let B=0,X=y.length;B<X;B++){let $=y[B];if(m($)){let q=_(T),we=n.get($).__webglTexture;t.bindTexture(q,we),p(q),t.unbindTexture()}}}let Ue=[],De=[];function ge(T){if(T.samples>0){if(be(T)===!1){let y=T.textures,B=T.width,X=T.height,$=i.COLOR_BUFFER_BIT,q=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,we=n.get(T),se=y.length>1;if(se)for(let _e=0;_e<y.length;_e++)t.bindFramebuffer(i.FRAMEBUFFER,we.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+_e,i.RENDERBUFFER,null),t.bindFramebuffer(i.FRAMEBUFFER,we.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+_e,i.TEXTURE_2D,null,0);t.bindFramebuffer(i.READ_FRAMEBUFFER,we.__webglMultisampledFramebuffer);let ve=T.texture.mipmaps;ve&&ve.length>0?t.bindFramebuffer(i.DRAW_FRAMEBUFFER,we.__webglFramebuffer[0]):t.bindFramebuffer(i.DRAW_FRAMEBUFFER,we.__webglFramebuffer);for(let _e=0;_e<y.length;_e++){if(T.resolveDepthBuffer&&(T.depthBuffer&&($|=i.DEPTH_BUFFER_BIT),T.stencilBuffer&&T.resolveStencilBuffer&&($|=i.STENCIL_BUFFER_BIT)),se){i.framebufferRenderbuffer(i.READ_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.RENDERBUFFER,we.__webglColorRenderbuffer[_e]);let te=n.get(y[_e]).__webglTexture;i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,te,0)}i.blitFramebuffer(0,0,B,X,0,0,B,X,$,i.NEAREST),l===!0&&(Ue.length=0,De.length=0,Ue.push(i.COLOR_ATTACHMENT0+_e),T.depthBuffer&&T.resolveDepthBuffer===!1&&(Ue.push(q),De.push(q),i.invalidateFramebuffer(i.DRAW_FRAMEBUFFER,De)),i.invalidateFramebuffer(i.READ_FRAMEBUFFER,Ue))}if(t.bindFramebuffer(i.READ_FRAMEBUFFER,null),t.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),se)for(let _e=0;_e<y.length;_e++){t.bindFramebuffer(i.FRAMEBUFFER,we.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+_e,i.RENDERBUFFER,we.__webglColorRenderbuffer[_e]);let te=n.get(y[_e]).__webglTexture;t.bindFramebuffer(i.FRAMEBUFFER,we.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+_e,i.TEXTURE_2D,te,0)}t.bindFramebuffer(i.DRAW_FRAMEBUFFER,we.__webglMultisampledFramebuffer)}else if(T.depthBuffer&&T.resolveDepthBuffer===!1&&l){let y=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;i.invalidateFramebuffer(i.DRAW_FRAMEBUFFER,[y])}}}function pt(T){return Math.min(s.maxSamples,T.samples)}function be(T){let y=n.get(T);return T.samples>0&&e.has("WEBGL_multisampled_render_to_texture")===!0&&y.__useRenderToTexture!==!1}function ke(T){let y=a.render.frame;u.get(T)!==y&&(u.set(T,y),T.update())}function At(T,y){let B=T.colorSpace,X=T.format,$=T.type;return T.isCompressedTexture===!0||T.isVideoTexture===!0||B!==mn&&B!==jn&&(Ke.getTransfer(B)===tt?(X!==on||$!==an)&&console.warn("THREE.WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):console.error("THREE.WebGLTextures: Unsupported texture color space:",B)),y}function xt(T){return typeof HTMLImageElement<"u"&&T instanceof HTMLImageElement?(c.width=T.naturalWidth||T.width,c.height=T.naturalHeight||T.height):typeof VideoFrame<"u"&&T instanceof VideoFrame?(c.width=T.displayWidth,c.height=T.displayHeight):(c.width=T.width,c.height=T.height),c}this.allocateTextureUnit=k,this.resetTextureUnits=U,this.setTexture2D=W,this.setTexture2DArray=D,this.setTexture3D=Y,this.setTextureCube=V,this.rebindTextures=Mt,this.setupRenderTarget=I,this.updateRenderTargetMipmap=dt,this.updateMultisampleRenderTarget=ge,this.setupDepthRenderbuffer=He,this.setupFrameBufferTexture=fe,this.useMultisampledRTT=be}function eb(i,e){function t(n,s=jn){let r,a=Ke.getTransfer(s);if(n===an)return i.UNSIGNED_BYTE;if(n===Ua)return i.UNSIGNED_SHORT_4_4_4_4;if(n===Na)return i.UNSIGNED_SHORT_5_5_5_1;if(n===Al)return i.UNSIGNED_INT_5_9_9_9_REV;if(n===Tl)return i.UNSIGNED_INT_10F_11F_11F_REV;if(n===Sl)return i.BYTE;if(n===El)return i.SHORT;if(n===us)return i.UNSIGNED_SHORT;if(n===Fa)return i.INT;if(n===hi)return i.UNSIGNED_INT;if(n===yn)return i.FLOAT;if(n===ui)return i.HALF_FLOAT;if(n===Rl)return i.ALPHA;if(n===Cl)return i.RGB;if(n===on)return i.RGBA;if(n===Qi)return i.DEPTH_COMPONENT;if(n===ds)return i.DEPTH_STENCIL;if(n===ps)return i.RED;if(n===za)return i.RED_INTEGER;if(n===Pl)return i.RG;if(n===Oa)return i.RG_INTEGER;if(n===ka)return i.RGBA_INTEGER;if(n===lr||n===cr||n===hr||n===ur)if(a===tt)if(r=e.get("WEBGL_compressed_texture_s3tc_srgb"),r!==null){if(n===lr)return r.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(n===cr)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(n===hr)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(n===ur)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(r=e.get("WEBGL_compressed_texture_s3tc"),r!==null){if(n===lr)return r.COMPRESSED_RGB_S3TC_DXT1_EXT;if(n===cr)return r.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(n===hr)return r.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(n===ur)return r.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(n===Ba||n===Va||n===Ga||n===Ha)if(r=e.get("WEBGL_compressed_texture_pvrtc"),r!==null){if(n===Ba)return r.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(n===Va)return r.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(n===Ga)return r.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(n===Ha)return r.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(n===Wa||n===qa||n===Xa)if(r=e.get("WEBGL_compressed_texture_etc"),r!==null){if(n===Wa||n===qa)return a===tt?r.COMPRESSED_SRGB8_ETC2:r.COMPRESSED_RGB8_ETC2;if(n===Xa)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:r.COMPRESSED_RGBA8_ETC2_EAC}else return null;if(n===ja||n===Ya||n===Ka||n===Ja||n===Za||n===$a||n===Qa||n===eo||n===to||n===no||n===io||n===so||n===ro||n===ao)if(r=e.get("WEBGL_compressed_texture_astc"),r!==null){if(n===ja)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:r.COMPRESSED_RGBA_ASTC_4x4_KHR;if(n===Ya)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:r.COMPRESSED_RGBA_ASTC_5x4_KHR;if(n===Ka)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:r.COMPRESSED_RGBA_ASTC_5x5_KHR;if(n===Ja)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:r.COMPRESSED_RGBA_ASTC_6x5_KHR;if(n===Za)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:r.COMPRESSED_RGBA_ASTC_6x6_KHR;if(n===$a)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:r.COMPRESSED_RGBA_ASTC_8x5_KHR;if(n===Qa)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:r.COMPRESSED_RGBA_ASTC_8x6_KHR;if(n===eo)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:r.COMPRESSED_RGBA_ASTC_8x8_KHR;if(n===to)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:r.COMPRESSED_RGBA_ASTC_10x5_KHR;if(n===no)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:r.COMPRESSED_RGBA_ASTC_10x6_KHR;if(n===io)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:r.COMPRESSED_RGBA_ASTC_10x8_KHR;if(n===so)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:r.COMPRESSED_RGBA_ASTC_10x10_KHR;if(n===ro)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:r.COMPRESSED_RGBA_ASTC_12x10_KHR;if(n===ao)return a===tt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:r.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(n===oo||n===lo||n===co)if(r=e.get("EXT_texture_compression_bptc"),r!==null){if(n===oo)return a===tt?r.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:r.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(n===lo)return r.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(n===co)return r.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(n===ho||n===uo||n===fo||n===po)if(r=e.get("EXT_texture_compression_rgtc"),r!==null){if(n===ho)return r.COMPRESSED_RED_RGTC1_EXT;if(n===uo)return r.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(n===fo)return r.COMPRESSED_RED_GREEN_RGTC2_EXT;if(n===po)return r.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return n===fs?i.UNSIGNED_INT_24_8:i[n]!==void 0?i[n]:null}return{convert:t}}var tb=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,nb=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`,Jl=class{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(e,t){if(this.texture===null){let n=new Xs(e.texture);(e.depthNear!==t.depthNear||e.depthFar!==t.depthFar)&&(this.depthNear=e.depthNear,this.depthFar=e.depthFar),this.texture=n}}getMesh(e){if(this.texture!==null&&this.mesh===null){let t=e.cameras[0].viewport,n=new at({vertexShader:tb,fragmentShader:nb,uniforms:{depthColor:{value:this.texture},depthWidth:{value:t.z},depthHeight:{value:t.w}}});this.mesh=new Ye(new vn(20,20),n)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}},Zl=class extends Vn{constructor(e,t){super();let n=this,s=null,r=1,a=null,o="local-floor",l=1,c=null,u=null,h=null,f=null,d=null,g=null,b=typeof XRWebGLBinding<"u",m=new Jl,p={},_=t.getContextAttributes(),x=null,v=null,S=[],A=[],R=new xe,P=null,w=new _t;w.viewport=new rt;let M=new _t;M.viewport=new rt;let C=[w,M],U=new Ma,k=null,N=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(j){let J=S[j];return J===void 0&&(J=new rs,S[j]=J),J.getTargetRaySpace()},this.getControllerGrip=function(j){let J=S[j];return J===void 0&&(J=new rs,S[j]=J),J.getGripSpace()},this.getHand=function(j){let J=S[j];return J===void 0&&(J=new rs,S[j]=J),J.getHandSpace()};function W(j){let J=A.indexOf(j.inputSource);if(J===-1)return;let fe=S[J];fe!==void 0&&(fe.update(j.inputSource,j.frame,c||a),fe.dispatchEvent({type:j.type,data:j.inputSource}))}function D(){s.removeEventListener("select",W),s.removeEventListener("selectstart",W),s.removeEventListener("selectend",W),s.removeEventListener("squeeze",W),s.removeEventListener("squeezestart",W),s.removeEventListener("squeezeend",W),s.removeEventListener("end",D),s.removeEventListener("inputsourceschange",Y);for(let j=0;j<S.length;j++){let J=A[j];J!==null&&(A[j]=null,S[j].disconnect(J))}k=null,N=null,m.reset();for(let j in p)delete p[j];e.setRenderTarget(x),d=null,f=null,h=null,s=null,v=null,Ve.stop(),n.isPresenting=!1,e.setPixelRatio(P),e.setSize(R.width,R.height,!1),n.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(j){r=j,n.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(j){o=j,n.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return c||a},this.setReferenceSpace=function(j){c=j},this.getBaseLayer=function(){return f!==null?f:d},this.getBinding=function(){return h===null&&b&&(h=new XRWebGLBinding(s,t)),h},this.getFrame=function(){return g},this.getSession=function(){return s},this.setSession=async function(j){if(s=j,s!==null){if(x=e.getRenderTarget(),s.addEventListener("select",W),s.addEventListener("selectstart",W),s.addEventListener("selectend",W),s.addEventListener("squeeze",W),s.addEventListener("squeezestart",W),s.addEventListener("squeezeend",W),s.addEventListener("end",D),s.addEventListener("inputsourceschange",Y),_.xrCompatible!==!0&&await t.makeXRCompatible(),P=e.getPixelRatio(),e.getSize(R),b&&"createProjectionLayer"in XRWebGLBinding.prototype){let fe=null,Pe=null,ye=null;_.depth&&(ye=_.stencil?t.DEPTH24_STENCIL8:t.DEPTH_COMPONENT24,fe=_.stencil?ds:Qi,Pe=_.stencil?fs:hi);let He={colorFormat:t.RGBA8,depthFormat:ye,scaleFactor:r};h=this.getBinding(),f=h.createProjectionLayer(He),s.updateRenderState({layers:[f]}),e.setPixelRatio(1),e.setSize(f.textureWidth,f.textureHeight,!1),v=new rn(f.textureWidth,f.textureHeight,{format:on,type:an,depthTexture:new qs(f.textureWidth,f.textureHeight,Pe,void 0,void 0,void 0,void 0,void 0,void 0,fe),stencilBuffer:_.stencil,colorSpace:e.outputColorSpace,samples:_.antialias?4:0,resolveDepthBuffer:f.ignoreDepthValues===!1,resolveStencilBuffer:f.ignoreDepthValues===!1})}else{let fe={antialias:_.antialias,alpha:!0,depth:_.depth,stencil:_.stencil,framebufferScaleFactor:r};d=new XRWebGLLayer(s,t,fe),s.updateRenderState({baseLayer:d}),e.setPixelRatio(1),e.setSize(d.framebufferWidth,d.framebufferHeight,!1),v=new rn(d.framebufferWidth,d.framebufferHeight,{format:on,type:an,colorSpace:e.outputColorSpace,stencilBuffer:_.stencil,resolveDepthBuffer:d.ignoreDepthValues===!1,resolveStencilBuffer:d.ignoreDepthValues===!1})}v.isXRRenderTarget=!0,this.setFoveation(l),c=null,a=await s.requestReferenceSpace(o),Ve.setContext(s),Ve.start(),n.isPresenting=!0,n.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(s!==null)return s.environmentBlendMode},this.getDepthTexture=function(){return m.getDepthTexture()};function Y(j){for(let J=0;J<j.removed.length;J++){let fe=j.removed[J],Pe=A.indexOf(fe);Pe>=0&&(A[Pe]=null,S[Pe].disconnect(fe))}for(let J=0;J<j.added.length;J++){let fe=j.added[J],Pe=A.indexOf(fe);if(Pe===-1){for(let He=0;He<S.length;He++)if(He>=A.length){A.push(fe),Pe=He;break}else if(A[He]===null){A[He]=fe,Pe=He;break}if(Pe===-1)break}let ye=S[Pe];ye&&ye.connect(fe)}}let V=new L,Z=new L;function ie(j,J,fe){V.setFromMatrixPosition(J.matrixWorld),Z.setFromMatrixPosition(fe.matrixWorld);let Pe=V.distanceTo(Z),ye=J.projectionMatrix.elements,He=fe.projectionMatrix.elements,Mt=ye[14]/(ye[10]-1),I=ye[14]/(ye[10]+1),dt=(ye[9]+1)/ye[5],Ue=(ye[9]-1)/ye[5],De=(ye[8]-1)/ye[0],ge=(He[8]+1)/He[0],pt=Mt*De,be=Mt*ge,ke=Pe/(-De+ge),At=ke*-De;if(J.matrixWorld.decompose(j.position,j.quaternion,j.scale),j.translateX(At),j.translateZ(ke),j.matrixWorld.compose(j.position,j.quaternion,j.scale),j.matrixWorldInverse.copy(j.matrixWorld).invert(),ye[10]===-1)j.projectionMatrix.copy(J.projectionMatrix),j.projectionMatrixInverse.copy(J.projectionMatrixInverse);else{let xt=Mt+ke,T=I+ke,y=pt-At,B=be+(Pe-At),X=dt*I/T*xt,$=Ue*I/T*xt;j.projectionMatrix.makePerspective(y,B,X,$,xt,T),j.projectionMatrixInverse.copy(j.projectionMatrix).invert()}}function re(j,J){J===null?j.matrixWorld.copy(j.matrix):j.matrixWorld.multiplyMatrices(J.matrixWorld,j.matrix),j.matrixWorldInverse.copy(j.matrixWorld).invert()}this.updateCamera=function(j){if(s===null)return;let J=j.near,fe=j.far;m.texture!==null&&(m.depthNear>0&&(J=m.depthNear),m.depthFar>0&&(fe=m.depthFar)),U.near=M.near=w.near=J,U.far=M.far=w.far=fe,(k!==U.near||N!==U.far)&&(s.updateRenderState({depthNear:U.near,depthFar:U.far}),k=U.near,N=U.far),U.layers.mask=j.layers.mask|6,w.layers.mask=U.layers.mask&3,M.layers.mask=U.layers.mask&5;let Pe=j.parent,ye=U.cameras;re(U,Pe);for(let He=0;He<ye.length;He++)re(ye[He],Pe);ye.length===2?ie(U,w,M):U.projectionMatrix.copy(w.projectionMatrix),Re(j,U,Pe)};function Re(j,J,fe){fe===null?j.matrix.copy(J.matrixWorld):(j.matrix.copy(fe.matrixWorld),j.matrix.invert(),j.matrix.multiply(J.matrixWorld)),j.matrix.decompose(j.position,j.quaternion,j.scale),j.updateMatrixWorld(!0),j.projectionMatrix.copy(J.projectionMatrix),j.projectionMatrixInverse.copy(J.projectionMatrixInverse),j.isPerspectiveCamera&&(j.fov=$r*2*Math.atan(1/j.projectionMatrix.elements[5]),j.zoom=1)}this.getCamera=function(){return U},this.getFoveation=function(){if(!(f===null&&d===null))return l},this.setFoveation=function(j){l=j,f!==null&&(f.fixedFoveation=j),d!==null&&d.fixedFoveation!==void 0&&(d.fixedFoveation=j)},this.hasDepthSensing=function(){return m.texture!==null},this.getDepthSensingMesh=function(){return m.getMesh(U)},this.getCameraTexture=function(j){return p[j]};let Xe=null;function et(j,J){if(u=J.getViewerPose(c||a),g=J,u!==null){let fe=u.views;d!==null&&(e.setRenderTargetFramebuffer(v,d.framebuffer),e.setRenderTarget(v));let Pe=!1;fe.length!==U.cameras.length&&(U.cameras.length=0,Pe=!0);for(let I=0;I<fe.length;I++){let dt=fe[I],Ue=null;if(d!==null)Ue=d.getViewport(dt);else{let ge=h.getViewSubImage(f,dt);Ue=ge.viewport,I===0&&(e.setRenderTargetTextures(v,ge.colorTexture,ge.depthStencilTexture),e.setRenderTarget(v))}let De=C[I];De===void 0&&(De=new _t,De.layers.enable(I),De.viewport=new rt,C[I]=De),De.matrix.fromArray(dt.transform.matrix),De.matrix.decompose(De.position,De.quaternion,De.scale),De.projectionMatrix.fromArray(dt.projectionMatrix),De.projectionMatrixInverse.copy(De.projectionMatrix).invert(),De.viewport.set(Ue.x,Ue.y,Ue.width,Ue.height),I===0&&(U.matrix.copy(De.matrix),U.matrix.decompose(U.position,U.quaternion,U.scale)),Pe===!0&&U.cameras.push(De)}let ye=s.enabledFeatures;if(ye&&ye.includes("depth-sensing")&&s.depthUsage=="gpu-optimized"&&b){h=n.getBinding();let I=h.getDepthInformation(fe[0]);I&&I.isValid&&I.texture&&m.init(I,s.renderState)}if(ye&&ye.includes("camera-access")&&b){e.state.unbindTexture(),h=n.getBinding();for(let I=0;I<fe.length;I++){let dt=fe[I].camera;if(dt){let Ue=p[dt];Ue||(Ue=new Xs,p[dt]=Ue);let De=h.getCameraImage(dt);Ue.sourceTexture=De}}}}for(let fe=0;fe<S.length;fe++){let Pe=A[fe],ye=S[fe];Pe!==null&&ye!==void 0&&ye.update(Pe,J,c||a)}Xe&&Xe(j,J),J.detectedPlanes&&n.dispatchEvent({type:"planesdetected",data:J}),g=null}let Ve=new gu;Ve.setAnimationLoop(et),this.setAnimationLoop=function(j){Xe=j},this.dispose=function(){}}},Ii=new Tn,ib=new Oe;function sb(i,e){function t(m,p){m.matrixAutoUpdate===!0&&m.updateMatrix(),p.value.copy(m.matrix)}function n(m,p){p.color.getRGB(m.fogColor.value,Ll(i)),p.isFog?(m.fogNear.value=p.near,m.fogFar.value=p.far):p.isFogExp2&&(m.fogDensity.value=p.density)}function s(m,p,_,x,v){p.isMeshBasicMaterial||p.isMeshLambertMaterial?r(m,p):p.isMeshToonMaterial?(r(m,p),h(m,p)):p.isMeshPhongMaterial?(r(m,p),u(m,p)):p.isMeshStandardMaterial?(r(m,p),f(m,p),p.isMeshPhysicalMaterial&&d(m,p,v)):p.isMeshMatcapMaterial?(r(m,p),g(m,p)):p.isMeshDepthMaterial?r(m,p):p.isMeshDistanceMaterial?(r(m,p),b(m,p)):p.isMeshNormalMaterial?r(m,p):p.isLineBasicMaterial?(a(m,p),p.isLineDashedMaterial&&o(m,p)):p.isPointsMaterial?l(m,p,_,x):p.isSpriteMaterial?c(m,p):p.isShadowMaterial?(m.color.value.copy(p.color),m.opacity.value=p.opacity):p.isShaderMaterial&&(p.uniformsNeedUpdate=!1)}function r(m,p){m.opacity.value=p.opacity,p.color&&m.diffuse.value.copy(p.color),p.emissive&&m.emissive.value.copy(p.emissive).multiplyScalar(p.emissiveIntensity),p.map&&(m.map.value=p.map,t(p.map,m.mapTransform)),p.alphaMap&&(m.alphaMap.value=p.alphaMap,t(p.alphaMap,m.alphaMapTransform)),p.bumpMap&&(m.bumpMap.value=p.bumpMap,t(p.bumpMap,m.bumpMapTransform),m.bumpScale.value=p.bumpScale,p.side===It&&(m.bumpScale.value*=-1)),p.normalMap&&(m.normalMap.value=p.normalMap,t(p.normalMap,m.normalMapTransform),m.normalScale.value.copy(p.normalScale),p.side===It&&m.normalScale.value.negate()),p.displacementMap&&(m.displacementMap.value=p.displacementMap,t(p.displacementMap,m.displacementMapTransform),m.displacementScale.value=p.displacementScale,m.displacementBias.value=p.displacementBias),p.emissiveMap&&(m.emissiveMap.value=p.emissiveMap,t(p.emissiveMap,m.emissiveMapTransform)),p.specularMap&&(m.specularMap.value=p.specularMap,t(p.specularMap,m.specularMapTransform)),p.alphaTest>0&&(m.alphaTest.value=p.alphaTest);let _=e.get(p),x=_.envMap,v=_.envMapRotation;x&&(m.envMap.value=x,Ii.copy(v),Ii.x*=-1,Ii.y*=-1,Ii.z*=-1,x.isCubeTexture&&x.isRenderTargetTexture===!1&&(Ii.y*=-1,Ii.z*=-1),m.envMapRotation.value.setFromMatrix4(ib.makeRotationFromEuler(Ii)),m.flipEnvMap.value=x.isCubeTexture&&x.isRenderTargetTexture===!1?-1:1,m.reflectivity.value=p.reflectivity,m.ior.value=p.ior,m.refractionRatio.value=p.refractionRatio),p.lightMap&&(m.lightMap.value=p.lightMap,m.lightMapIntensity.value=p.lightMapIntensity,t(p.lightMap,m.lightMapTransform)),p.aoMap&&(m.aoMap.value=p.aoMap,m.aoMapIntensity.value=p.aoMapIntensity,t(p.aoMap,m.aoMapTransform))}function a(m,p){m.diffuse.value.copy(p.color),m.opacity.value=p.opacity,p.map&&(m.map.value=p.map,t(p.map,m.mapTransform))}function o(m,p){m.dashSize.value=p.dashSize,m.totalSize.value=p.dashSize+p.gapSize,m.scale.value=p.scale}function l(m,p,_,x){m.diffuse.value.copy(p.color),m.opacity.value=p.opacity,m.size.value=p.size*_,m.scale.value=x*.5,p.map&&(m.map.value=p.map,t(p.map,m.uvTransform)),p.alphaMap&&(m.alphaMap.value=p.alphaMap,t(p.alphaMap,m.alphaMapTransform)),p.alphaTest>0&&(m.alphaTest.value=p.alphaTest)}function c(m,p){m.diffuse.value.copy(p.color),m.opacity.value=p.opacity,m.rotation.value=p.rotation,p.map&&(m.map.value=p.map,t(p.map,m.mapTransform)),p.alphaMap&&(m.alphaMap.value=p.alphaMap,t(p.alphaMap,m.alphaMapTransform)),p.alphaTest>0&&(m.alphaTest.value=p.alphaTest)}function u(m,p){m.specular.value.copy(p.specular),m.shininess.value=Math.max(p.shininess,1e-4)}function h(m,p){p.gradientMap&&(m.gradientMap.value=p.gradientMap)}function f(m,p){m.metalness.value=p.metalness,p.metalnessMap&&(m.metalnessMap.value=p.metalnessMap,t(p.metalnessMap,m.metalnessMapTransform)),m.roughness.value=p.roughness,p.roughnessMap&&(m.roughnessMap.value=p.roughnessMap,t(p.roughnessMap,m.roughnessMapTransform)),p.envMap&&(m.envMapIntensity.value=p.envMapIntensity)}function d(m,p,_){m.ior.value=p.ior,p.sheen>0&&(m.sheenColor.value.copy(p.sheenColor).multiplyScalar(p.sheen),m.sheenRoughness.value=p.sheenRoughness,p.sheenColorMap&&(m.sheenColorMap.value=p.sheenColorMap,t(p.sheenColorMap,m.sheenColorMapTransform)),p.sheenRoughnessMap&&(m.sheenRoughnessMap.value=p.sheenRoughnessMap,t(p.sheenRoughnessMap,m.sheenRoughnessMapTransform))),p.clearcoat>0&&(m.clearcoat.value=p.clearcoat,m.clearcoatRoughness.value=p.clearcoatRoughness,p.clearcoatMap&&(m.clearcoatMap.value=p.clearcoatMap,t(p.clearcoatMap,m.clearcoatMapTransform)),p.clearcoatRoughnessMap&&(m.clearcoatRoughnessMap.value=p.clearcoatRoughnessMap,t(p.clearcoatRoughnessMap,m.clearcoatRoughnessMapTransform)),p.clearcoatNormalMap&&(m.clearcoatNormalMap.value=p.clearcoatNormalMap,t(p.clearcoatNormalMap,m.clearcoatNormalMapTransform),m.clearcoatNormalScale.value.copy(p.clearcoatNormalScale),p.side===It&&m.clearcoatNormalScale.value.negate())),p.dispersion>0&&(m.dispersion.value=p.dispersion),p.iridescence>0&&(m.iridescence.value=p.iridescence,m.iridescenceIOR.value=p.iridescenceIOR,m.iridescenceThicknessMinimum.value=p.iridescenceThicknessRange[0],m.iridescenceThicknessMaximum.value=p.iridescenceThicknessRange[1],p.iridescenceMap&&(m.iridescenceMap.value=p.iridescenceMap,t(p.iridescenceMap,m.iridescenceMapTransform)),p.iridescenceThicknessMap&&(m.iridescenceThicknessMap.value=p.iridescenceThicknessMap,t(p.iridescenceThicknessMap,m.iridescenceThicknessMapTransform))),p.transmission>0&&(m.transmission.value=p.transmission,m.transmissionSamplerMap.value=_.texture,m.transmissionSamplerSize.value.set(_.width,_.height),p.transmissionMap&&(m.transmissionMap.value=p.transmissionMap,t(p.transmissionMap,m.transmissionMapTransform)),m.thickness.value=p.thickness,p.thicknessMap&&(m.thicknessMap.value=p.thicknessMap,t(p.thicknessMap,m.thicknessMapTransform)),m.attenuationDistance.value=p.attenuationDistance,m.attenuationColor.value.copy(p.attenuationColor)),p.anisotropy>0&&(m.anisotropyVector.value.set(p.anisotropy*Math.cos(p.anisotropyRotation),p.anisotropy*Math.sin(p.anisotropyRotation)),p.anisotropyMap&&(m.anisotropyMap.value=p.anisotropyMap,t(p.anisotropyMap,m.anisotropyMapTransform))),m.specularIntensity.value=p.specularIntensity,m.specularColor.value.copy(p.specularColor),p.specularColorMap&&(m.specularColorMap.value=p.specularColorMap,t(p.specularColorMap,m.specularColorMapTransform)),p.specularIntensityMap&&(m.specularIntensityMap.value=p.specularIntensityMap,t(p.specularIntensityMap,m.specularIntensityMapTransform))}function g(m,p){p.matcap&&(m.matcap.value=p.matcap)}function b(m,p){let _=e.get(p).light;m.referencePosition.value.setFromMatrixPosition(_.matrixWorld),m.nearDistance.value=_.shadow.camera.near,m.farDistance.value=_.shadow.camera.far}return{refreshFogUniforms:n,refreshMaterialUniforms:s}}function rb(i,e,t,n){let s={},r={},a=[],o=i.getParameter(i.MAX_UNIFORM_BUFFER_BINDINGS);function l(_,x){let v=x.program;n.uniformBlockBinding(_,v)}function c(_,x){let v=s[_.id];v===void 0&&(g(_),v=u(_),s[_.id]=v,_.addEventListener("dispose",m));let S=x.program;n.updateUBOMapping(_,S);let A=e.render.frame;r[_.id]!==A&&(f(_),r[_.id]=A)}function u(_){let x=h();_.__bindingPointIndex=x;let v=i.createBuffer(),S=_.__size,A=_.usage;return i.bindBuffer(i.UNIFORM_BUFFER,v),i.bufferData(i.UNIFORM_BUFFER,S,A),i.bindBuffer(i.UNIFORM_BUFFER,null),i.bindBufferBase(i.UNIFORM_BUFFER,x,v),v}function h(){for(let _=0;_<o;_++)if(a.indexOf(_)===-1)return a.push(_),_;return console.error("THREE.WebGLRenderer: Maximum number of simultaneously usable uniforms groups reached."),0}function f(_){let x=s[_.id],v=_.uniforms,S=_.__cache;i.bindBuffer(i.UNIFORM_BUFFER,x);for(let A=0,R=v.length;A<R;A++){let P=Array.isArray(v[A])?v[A]:[v[A]];for(let w=0,M=P.length;w<M;w++){let C=P[w];if(d(C,A,w,S)===!0){let U=C.__offset,k=Array.isArray(C.value)?C.value:[C.value],N=0;for(let W=0;W<k.length;W++){let D=k[W],Y=b(D);typeof D=="number"||typeof D=="boolean"?(C.__data[0]=D,i.bufferSubData(i.UNIFORM_BUFFER,U+N,C.__data)):D.isMatrix3?(C.__data[0]=D.elements[0],C.__data[1]=D.elements[1],C.__data[2]=D.elements[2],C.__data[3]=0,C.__data[4]=D.elements[3],C.__data[5]=D.elements[4],C.__data[6]=D.elements[5],C.__data[7]=0,C.__data[8]=D.elements[6],C.__data[9]=D.elements[7],C.__data[10]=D.elements[8],C.__data[11]=0):(D.toArray(C.__data,N),N+=Y.storage/Float32Array.BYTES_PER_ELEMENT)}i.bufferSubData(i.UNIFORM_BUFFER,U,C.__data)}}}i.bindBuffer(i.UNIFORM_BUFFER,null)}function d(_,x,v,S){let A=_.value,R=x+"_"+v;if(S[R]===void 0)return typeof A=="number"||typeof A=="boolean"?S[R]=A:S[R]=A.clone(),!0;{let P=S[R];if(typeof A=="number"||typeof A=="boolean"){if(P!==A)return S[R]=A,!0}else if(P.equals(A)===!1)return P.copy(A),!0}return!1}function g(_){let x=_.uniforms,v=0,S=16;for(let R=0,P=x.length;R<P;R++){let w=Array.isArray(x[R])?x[R]:[x[R]];for(let M=0,C=w.length;M<C;M++){let U=w[M],k=Array.isArray(U.value)?U.value:[U.value];for(let N=0,W=k.length;N<W;N++){let D=k[N],Y=b(D),V=v%S,Z=V%Y.boundary,ie=V+Z;v+=Z,ie!==0&&S-ie<Y.storage&&(v+=S-ie),U.__data=new Float32Array(Y.storage/Float32Array.BYTES_PER_ELEMENT),U.__offset=v,v+=Y.storage}}}let A=v%S;return A>0&&(v+=S-A),_.__size=v,_.__cache={},this}function b(_){let x={boundary:0,storage:0};return typeof _=="number"||typeof _=="boolean"?(x.boundary=4,x.storage=4):_.isVector2?(x.boundary=8,x.storage=8):_.isVector3||_.isColor?(x.boundary=16,x.storage=12):_.isVector4?(x.boundary=16,x.storage=16):_.isMatrix3?(x.boundary=48,x.storage=48):_.isMatrix4?(x.boundary=64,x.storage=64):_.isTexture?console.warn("THREE.WebGLRenderer: Texture samplers can not be part of an uniforms group."):console.warn("THREE.WebGLRenderer: Unsupported uniform value type.",_),x}function m(_){let x=_.target;x.removeEventListener("dispose",m);let v=a.indexOf(x.__bindingPointIndex);a.splice(v,1),i.deleteBuffer(s[x.id]),delete s[x.id],delete r[x.id]}function p(){for(let _ in s)i.deleteBuffer(s[_]);a=[],s={},r={}}return{bind:l,update:c,dispose:p}}var yo=class{constructor(e={}){let{canvas:t=kh(),context:n=null,depth:s=!0,stencil:r=!1,alpha:a=!1,antialias:o=!1,premultipliedAlpha:l=!0,preserveDrawingBuffer:c=!1,powerPreference:u="default",failIfMajorPerformanceCaveat:h=!1,reversedDepthBuffer:f=!1}=e;this.isWebGLRenderer=!0;let d;if(n!==null){if(typeof WebGLRenderingContext<"u"&&n instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");d=n.getContextAttributes().alpha}else d=a;let g=new Uint32Array(4),b=new Int32Array(4),m=null,p=null,_=[],x=[];this.domElement=t,this.debug={checkShaderErrors:!0,onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this.toneMapping=Xn,this.toneMappingExposure=1,this.transmissionResolutionScale=1;let v=this,S=!1;this._outputColorSpace=Kt;let A=0,R=0,P=null,w=-1,M=null,C=new rt,U=new rt,k=null,N=new Ge(0),W=0,D=t.width,Y=t.height,V=1,Z=null,ie=null,re=new rt(0,0,D,Y),Re=new rt(0,0,D,Y),Xe=!1,et=new Rn,Ve=!1,j=!1,J=new Oe,fe=new L,Pe=new rt,ye={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0},He=!1;function Mt(){return P===null?V:1}let I=n;function dt(E,z){return t.getContext(E,z)}try{let E={alpha:!0,depth:s,stencil:r,antialias:o,premultipliedAlpha:l,preserveDrawingBuffer:c,powerPreference:u,failIfMajorPerformanceCaveat:h};if("setAttribute"in t&&t.setAttribute("data-engine",`three.js r${"180"}`),t.addEventListener("webglcontextlost",ae,!1),t.addEventListener("webglcontextrestored",de,!1),t.addEventListener("webglcontextcreationerror",Q,!1),I===null){let z="webgl2";if(I=dt(z,E),I===null)throw dt(z)?new Error("Error creating WebGL context with your selected attributes."):new Error("Error creating WebGL context.")}}catch(E){throw console.error("THREE.WebGLRenderer: "+E.message),E}let Ue,De,ge,pt,be,ke,At,xt,T,y,B,X,$,q,we,se,ve,_e,te,he,Ie,Me,le,ze;function F(){Ue=new wg(I),Ue.init(),Me=new eb(I,Ue),De=new gg(I,Ue,e,Me),ge=new $0(I,Ue),De.reversedDepthBuffer&&f&&ge.buffers.depth.setReversed(!0),pt=new Ag(I),be=new k0,ke=new Q0(I,Ue,ge,be,De,Me,pt),At=new vg(v),xt=new Mg(v),T=new Dd(I),le=new pg(I,T),y=new Sg(I,T,pt,le),B=new Rg(I,y,T,pt),te=new Tg(I,De,ke),se=new bg(be),X=new O0(v,At,xt,Ue,De,le,se),$=new sb(v,be),q=new V0,we=new j0(Ue),_e=new dg(v,At,xt,ge,B,d,l),ve=new J0(v,B,De),ze=new rb(I,pt,De,ge),he=new mg(I,Ue,pt),Ie=new Eg(I,Ue,pt),pt.programs=X.programs,v.capabilities=De,v.extensions=Ue,v.properties=be,v.renderLists=q,v.shadowMap=ve,v.state=ge,v.info=pt}F();let ne=new Zl(v,I);this.xr=ne,this.getContext=function(){return I},this.getContextAttributes=function(){return I.getContextAttributes()},this.forceContextLoss=function(){let E=Ue.get("WEBGL_lose_context");E&&E.loseContext()},this.forceContextRestore=function(){let E=Ue.get("WEBGL_lose_context");E&&E.restoreContext()},this.getPixelRatio=function(){return V},this.setPixelRatio=function(E){E!==void 0&&(V=E,this.setSize(D,Y,!1))},this.getSize=function(E){return E.set(D,Y)},this.setSize=function(E,z,G=!0){if(ne.isPresenting){console.warn("THREE.WebGLRenderer: Can't change size while VR device is presenting.");return}D=E,Y=z,t.width=Math.floor(E*V),t.height=Math.floor(z*V),G===!0&&(t.style.width=E+"px",t.style.height=z+"px"),this.setViewport(0,0,E,z)},this.getDrawingBufferSize=function(E){return E.set(D*V,Y*V).floor()},this.setDrawingBufferSize=function(E,z,G){D=E,Y=z,V=G,t.width=Math.floor(E*G),t.height=Math.floor(z*G),this.setViewport(0,0,E,z)},this.getCurrentViewport=function(E){return E.copy(C)},this.getViewport=function(E){return E.copy(re)},this.setViewport=function(E,z,G,H){E.isVector4?re.set(E.x,E.y,E.z,E.w):re.set(E,z,G,H),ge.viewport(C.copy(re).multiplyScalar(V).round())},this.getScissor=function(E){return E.copy(Re)},this.setScissor=function(E,z,G,H){E.isVector4?Re.set(E.x,E.y,E.z,E.w):Re.set(E,z,G,H),ge.scissor(U.copy(Re).multiplyScalar(V).round())},this.getScissorTest=function(){return Xe},this.setScissorTest=function(E){ge.setScissorTest(Xe=E)},this.setOpaqueSort=function(E){Z=E},this.setTransparentSort=function(E){ie=E},this.getClearColor=function(E){return E.copy(_e.getClearColor())},this.setClearColor=function(){_e.setClearColor(...arguments)},this.getClearAlpha=function(){return _e.getClearAlpha()},this.setClearAlpha=function(){_e.setClearAlpha(...arguments)},this.clear=function(E=!0,z=!0,G=!0){let H=0;if(E){let O=!1;if(P!==null){let ee=P.texture.format;O=ee===ka||ee===Oa||ee===za}if(O){let ee=P.texture.type,ce=ee===an||ee===hi||ee===us||ee===fs||ee===Ua||ee===Na,pe=_e.getClearColor(),ue=_e.getClearAlpha(),Ce=pe.r,Le=pe.g,Se=pe.b;ce?(g[0]=Ce,g[1]=Le,g[2]=Se,g[3]=ue,I.clearBufferuiv(I.COLOR,0,g)):(b[0]=Ce,b[1]=Le,b[2]=Se,b[3]=ue,I.clearBufferiv(I.COLOR,0,b))}else H|=I.COLOR_BUFFER_BIT}z&&(H|=I.DEPTH_BUFFER_BIT),G&&(H|=I.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),I.clear(H)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.dispose=function(){t.removeEventListener("webglcontextlost",ae,!1),t.removeEventListener("webglcontextrestored",de,!1),t.removeEventListener("webglcontextcreationerror",Q,!1),_e.dispose(),q.dispose(),we.dispose(),be.dispose(),At.dispose(),xt.dispose(),B.dispose(),le.dispose(),ze.dispose(),X.dispose(),ne.dispose(),ne.removeEventListener("sessionstart",Sn),ne.removeEventListener("sessionend",uc),pi.stop()};function ae(E){E.preventDefault(),console.log("THREE.WebGLRenderer: Context Lost."),S=!0}function de(){console.log("THREE.WebGLRenderer: Context Restored."),S=!1;let E=pt.autoReset,z=ve.enabled,G=ve.autoUpdate,H=ve.needsUpdate,O=ve.type;F(),pt.autoReset=E,ve.enabled=z,ve.autoUpdate=G,ve.needsUpdate=H,ve.type=O}function Q(E){console.error("THREE.WebGLRenderer: A WebGL context could not be created. Reason: ",E.statusMessage)}function K(E){let z=E.target;z.removeEventListener("dispose",K),me(z)}function me(E){Fe(E),be.remove(E)}function Fe(E){let z=be.get(E).programs;z!==void 0&&(z.forEach(function(G){X.releaseProgram(G)}),E.isShaderMaterial&&X.releaseShaderCache(E))}this.renderBufferDirect=function(E,z,G,H,O,ee){z===null&&(z=ye);let ce=O.isMesh&&O.matrixWorld.determinant()<0,pe=xf(E,z,G,H,O);ge.setMaterial(H,ce);let ue=G.index,Ce=1;if(H.wireframe===!0){if(ue=y.getWireframeAttribute(G),ue===void 0)return;Ce=2}let Le=G.drawRange,Se=G.attributes.position,qe=Le.start*Ce,nt=(Le.start+Le.count)*Ce;ee!==null&&(qe=Math.max(qe,ee.start*Ce),nt=Math.min(nt,(ee.start+ee.count)*Ce)),ue!==null?(qe=Math.max(qe,0),nt=Math.min(nt,ue.count)):Se!=null&&(qe=Math.max(qe,0),nt=Math.min(nt,Se.count));let vt=nt-qe;if(vt<0||vt===1/0)return;le.setup(O,H,pe,G,ue);let lt,st=he;if(ue!==null&&(lt=T.get(ue),st=Ie,st.setIndex(lt)),O.isMesh)H.wireframe===!0?(ge.setLineWidth(H.wireframeLinewidth*Mt()),st.setMode(I.LINES)):st.setMode(I.TRIANGLES);else if(O.isLine){let Te=H.linewidth;Te===void 0&&(Te=1),ge.setLineWidth(Te*Mt()),O.isLineSegments?st.setMode(I.LINES):O.isLineLoop?st.setMode(I.LINE_LOOP):st.setMode(I.LINE_STRIP)}else O.isPoints?st.setMode(I.POINTS):O.isSprite&&st.setMode(I.TRIANGLES);if(O.isBatchedMesh)if(O._multiDrawInstances!==null)ts("THREE.WebGLRenderer: renderMultiDrawInstances has been deprecated and will be removed in r184. Append to renderMultiDraw arguments and use indirection."),st.renderMultiDrawInstances(O._multiDrawStarts,O._multiDrawCounts,O._multiDrawCount,O._multiDrawInstances);else if(Ue.get("WEBGL_multi_draw"))st.renderMultiDraw(O._multiDrawStarts,O._multiDrawCounts,O._multiDrawCount);else{let Te=O._multiDrawStarts,mt=O._multiDrawCounts,Je=O._multiDrawCount,Wt=ue?T.get(ue).bytesPerElement:1,Ni=be.get(H).currentProgram.getUniforms();for(let qt=0;qt<Je;qt++)Ni.setValue(I,"_gl_DrawID",qt),st.render(Te[qt]/Wt,mt[qt])}else if(O.isInstancedMesh)st.renderInstances(qe,vt,O.count);else if(G.isInstancedBufferGeometry){let Te=G._maxInstanceCount!==void 0?G._maxInstanceCount:1/0,mt=Math.min(G.instanceCount,Te);st.renderInstances(qe,vt,mt)}else st.render(qe,vt)};function ot(E,z,G){E.transparent===!0&&E.side===Ze&&E.forceSinglePass===!1?(E.side=It,E.needsUpdate=!0,xr(E,z,G),E.side=pn,E.needsUpdate=!0,xr(E,z,G),E.side=Ze):xr(E,z,G)}this.compile=function(E,z,G=null){G===null&&(G=E),p=we.get(G),p.init(z),x.push(p),G.traverseVisible(function(O){O.isLight&&O.layers.test(z.layers)&&(p.pushLight(O),O.castShadow&&p.pushShadow(O))}),E!==G&&E.traverseVisible(function(O){O.isLight&&O.layers.test(z.layers)&&(p.pushLight(O),O.castShadow&&p.pushShadow(O))}),p.setupLights();let H=new Set;return E.traverse(function(O){if(!(O.isMesh||O.isPoints||O.isLine||O.isSprite))return;let ee=O.material;if(ee)if(Array.isArray(ee))for(let ce=0;ce<ee.length;ce++){let pe=ee[ce];ot(pe,G,O),H.add(pe)}else ot(ee,G,O),H.add(ee)}),p=x.pop(),H},this.compileAsync=function(E,z,G=null){let H=this.compile(E,z,G);return new Promise(O=>{function ee(){if(H.forEach(function(ce){be.get(ce).currentProgram.isReady()&&H.delete(ce)}),H.size===0){O(E);return}setTimeout(ee,10)}Ue.get("KHR_parallel_shader_compile")!==null?ee():setTimeout(ee,10)})};let Qe=null;function In(E){Qe&&Qe(E)}function Sn(){pi.stop()}function uc(){pi.start()}let pi=new gu;pi.setAnimationLoop(In),typeof self<"u"&&pi.setContext(self),this.setAnimationLoop=function(E){Qe=E,ne.setAnimationLoop(E),E===null?pi.stop():pi.start()},ne.addEventListener("sessionstart",Sn),ne.addEventListener("sessionend",uc),this.render=function(E,z){if(z!==void 0&&z.isCamera!==!0){console.error("THREE.WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(S===!0)return;if(E.matrixWorldAutoUpdate===!0&&E.updateMatrixWorld(),z.parent===null&&z.matrixWorldAutoUpdate===!0&&z.updateMatrixWorld(),ne.enabled===!0&&ne.isPresenting===!0&&(ne.cameraAutoUpdate===!0&&ne.updateCamera(z),z=ne.getCamera()),E.isScene===!0&&E.onBeforeRender(v,E,z,P),p=we.get(E,x.length),p.init(z),x.push(p),J.multiplyMatrices(z.projectionMatrix,z.matrixWorldInverse),et.setFromProjectionMatrix(J,dn,z.reversedDepth),j=this.localClippingEnabled,Ve=se.init(this.clippingPlanes,j),m=q.get(E,_.length),m.init(),_.push(m),ne.enabled===!0&&ne.isPresenting===!0){let ee=v.xr.getDepthSensingMesh();ee!==null&&Do(ee,z,-1/0,v.sortObjects)}Do(E,z,0,v.sortObjects),m.finish(),v.sortObjects===!0&&m.sort(Z,ie),He=ne.enabled===!1||ne.isPresenting===!1||ne.hasDepthSensing()===!1,He&&_e.addToRenderList(m,E),this.info.render.frame++,Ve===!0&&se.beginShadows();let G=p.state.shadowsArray;ve.render(G,E,z),Ve===!0&&se.endShadows(),this.info.autoReset===!0&&this.info.reset();let H=m.opaque,O=m.transmissive;if(p.setupLights(),z.isArrayCamera){let ee=z.cameras;if(O.length>0)for(let ce=0,pe=ee.length;ce<pe;ce++){let ue=ee[ce];dc(H,O,E,ue)}He&&_e.render(E);for(let ce=0,pe=ee.length;ce<pe;ce++){let ue=ee[ce];fc(m,E,ue,ue.viewport)}}else O.length>0&&dc(H,O,E,z),He&&_e.render(E),fc(m,E,z);P!==null&&R===0&&(ke.updateMultisampleRenderTarget(P),ke.updateRenderTargetMipmap(P)),E.isScene===!0&&E.onAfterRender(v,E,z),le.resetDefaultState(),w=-1,M=null,x.pop(),x.length>0?(p=x[x.length-1],Ve===!0&&se.setGlobalState(v.clippingPlanes,p.state.camera)):p=null,_.pop(),_.length>0?m=_[_.length-1]:m=null};function Do(E,z,G,H){if(E.visible===!1)return;if(E.layers.test(z.layers)){if(E.isGroup)G=E.renderOrder;else if(E.isLOD)E.autoUpdate===!0&&E.update(z);else if(E.isLight)p.pushLight(E),E.castShadow&&p.pushShadow(E);else if(E.isSprite){if(!E.frustumCulled||et.intersectsSprite(E)){H&&Pe.setFromMatrixPosition(E.matrixWorld).applyMatrix4(J);let ce=B.update(E),pe=E.material;pe.visible&&m.push(E,ce,pe,G,Pe.z,null)}}else if((E.isMesh||E.isLine||E.isPoints)&&(!E.frustumCulled||et.intersectsObject(E))){let ce=B.update(E),pe=E.material;if(H&&(E.boundingSphere!==void 0?(E.boundingSphere===null&&E.computeBoundingSphere(),Pe.copy(E.boundingSphere.center)):(ce.boundingSphere===null&&ce.computeBoundingSphere(),Pe.copy(ce.boundingSphere.center)),Pe.applyMatrix4(E.matrixWorld).applyMatrix4(J)),Array.isArray(pe)){let ue=ce.groups;for(let Ce=0,Le=ue.length;Ce<Le;Ce++){let Se=ue[Ce],qe=pe[Se.materialIndex];qe&&qe.visible&&m.push(E,ce,qe,G,Pe.z,Se)}}else pe.visible&&m.push(E,ce,pe,G,Pe.z,null)}}let ee=E.children;for(let ce=0,pe=ee.length;ce<pe;ce++)Do(ee[ce],z,G,H)}function fc(E,z,G,H){let O=E.opaque,ee=E.transmissive,ce=E.transparent;p.setupLightsView(G),Ve===!0&&se.setGlobalState(v.clippingPlanes,G),H&&ge.viewport(C.copy(H)),O.length>0&&vr(O,z,G),ee.length>0&&vr(ee,z,G),ce.length>0&&vr(ce,z,G),ge.buffers.depth.setTest(!0),ge.buffers.depth.setMask(!0),ge.buffers.color.setMask(!0),ge.setPolygonOffset(!1)}function dc(E,z,G,H){if((G.isScene===!0?G.overrideMaterial:null)!==null)return;p.state.transmissionRenderTarget[H.id]===void 0&&(p.state.transmissionRenderTarget[H.id]=new rn(1,1,{generateMipmaps:!0,type:Ue.has("EXT_color_buffer_half_float")||Ue.has("EXT_color_buffer_float")?ui:an,minFilter:ci,samples:4,stencilBuffer:r,resolveDepthBuffer:!1,resolveStencilBuffer:!1,colorSpace:Ke.workingColorSpace}));let ee=p.state.transmissionRenderTarget[H.id],ce=H.viewport||C;ee.setSize(ce.z*v.transmissionResolutionScale,ce.w*v.transmissionResolutionScale);let pe=v.getRenderTarget(),ue=v.getActiveCubeFace(),Ce=v.getActiveMipmapLevel();v.setRenderTarget(ee),v.getClearColor(N),W=v.getClearAlpha(),W<1&&v.setClearColor(16777215,.5),v.clear(),He&&_e.render(G);let Le=v.toneMapping;v.toneMapping=Xn;let Se=H.viewport;if(H.viewport!==void 0&&(H.viewport=void 0),p.setupLightsView(H),Ve===!0&&se.setGlobalState(v.clippingPlanes,H),vr(E,G,H),ke.updateMultisampleRenderTarget(ee),ke.updateRenderTargetMipmap(ee),Ue.has("WEBGL_multisampled_render_to_texture")===!1){let qe=!1;for(let nt=0,vt=z.length;nt<vt;nt++){let lt=z[nt],st=lt.object,Te=lt.geometry,mt=lt.material,Je=lt.group;if(mt.side===Ze&&st.layers.test(H.layers)){let Wt=mt.side;mt.side=It,mt.needsUpdate=!0,pc(st,G,H,Te,mt,Je),mt.side=Wt,mt.needsUpdate=!0,qe=!0}}qe===!0&&(ke.updateMultisampleRenderTarget(ee),ke.updateRenderTargetMipmap(ee))}v.setRenderTarget(pe,ue,Ce),v.setClearColor(N,W),Se!==void 0&&(H.viewport=Se),v.toneMapping=Le}function vr(E,z,G){let H=z.isScene===!0?z.overrideMaterial:null;for(let O=0,ee=E.length;O<ee;O++){let ce=E[O],pe=ce.object,ue=ce.geometry,Ce=ce.group,Le=ce.material;Le.allowOverride===!0&&H!==null&&(Le=H),pe.layers.test(G.layers)&&pc(pe,z,G,ue,Le,Ce)}}function pc(E,z,G,H,O,ee){E.onBeforeRender(v,z,G,H,O,ee),E.modelViewMatrix.multiplyMatrices(G.matrixWorldInverse,E.matrixWorld),E.normalMatrix.getNormalMatrix(E.modelViewMatrix),O.onBeforeRender(v,z,G,H,E,ee),O.transparent===!0&&O.side===Ze&&O.forceSinglePass===!1?(O.side=It,O.needsUpdate=!0,v.renderBufferDirect(G,z,H,O,E,ee),O.side=pn,O.needsUpdate=!0,v.renderBufferDirect(G,z,H,O,E,ee),O.side=Ze):v.renderBufferDirect(G,z,H,O,E,ee),E.onAfterRender(v,z,G,H,O,ee)}function xr(E,z,G){z.isScene!==!0&&(z=ye);let H=be.get(E),O=p.state.lights,ee=p.state.shadowsArray,ce=O.state.version,pe=X.getParameters(E,O.state,ee,z,G),ue=X.getProgramCacheKey(pe),Ce=H.programs;H.environment=E.isMeshStandardMaterial?z.environment:null,H.fog=z.fog,H.envMap=(E.isMeshStandardMaterial?xt:At).get(E.envMap||H.environment),H.envMapRotation=H.environment!==null&&E.envMap===null?z.environmentRotation:E.envMapRotation,Ce===void 0&&(E.addEventListener("dispose",K),Ce=new Map,H.programs=Ce);let Le=Ce.get(ue);if(Le!==void 0){if(H.currentProgram===Le&&H.lightsStateVersion===ce)return gc(E,pe),Le}else pe.uniforms=X.getUniforms(E),E.onBeforeCompile(pe,v),Le=X.acquireProgram(pe,ue),Ce.set(ue,Le),H.uniforms=pe.uniforms;let Se=H.uniforms;return(!E.isShaderMaterial&&!E.isRawShaderMaterial||E.clipping===!0)&&(Se.clippingPlanes=se.uniform),gc(E,pe),H.needsLights=_f(E),H.lightsStateVersion=ce,H.needsLights&&(Se.ambientLightColor.value=O.state.ambient,Se.lightProbe.value=O.state.probe,Se.directionalLights.value=O.state.directional,Se.directionalLightShadows.value=O.state.directionalShadow,Se.spotLights.value=O.state.spot,Se.spotLightShadows.value=O.state.spotShadow,Se.rectAreaLights.value=O.state.rectArea,Se.ltc_1.value=O.state.rectAreaLTC1,Se.ltc_2.value=O.state.rectAreaLTC2,Se.pointLights.value=O.state.point,Se.pointLightShadows.value=O.state.pointShadow,Se.hemisphereLights.value=O.state.hemi,Se.directionalShadowMap.value=O.state.directionalShadowMap,Se.directionalShadowMatrix.value=O.state.directionalShadowMatrix,Se.spotShadowMap.value=O.state.spotShadowMap,Se.spotLightMatrix.value=O.state.spotLightMatrix,Se.spotLightMap.value=O.state.spotLightMap,Se.pointShadowMap.value=O.state.pointShadowMap,Se.pointShadowMatrix.value=O.state.pointShadowMatrix),H.currentProgram=Le,H.uniformsList=null,Le}function mc(E){if(E.uniformsList===null){let z=E.currentProgram.getUniforms();E.uniformsList=bs.seqWithValue(z.seq,E.uniforms)}return E.uniformsList}function gc(E,z){let G=be.get(E);G.outputColorSpace=z.outputColorSpace,G.batching=z.batching,G.batchingColor=z.batchingColor,G.instancing=z.instancing,G.instancingColor=z.instancingColor,G.instancingMorph=z.instancingMorph,G.skinning=z.skinning,G.morphTargets=z.morphTargets,G.morphNormals=z.morphNormals,G.morphColors=z.morphColors,G.morphTargetsCount=z.morphTargetsCount,G.numClippingPlanes=z.numClippingPlanes,G.numIntersection=z.numClipIntersection,G.vertexAlphas=z.vertexAlphas,G.vertexTangents=z.vertexTangents,G.toneMapping=z.toneMapping}function xf(E,z,G,H,O){z.isScene!==!0&&(z=ye),ke.resetTextureUnits();let ee=z.fog,ce=H.isMeshStandardMaterial?z.environment:null,pe=P===null?v.outputColorSpace:P.isXRRenderTarget===!0?P.texture.colorSpace:mn,ue=(H.isMeshStandardMaterial?xt:At).get(H.envMap||ce),Ce=H.vertexColors===!0&&!!G.attributes.color&&G.attributes.color.itemSize===4,Le=!!G.attributes.tangent&&(!!H.normalMap||H.anisotropy>0),Se=!!G.morphAttributes.position,qe=!!G.morphAttributes.normal,nt=!!G.morphAttributes.color,vt=Xn;H.toneMapped&&(P===null||P.isXRRenderTarget===!0)&&(vt=v.toneMapping);let lt=G.morphAttributes.position||G.morphAttributes.normal||G.morphAttributes.color,st=lt!==void 0?lt.length:0,Te=be.get(H),mt=p.state.lights;if(Ve===!0&&(j===!0||E!==M)){let zt=E===M&&H.id===w;se.setState(H,E,zt)}let Je=!1;H.version===Te.__version?(Te.needsLights&&Te.lightsStateVersion!==mt.state.version||Te.outputColorSpace!==pe||O.isBatchedMesh&&Te.batching===!1||!O.isBatchedMesh&&Te.batching===!0||O.isBatchedMesh&&Te.batchingColor===!0&&O.colorTexture===null||O.isBatchedMesh&&Te.batchingColor===!1&&O.colorTexture!==null||O.isInstancedMesh&&Te.instancing===!1||!O.isInstancedMesh&&Te.instancing===!0||O.isSkinnedMesh&&Te.skinning===!1||!O.isSkinnedMesh&&Te.skinning===!0||O.isInstancedMesh&&Te.instancingColor===!0&&O.instanceColor===null||O.isInstancedMesh&&Te.instancingColor===!1&&O.instanceColor!==null||O.isInstancedMesh&&Te.instancingMorph===!0&&O.morphTexture===null||O.isInstancedMesh&&Te.instancingMorph===!1&&O.morphTexture!==null||Te.envMap!==ue||H.fog===!0&&Te.fog!==ee||Te.numClippingPlanes!==void 0&&(Te.numClippingPlanes!==se.numPlanes||Te.numIntersection!==se.numIntersection)||Te.vertexAlphas!==Ce||Te.vertexTangents!==Le||Te.morphTargets!==Se||Te.morphNormals!==qe||Te.morphColors!==nt||Te.toneMapping!==vt||Te.morphTargetsCount!==st)&&(Je=!0):(Je=!0,Te.__version=H.version);let Wt=Te.currentProgram;Je===!0&&(Wt=xr(H,z,O));let Ni=!1,qt=!1,Es=!1,gt=Wt.getUniforms(),en=Te.uniforms;if(ge.useProgram(Wt.program)&&(Ni=!0,qt=!0,Es=!0),H.id!==w&&(w=H.id,qt=!0),Ni||M!==E){ge.buffers.depth.getReversed()&&E.reversedDepth!==!0&&(E._reversedDepth=!0,E.updateProjectionMatrix()),gt.setValue(I,"projectionMatrix",E.projectionMatrix),gt.setValue(I,"viewMatrix",E.matrixWorldInverse);let Vt=gt.map.cameraPosition;Vt!==void 0&&Vt.setValue(I,fe.setFromMatrixPosition(E.matrixWorld)),De.logarithmicDepthBuffer&&gt.setValue(I,"logDepthBufFC",2/(Math.log(E.far+1)/Math.LN2)),(H.isMeshPhongMaterial||H.isMeshToonMaterial||H.isMeshLambertMaterial||H.isMeshBasicMaterial||H.isMeshStandardMaterial||H.isShaderMaterial)&&gt.setValue(I,"isOrthographic",E.isOrthographicCamera===!0),M!==E&&(M=E,qt=!0,Es=!0)}if(O.isSkinnedMesh){gt.setOptional(I,O,"bindMatrix"),gt.setOptional(I,O,"bindMatrixInverse");let zt=O.skeleton;zt&&(zt.boneTexture===null&&zt.computeBoneTexture(),gt.setValue(I,"boneTexture",zt.boneTexture,ke))}O.isBatchedMesh&&(gt.setOptional(I,O,"batchingTexture"),gt.setValue(I,"batchingTexture",O._matricesTexture,ke),gt.setOptional(I,O,"batchingIdTexture"),gt.setValue(I,"batchingIdTexture",O._indirectTexture,ke),gt.setOptional(I,O,"batchingColorTexture"),O._colorsTexture!==null&&gt.setValue(I,"batchingColorTexture",O._colorsTexture,ke));let tn=G.morphAttributes;if((tn.position!==void 0||tn.normal!==void 0||tn.color!==void 0)&&te.update(O,G,Wt),(qt||Te.receiveShadow!==O.receiveShadow)&&(Te.receiveShadow=O.receiveShadow,gt.setValue(I,"receiveShadow",O.receiveShadow)),H.isMeshGouraudMaterial&&H.envMap!==null&&(en.envMap.value=ue,en.flipEnvMap.value=ue.isCubeTexture&&ue.isRenderTargetTexture===!1?-1:1),H.isMeshStandardMaterial&&H.envMap===null&&z.environment!==null&&(en.envMapIntensity.value=z.environmentIntensity),qt&&(gt.setValue(I,"toneMappingExposure",v.toneMappingExposure),Te.needsLights&&yf(en,Es),ee&&H.fog===!0&&$.refreshFogUniforms(en,ee),$.refreshMaterialUniforms(en,H,V,Y,p.state.transmissionRenderTarget[E.id]),bs.upload(I,mc(Te),en,ke)),H.isShaderMaterial&&H.uniformsNeedUpdate===!0&&(bs.upload(I,mc(Te),en,ke),H.uniformsNeedUpdate=!1),H.isSpriteMaterial&&gt.setValue(I,"center",O.center),gt.setValue(I,"modelViewMatrix",O.modelViewMatrix),gt.setValue(I,"normalMatrix",O.normalMatrix),gt.setValue(I,"modelMatrix",O.matrixWorld),H.isShaderMaterial||H.isRawShaderMaterial){let zt=H.uniformsGroups;for(let Vt=0,Lo=zt.length;Vt<Lo;Vt++){let mi=zt[Vt];ze.update(mi,Wt),ze.bind(mi,Wt)}}return Wt}function yf(E,z){E.ambientLightColor.needsUpdate=z,E.lightProbe.needsUpdate=z,E.directionalLights.needsUpdate=z,E.directionalLightShadows.needsUpdate=z,E.pointLights.needsUpdate=z,E.pointLightShadows.needsUpdate=z,E.spotLights.needsUpdate=z,E.spotLightShadows.needsUpdate=z,E.rectAreaLights.needsUpdate=z,E.hemisphereLights.needsUpdate=z}function _f(E){return E.isMeshLambertMaterial||E.isMeshToonMaterial||E.isMeshPhongMaterial||E.isMeshStandardMaterial||E.isShadowMaterial||E.isShaderMaterial&&E.lights===!0}this.getActiveCubeFace=function(){return A},this.getActiveMipmapLevel=function(){return R},this.getRenderTarget=function(){return P},this.setRenderTargetTextures=function(E,z,G){let H=be.get(E);H.__autoAllocateDepthBuffer=E.resolveDepthBuffer===!1,H.__autoAllocateDepthBuffer===!1&&(H.__useRenderToTexture=!1),be.get(E.texture).__webglTexture=z,be.get(E.depthTexture).__webglTexture=H.__autoAllocateDepthBuffer?void 0:G,H.__hasExternalTextures=!0},this.setRenderTargetFramebuffer=function(E,z){let G=be.get(E);G.__webglFramebuffer=z,G.__useDefaultFramebuffer=z===void 0};let Mf=I.createFramebuffer();this.setRenderTarget=function(E,z=0,G=0){P=E,A=z,R=G;let H=!0,O=null,ee=!1,ce=!1;if(E){let ue=be.get(E);if(ue.__useDefaultFramebuffer!==void 0)ge.bindFramebuffer(I.FRAMEBUFFER,null),H=!1;else if(ue.__webglFramebuffer===void 0)ke.setupRenderTarget(E);else if(ue.__hasExternalTextures)ke.rebindTextures(E,be.get(E.texture).__webglTexture,be.get(E.depthTexture).__webglTexture);else if(E.depthBuffer){let Se=E.depthTexture;if(ue.__boundDepthTexture!==Se){if(Se!==null&&be.has(Se)&&(E.width!==Se.image.width||E.height!==Se.image.height))throw new Error("WebGLRenderTarget: Attached DepthTexture is initialized to the incorrect size.");ke.setupDepthRenderbuffer(E)}}let Ce=E.texture;(Ce.isData3DTexture||Ce.isDataArrayTexture||Ce.isCompressedArrayTexture)&&(ce=!0);let Le=be.get(E).__webglFramebuffer;E.isWebGLCubeRenderTarget?(Array.isArray(Le[z])?O=Le[z][G]:O=Le[z],ee=!0):E.samples>0&&ke.useMultisampledRTT(E)===!1?O=be.get(E).__webglMultisampledFramebuffer:Array.isArray(Le)?O=Le[G]:O=Le,C.copy(E.viewport),U.copy(E.scissor),k=E.scissorTest}else C.copy(re).multiplyScalar(V).floor(),U.copy(Re).multiplyScalar(V).floor(),k=Xe;if(G!==0&&(O=Mf),ge.bindFramebuffer(I.FRAMEBUFFER,O)&&H&&ge.drawBuffers(E,O),ge.viewport(C),ge.scissor(U),ge.setScissorTest(k),ee){let ue=be.get(E.texture);I.framebufferTexture2D(I.FRAMEBUFFER,I.COLOR_ATTACHMENT0,I.TEXTURE_CUBE_MAP_POSITIVE_X+z,ue.__webglTexture,G)}else if(ce){let ue=z;for(let Ce=0;Ce<E.textures.length;Ce++){let Le=be.get(E.textures[Ce]);I.framebufferTextureLayer(I.FRAMEBUFFER,I.COLOR_ATTACHMENT0+Ce,Le.__webglTexture,G,ue)}}else if(E!==null&&G!==0){let ue=be.get(E.texture);I.framebufferTexture2D(I.FRAMEBUFFER,I.COLOR_ATTACHMENT0,I.TEXTURE_2D,ue.__webglTexture,G)}w=-1},this.readRenderTargetPixels=function(E,z,G,H,O,ee,ce,pe=0){if(!(E&&E.isWebGLRenderTarget)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let ue=be.get(E).__webglFramebuffer;if(E.isWebGLCubeRenderTarget&&ce!==void 0&&(ue=ue[ce]),ue){ge.bindFramebuffer(I.FRAMEBUFFER,ue);try{let Ce=E.textures[pe],Le=Ce.format,Se=Ce.type;if(!De.textureFormatReadable(Le)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(!De.textureTypeReadable(Se)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}z>=0&&z<=E.width-H&&G>=0&&G<=E.height-O&&(E.textures.length>1&&I.readBuffer(I.COLOR_ATTACHMENT0+pe),I.readPixels(z,G,H,O,Me.convert(Le),Me.convert(Se),ee))}finally{let Ce=P!==null?be.get(P).__webglFramebuffer:null;ge.bindFramebuffer(I.FRAMEBUFFER,Ce)}}},this.readRenderTargetPixelsAsync=async function(E,z,G,H,O,ee,ce,pe=0){if(!(E&&E.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let ue=be.get(E).__webglFramebuffer;if(E.isWebGLCubeRenderTarget&&ce!==void 0&&(ue=ue[ce]),ue)if(z>=0&&z<=E.width-H&&G>=0&&G<=E.height-O){ge.bindFramebuffer(I.FRAMEBUFFER,ue);let Ce=E.textures[pe],Le=Ce.format,Se=Ce.type;if(!De.textureFormatReadable(Le))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(!De.textureTypeReadable(Se))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");let qe=I.createBuffer();I.bindBuffer(I.PIXEL_PACK_BUFFER,qe),I.bufferData(I.PIXEL_PACK_BUFFER,ee.byteLength,I.STREAM_READ),E.textures.length>1&&I.readBuffer(I.COLOR_ATTACHMENT0+pe),I.readPixels(z,G,H,O,Me.convert(Le),Me.convert(Se),0);let nt=P!==null?be.get(P).__webglFramebuffer:null;ge.bindFramebuffer(I.FRAMEBUFFER,nt);let vt=I.fenceSync(I.SYNC_GPU_COMMANDS_COMPLETE,0);return I.flush(),await Bh(I,vt,4),I.bindBuffer(I.PIXEL_PACK_BUFFER,qe),I.getBufferSubData(I.PIXEL_PACK_BUFFER,0,ee),I.deleteBuffer(qe),I.deleteSync(vt),ee}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")},this.copyFramebufferToTexture=function(E,z=null,G=0){let H=Math.pow(2,-G),O=Math.floor(E.image.width*H),ee=Math.floor(E.image.height*H),ce=z!==null?z.x:0,pe=z!==null?z.y:0;ke.setTexture2D(E,0),I.copyTexSubImage2D(I.TEXTURE_2D,G,0,0,ce,pe,O,ee),ge.unbindTexture()};let wf=I.createFramebuffer(),Sf=I.createFramebuffer();this.copyTextureToTexture=function(E,z,G=null,H=null,O=0,ee=null){ee===null&&(O!==0?(ts("WebGLRenderer: copyTextureToTexture function signature has changed to support src and dst mipmap levels."),ee=O,O=0):ee=0);let ce,pe,ue,Ce,Le,Se,qe,nt,vt,lt=E.isCompressedTexture?E.mipmaps[ee]:E.image;if(G!==null)ce=G.max.x-G.min.x,pe=G.max.y-G.min.y,ue=G.isBox3?G.max.z-G.min.z:1,Ce=G.min.x,Le=G.min.y,Se=G.isBox3?G.min.z:0;else{let tn=Math.pow(2,-O);ce=Math.floor(lt.width*tn),pe=Math.floor(lt.height*tn),E.isDataArrayTexture?ue=lt.depth:E.isData3DTexture?ue=Math.floor(lt.depth*tn):ue=1,Ce=0,Le=0,Se=0}H!==null?(qe=H.x,nt=H.y,vt=H.z):(qe=0,nt=0,vt=0);let st=Me.convert(z.format),Te=Me.convert(z.type),mt;z.isData3DTexture?(ke.setTexture3D(z,0),mt=I.TEXTURE_3D):z.isDataArrayTexture||z.isCompressedArrayTexture?(ke.setTexture2DArray(z,0),mt=I.TEXTURE_2D_ARRAY):(ke.setTexture2D(z,0),mt=I.TEXTURE_2D),I.pixelStorei(I.UNPACK_FLIP_Y_WEBGL,z.flipY),I.pixelStorei(I.UNPACK_PREMULTIPLY_ALPHA_WEBGL,z.premultiplyAlpha),I.pixelStorei(I.UNPACK_ALIGNMENT,z.unpackAlignment);let Je=I.getParameter(I.UNPACK_ROW_LENGTH),Wt=I.getParameter(I.UNPACK_IMAGE_HEIGHT),Ni=I.getParameter(I.UNPACK_SKIP_PIXELS),qt=I.getParameter(I.UNPACK_SKIP_ROWS),Es=I.getParameter(I.UNPACK_SKIP_IMAGES);I.pixelStorei(I.UNPACK_ROW_LENGTH,lt.width),I.pixelStorei(I.UNPACK_IMAGE_HEIGHT,lt.height),I.pixelStorei(I.UNPACK_SKIP_PIXELS,Ce),I.pixelStorei(I.UNPACK_SKIP_ROWS,Le),I.pixelStorei(I.UNPACK_SKIP_IMAGES,Se);let gt=E.isDataArrayTexture||E.isData3DTexture,en=z.isDataArrayTexture||z.isData3DTexture;if(E.isDepthTexture){let tn=be.get(E),zt=be.get(z),Vt=be.get(tn.__renderTarget),Lo=be.get(zt.__renderTarget);ge.bindFramebuffer(I.READ_FRAMEBUFFER,Vt.__webglFramebuffer),ge.bindFramebuffer(I.DRAW_FRAMEBUFFER,Lo.__webglFramebuffer);for(let mi=0;mi<ue;mi++)gt&&(I.framebufferTextureLayer(I.READ_FRAMEBUFFER,I.COLOR_ATTACHMENT0,be.get(E).__webglTexture,O,Se+mi),I.framebufferTextureLayer(I.DRAW_FRAMEBUFFER,I.COLOR_ATTACHMENT0,be.get(z).__webglTexture,ee,vt+mi)),I.blitFramebuffer(Ce,Le,ce,pe,qe,nt,ce,pe,I.DEPTH_BUFFER_BIT,I.NEAREST);ge.bindFramebuffer(I.READ_FRAMEBUFFER,null),ge.bindFramebuffer(I.DRAW_FRAMEBUFFER,null)}else if(O!==0||E.isRenderTargetTexture||be.has(E)){let tn=be.get(E),zt=be.get(z);ge.bindFramebuffer(I.READ_FRAMEBUFFER,wf),ge.bindFramebuffer(I.DRAW_FRAMEBUFFER,Sf);for(let Vt=0;Vt<ue;Vt++)gt?I.framebufferTextureLayer(I.READ_FRAMEBUFFER,I.COLOR_ATTACHMENT0,tn.__webglTexture,O,Se+Vt):I.framebufferTexture2D(I.READ_FRAMEBUFFER,I.COLOR_ATTACHMENT0,I.TEXTURE_2D,tn.__webglTexture,O),en?I.framebufferTextureLayer(I.DRAW_FRAMEBUFFER,I.COLOR_ATTACHMENT0,zt.__webglTexture,ee,vt+Vt):I.framebufferTexture2D(I.DRAW_FRAMEBUFFER,I.COLOR_ATTACHMENT0,I.TEXTURE_2D,zt.__webglTexture,ee),O!==0?I.blitFramebuffer(Ce,Le,ce,pe,qe,nt,ce,pe,I.COLOR_BUFFER_BIT,I.NEAREST):en?I.copyTexSubImage3D(mt,ee,qe,nt,vt+Vt,Ce,Le,ce,pe):I.copyTexSubImage2D(mt,ee,qe,nt,Ce,Le,ce,pe);ge.bindFramebuffer(I.READ_FRAMEBUFFER,null),ge.bindFramebuffer(I.DRAW_FRAMEBUFFER,null)}else en?E.isDataTexture||E.isData3DTexture?I.texSubImage3D(mt,ee,qe,nt,vt,ce,pe,ue,st,Te,lt.data):z.isCompressedArrayTexture?I.compressedTexSubImage3D(mt,ee,qe,nt,vt,ce,pe,ue,st,lt.data):I.texSubImage3D(mt,ee,qe,nt,vt,ce,pe,ue,st,Te,lt):E.isDataTexture?I.texSubImage2D(I.TEXTURE_2D,ee,qe,nt,ce,pe,st,Te,lt.data):E.isCompressedTexture?I.compressedTexSubImage2D(I.TEXTURE_2D,ee,qe,nt,lt.width,lt.height,st,lt.data):I.texSubImage2D(I.TEXTURE_2D,ee,qe,nt,ce,pe,st,Te,lt);I.pixelStorei(I.UNPACK_ROW_LENGTH,Je),I.pixelStorei(I.UNPACK_IMAGE_HEIGHT,Wt),I.pixelStorei(I.UNPACK_SKIP_PIXELS,Ni),I.pixelStorei(I.UNPACK_SKIP_ROWS,qt),I.pixelStorei(I.UNPACK_SKIP_IMAGES,Es),ee===0&&z.generateMipmaps&&I.generateMipmap(mt),ge.unbindTexture()},this.initRenderTarget=function(E){be.get(E).__webglFramebuffer===void 0&&ke.setupRenderTarget(E)},this.initTexture=function(E){E.isCubeTexture?ke.setTextureCube(E,0):E.isData3DTexture?ke.setTexture3D(E,0):E.isDataArrayTexture||E.isCompressedArrayTexture?ke.setTexture2DArray(E,0):ke.setTexture2D(E,0),ge.unbindTexture()},this.resetState=function(){A=0,R=0,P=null,ge.reset(),le.reset()},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return dn}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(e){this._outputColorSpace=e;let t=this.getContext();t.drawingBufferColorSpace=Ke._getDrawingBufferColorSpace(e),t.unpackColorSpace=Ke._getUnpackColorSpace()}};Ee();Ae();Ee();Ae();var xs=class i extends Ye{constructor(e,t={}){super(e),this.isReflector=!0,this.type="Reflector",this.forceUpdate=!1,this.camera=new _t;let n=this,s=t.color!==void 0?new Ge(t.color):new Ge(8355711),r=t.textureWidth||512,a=t.textureHeight||512,o=t.clipBias||0,l=t.shader||i.ReflectorShader,c=t.multisample!==void 0?t.multisample:4,u=new sn,h=new L,f=new L,d=new L,g=new Oe,b=new L(0,0,-1),m=new rt,p=new L,_=new L,x=new rt,v=new Oe,S=this.camera,A=new rn(r,a,{samples:c,type:ui}),R=new at({name:l.name!==void 0?l.name:"unspecified",uniforms:mo.clone(l.uniforms),fragmentShader:l.fragmentShader,vertexShader:l.vertexShader});R.uniforms.tDiffuse.value=A.texture,R.uniforms.color.value=s,R.uniforms.textureMatrix.value=v,this.material=R,this.onBeforeRender=function(P,w,M){if(f.setFromMatrixPosition(n.matrixWorld),d.setFromMatrixPosition(M.matrixWorld),g.extractRotation(n.matrixWorld),h.set(0,0,1),h.applyMatrix4(g),p.subVectors(f,d),p.dot(h)>0===!0&&this.forceUpdate===!1)return;p.reflect(h).negate(),p.add(f),g.extractRotation(M.matrixWorld),b.set(0,0,-1),b.applyMatrix4(g),b.add(d),_.subVectors(f,b),_.reflect(h).negate(),_.add(f),S.position.copy(p),S.up.set(0,1,0),S.up.applyMatrix4(g),S.up.reflect(h),S.lookAt(_),S.far=M.far,S.updateMatrixWorld(),S.projectionMatrix.copy(M.projectionMatrix),v.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),v.multiply(S.projectionMatrix),v.multiply(S.matrixWorldInverse),v.multiply(n.matrixWorld),u.setFromNormalAndCoplanarPoint(h,f),u.applyMatrix4(S.matrixWorldInverse),m.set(u.normal.x,u.normal.y,u.normal.z,u.constant);let U=S.projectionMatrix;x.x=(Math.sign(m.x)+U.elements[8])/U.elements[0],x.y=(Math.sign(m.y)+U.elements[9])/U.elements[5],x.z=-1,x.w=(1+U.elements[10])/U.elements[14],m.multiplyScalar(2/m.dot(x)),U.elements[2]=m.x,U.elements[6]=m.y,U.elements[10]=m.z+1-o,U.elements[14]=m.w,n.visible=!1;let k=P.getRenderTarget(),N=P.xr.enabled,W=P.shadowMap.autoUpdate;P.xr.enabled=!1,P.shadowMap.autoUpdate=!1,P.setRenderTarget(A),P.state.buffers.depth.setMask(!0),P.autoClear===!1&&P.clear(),P.render(w,S),P.xr.enabled=N,P.shadowMap.autoUpdate=W,P.setRenderTarget(k);let D=M.viewport;D!==void 0&&P.state.viewport(D),n.visible=!0,this.forceUpdate=!1},this.getRenderTarget=function(){return A},this.dispose=function(){A.dispose(),n.material.dispose()}}};xs.ReflectorShader={name:"ReflectorShader",uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null}},vertexShader:`
		uniform mat4 textureMatrix;
		varying vec4 vUv;

		#include <common>
		#include <logdepthbuf_pars_vertex>

		void main() {

			vUv = textureMatrix * vec4( position, 1.0 );

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

			#include <logdepthbuf_vertex>

		}`,fragmentShader:`
		uniform vec3 color;
		uniform sampler2D tDiffuse;
		varying vec4 vUv;

		#include <logdepthbuf_pars_fragment>

		float blendOverlay( float base, float blend ) {

			return( base < 0.5 ? ( 2.0 * base * blend ) : ( 1.0 - 2.0 * ( 1.0 - base ) * ( 1.0 - blend ) ) );

		}

		vec3 blendOverlay( vec3 base, vec3 blend ) {

			return vec3( blendOverlay( base.r, blend.r ), blendOverlay( base.g, blend.g ), blendOverlay( base.b, blend.b ) );

		}

		void main() {

			#include <logdepthbuf_fragment>

			vec4 base = texture2DProj( tDiffuse, vUv );
			gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>

		}`};var ab=new Set(["APT3_HALL","APT4_HALL","APT3_BATH","APT4_BATH","APT4_BED2"]),ob={...xs.ReflectorShader,fragmentShader:"uniform sampler2D tDiffuse; varying vec4 vUv; void main(){vec3 c=texture2DProj(tDiffuse,vUv).rgb;gl_FragColor=vec4(c*vec3(.917,.941,.934)+.014,1.);}"},_u=new L(0,0,1);function lb(i){let e=Array.from({length:4},()=>new rt),t=new Oe,n=new Oe,s=new _t,r=i.onBeforeRender;i.onBeforeRender=function(a,o,l){let c=i.geometry;c.boundingBox||c.computeBoundingBox();let{min:u,max:h}=c.boundingBox;t.multiplyMatrices(l.projectionMatrix,l.matrixWorldInverse).multiply(i.matrixWorld);let f=1,d=-1,g=1,b=-1,m=(x,v)=>{f=Math.min(f,x),d=Math.max(d,x),g=Math.min(g,v),b=Math.max(b,v)};for(let x=0;x<4;x++){let v=e[x].set(x===1||x===2?h.x:u.x,x>1?h.y:u.y,0,1).applyMatrix4(t);v.w>=l.near&&m(v.x/v.w,v.y/v.w)}for(let x=0;x<4;x++){let v=e[x],S=e[(x+1)%4];if(v.w>=l.near==S.w>=l.near)continue;let A=(l.near-v.w)/(S.w-v.w);m((v.x+A*(S.x-v.x))/l.near,(v.y+A*(S.y-v.y))/l.near)}if(f=Math.max(-1,f),d=Math.min(1,d),g=Math.max(-1,g),b=Math.min(1,b),f>=d||g>=b)return;let p=2/Math.max(.24,d-f+.022),_=2/Math.max(.24,b-g+.022);n.set(p,0,0,p*(d+f)*.5,0,_,0,-_*(b+g)*.5,0,0,1,0,0,0,0,1),s.far=l.far,s.matrixWorld.copy(l.matrixWorld),s.projectionMatrix.multiplyMatrices(n,l.projectionMatrix),r.call(i,a,o,s)}}var cb=Dn.map((i,e)=>Sc(e,!0).map(t=>({door:t,closed:_r(t.code,t,0),open:_r(t.code,t,1)})));function hb(i,e,t,n,s,r){let a=t-i,o=n-e,l=s?cn.residential:cn.ground;for(let c of l){let[u,h,f,d]=c;if(i<u&&t<u||i>h&&t>h||e<f&&n<f||e>d&&n>d)continue;let g=a?(u-i)/a:-1/0,b=a?(h-i)/a:1/0,m=o?(f-e)/o:-1/0,p=o?(d-e)/o:1/0;if(Math.max(.001,Math.min(g,b),Math.min(m,p))<Math.min(.999,Math.max(g,b),Math.max(m,p)))return!1}for(let{door:c,open:u,closed:h}of cb[s]){let{pivot:f,code:d}=c,g=r?.[d]||0,[b,m]=g===0?h:g===1?u:_r(d,c,g),p=a*m-o*b;if(Math.abs(p)<1e-7)continue;let _=f[0]-i,x=f[1]-e,v=(_*m-x*b)/p;if(v<=.001||v>=.999)continue;let S=(_*o-x*a)/p;if(S>=0&&S<=1)return!1}return!0}function Mu(i,e,t,n){i.computeBoundingBox();let{min:s,max:r}=i.boundingBox;return{pane:i,center:e,norm:t,radius:n,width:r.x-s.x,height:r.y-s.y,at:new L}}var Mo=class{constructor(e,t){this.shapes=[],this.lift=new vn(.875,1.08),this.matrix=new Oe,this.frustum=new Rn,this.cone=new Rn,this.virtual=new L,this.across=new L,this.up=new L(0,1,0),this.bounds=new gn,this.sight=new L,this.box=new Ht,this.car=Mu(this.lift,new L(10.115,0,-9.817),_u,.71);let n=t?352:640;this.mesh=new xs(this.lift,{clipBias:.0016,textureWidth:n,textureHeight:n,multisample:t?0:2,shader:ob}),lb(this.mesh),this.mesh.getRenderTarget().texture.type=an,this.mesh.visible=!1,this.mesh.material.side=Ze,e.add(this.mesh)}add(e,t){if(!ab.has(t.layer))return;let n=e.attributes.position,s=e.attributes.data,r=e.index,a=[];for(let f=0;f<r.count;f+=3)if(s.getX(r.getX(f))===4)for(let d=0;d<3;d++)a.push(new L().fromBufferAttribute(n,r.getX(f+d)));if(!a.length)return;let o=new gn().setFromPoints(a),l=o.center,c=new L().subVectors(a[1],a[0]).cross(new L().subVectors(a[2],a[0])).normalize();if(c.length()<.95||Math.abs(c.y)>.05)return;let u=new Float32Array(a.length*3);a.forEach((f,d)=>{f.sub(l),u[d*3]=f.x*c.z-f.z*c.x,u[d*3+1]=f.y});let h=new ht;h.setAttribute("position",new je(u,3)),this.shapes.push(Mu(h,l,c,o.radius))}consider(e,t,n,s,r){let{norm:a,center:o,radius:l,pane:c,at:u,width:h,height:f}=s;u.copy(o),u.y=r;let d=this.sight.subVectors(e.position,u),g=d.dot(a);if(g<.022)return;let b=d.length(),m=h*f*g/(b*b*b);if(m<.001||m<=this.score)return;let p=Math.abs(a.z)*h*.5,_=Math.abs(a.x)*h*.5;if(this.box.min.set(u.x-p,u.y-f*.5,u.z-_),this.box.max.set(u.x+p,u.y+f*.5,u.z+_),!this.frustum.intersectsBox(this.box))return;let x=0,v=e.position.x,S=-e.position.z;for(let P=-2;P<=2;P++){let w=u.x+a.z*h*.243*P,M=-u.z+a.x*h*.243*P;if(c===this.lift&&S<8.2){let C=(8.11-S)/(M-S);if(Math.abs(v+(w-v)*C-10.115)>.49*(t.lift?.gap||0)+.026)continue}hb(v,S,w,M,n,t.doors)&&x++}let A=m*x*.2;if(A<=this.score)return;this.score=A,this.chosen=s,this.bounds.set(u,l);let R=this.mesh;this.normal=a,R.geometry=c,R.position.copy(u).addScaledVector(a,.003),R.quaternion.setFromUnitVectors(_u,a),R.visible=!0}frame(e){let{position:t}=this.mesh,n=this.normal,s=this.virtual,r=this.sight.subVectors(e.position,t),a=r.dot(n);s.copy(e.position).addScaledVector(n,-2*a);let{width:o,height:l}=this.chosen,c=this.cone.planes,u=this.across.set(n.z,0,-n.x),h=r.dot(u);for(let f=0;f<4;f++){let d=f<2?u:this.up,g=f%2?1:-1,b=(f<2?o:l)*.5+.01,m=c[f];m.normal.copy(n).multiplyScalar(b-g*(f<2?h:r.y)).addScaledVector(d,-g*a).normalize(),m.constant=-m.normal.dot(s)}c[4].setFromNormalAndCoplanarPoint(n,t),c[4].constant+=.012,c[5].normal.copy(n).negate(),c[5].constant=e.far+n.dot(s)}select(e,t,n){if(this.mesh.visible=!1,t.model)return;let{x:s,y:r,z:a,lift:o}=t,l=o?.height??Dn[0],c=a<3.6?0:a<6.5?1:a<9.4?2:3,u=s>9.44&&s<10.81&&r>8.2&&r<9.84,h=u||o?.gap>.001&&s>8.52&&s<13.91&&r>.1&&r<8.36&&Math.abs(a-l-1.6)<1.9,f=n&&c>0&&!u&&s>0&&s<14.11&&r>-.33&&r<11.64;if(!(!h&&!f)){if(this.score=0,this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(e.projectionMatrix,e.matrixWorldInverse)),h&&this.consider(e,t,c,this.car,l+1.575),f)for(let d of this.shapes)this.consider(e,t,c,d,d.center.y+Dn[c]-Dn[2]);this.mesh.visible&&this.frame(e)}}dispose(){this.mesh.dispose(),this.lift.dispose();for(let e of this.shapes)e.pane.dispose()}};Ee();Ae();var Yn=96,ys=new L,Ql=new L,ec=new L,wo=new L,ub=new Oe,Dt=new Ht,So=new wi,nc=new WeakMap;function wu(i){let e=i.index.array;if(e.length<=Yn)return;let t=i.attributes.position.array,n=new Float32Array(6*Math.ceil(e.length/Yn));for(let s=0,r=0;s<e.length;s+=Yn,r+=6){Dt.makeEmpty();let a=Math.min(s+Yn,e.length);for(let o=s;o<a;++o)Dt.expandByPoint(ys.fromArray(t,3*e[o]));Dt.min.toArray(n,r),Dt.max.toArray(n,r+3)}nc.set(i,n)}function Su(i,e,t){let n=i.geometry;if(i.userData.bounds&&!e.ray.intersectsBox(i.userData.bounds)||(So.copy(e.ray).applyMatrix4(ub.copy(i.matrixWorld).invert()),!So.intersectsBox(n.boundingBox)))return;let s=nc.get(n),r=n.index.array,a=i.material.side!==Ze,o=n.attributes.position.array;for(let l=0,c=0;l<r.length;l+=Yn,c+=6){if(s&&(Dt.min.fromArray(s,c),Dt.max.fromArray(s,c+3),!So.intersectsBox(Dt)))continue;let u=Math.min(l+Yn,r.length);for(let h=l;h<u;h+=3){if(ys.fromArray(o,3*r[h]),Ql.fromArray(o,3*r[h+1]),ec.fromArray(o,3*r[h+2]),!So.intersectTriangle(ys,Ql,ec,a,wo))continue;wo.applyMatrix4(i.matrixWorld);let f=wo.distanceTo(e.ray.origin);if(f<e.near||f>e.far)continue;let d=An.getNormal(ys,Ql,ec,new L);t.push({distance:f,object:i,point:wo.clone(),face:{normal:d}})}}}var Eu=new WeakMap;function fb(i){let e=[nc.get(i)];for(;e[e.length-1].length>24;){let t=e[e.length-1],n=new Float32Array(6*Math.ceil(t.length/24));for(let s=0,r=0;s<t.length;s+=24,r+=6){Dt.makeEmpty();for(let a=s;a<s+24&&a<t.length;a+=6)Dt.min.min(ys.fromArray(t,a)),Dt.max.max(ys.fromArray(t,a+3));Dt.min.toArray(n,r),Dt.max.toArray(n,r+3)}e.push(n)}return Eu.set(i,e),e}function tc(i,e,t,n,s,r){let a=i[e],o=Math.min(a.length/6,t+4);for(let l=n===1?t:o-1;l>=t&&l<o;l+=n){if(Dt.min.fromArray(a,l*6),Dt.max.fromArray(a,l*6+3),Dt.min.y+=s,Dt.max.y+=s,!r(Dt))continue;if(!e)return l;let c=tc(i,e-1,l*4,n,s,r);if(c!==-1)return c}return-1}function db(){this.geometry.setDrawRange(this.userData.startIndex,this.userData.indexCount)}function dr(i,e){let t=i.geometry,n=t.index.count;if(n<Yn*12)return;let s=i.userData;if(s.startIndex===void 0&&(i.onBeforeRender=db),s.startIndex=0,s.indexCount=n,!e)return;let r=Eu.get(t)||fb(t),a=r.length-1,o=i.parent.position.y,l=tc(r,a,0,1,o,e);if(l<0){i.visible=!1,s.indexCount=0;return}let c=tc(r,a,0,-1,o,e);s.startIndex=l*Yn,s.indexCount=Math.min(n,(c+1)*Yn)-s.startIndex}Ee();Ae();var Kn=(function(){var i="b9H79Tebbbe8Fv9Gbb9Gvuuuuueu9Giuuub9Geueu9Giuuueuikqbeeedddillviebeoweuec:W:Odkr;leDo9TW9T9VV95dbH9F9F939H79T9F9J9H229F9Jt9VV7bb8A9TW79O9V9Wt9F9KW9J9V9KW9wWVtW949c919M9MWVbeY9TW79O9V9Wt9F9KW9J9V9KW69U9KW949c919M9MWVbdE9TW79O9V9Wt9F9KW9J9V9KW69U9KW949tWG91W9U9JWbiL9TW79O9V9Wt9F9KW9J9V9KWS9P2tWV9p9JtblK9TW79O9V9Wt9F9KW9J9V9KWS9P2tWV9r919HtbvL9TW79O9V9Wt9F9KW9J9V9KWS9P2tWVT949Wbol79IV9Rbrq:S86qdbk;jYi5ud9:du8Jjjjjbcj;kb9Rgv8Kjjjjbc9:hodnalTmbcuhoaiRbbgrc;WeGc:Ge9hmbarcsGgwce0mbc9:hoalcufadcd4cbawEgDadfgrcKcaawEgqaraq0Egk6mbaicefhxcj;abad9Uc;WFbGcjdadca0EhmaialfgPar9Rgoadfhsavaoadz1jjjbgzceVhHcbhOdndninaeaO9nmeaPax9RaD6mdamaeaO9RaOamfgoae6EgAcsfglc9WGhCabaOad2fhXaAcethQaxaDfhiaOaeaoaeao6E9RhLalcl4cifcd4hKazcj;cbfaAfhYcbh8AazcjdfhEaHh3incbhodnawTmbaxa8Acd4fRbbhokaocFeGh5cbh8Eazcj;cbfhqinaih8Fdndndndna5a8Ecet4ciGgoc9:fPdebdkaPa8F9RaA6mrazcj;cbfa8EaA2fa8FaAz1jjjb8Aa8FaAfhixdkazcj;cbfa8EaA2fcbaAz:jjjjb8Aa8FhixekaPa8F9RaK6mva8FaKfhidnaCTmbaPai9RcK6mbaocdtc:q1jjbfcj1jjbawEhaczhrcbhlinargoc9Wfghaqfhrdndndndndndnaaa8Fahco4fRbbalcoG4ciGcdtfydbPDbedvivvvlvkar9cb83bbarcwf9cb83bbxlkarcbaiRbdai8Xbb9c:c:qj:bw9:9c:q;c1:I1e:d9c:b:c:e1z9:gg9cjjjjjz:dg8J9qE86bbaqaofgrcGfag9c8F1:NghcKtc8F91aicdfa8J9c8N1:Nfg8KRbbG86bbarcVfcba8KahcjeGcr4fghRbbag9cjjjjjl:dg8J9qE86bbarc7fcbaha8J9c8L1:NfghRbbag9cjjjjjd:dg8J9qE86bbarctfcbaha8J9c8K1:NfghRbbag9cjjjjje:dg8J9qE86bbarc91fcbaha8J9c8J1:NfghRbbag9cjjjj;ab:dg8J9qE86bbarc4fcbaha8J9cg1:NfghRbbag9cjjjja:dg8J9qE86bbarc93fcbaha8J9ch1:NfghRbbag9cjjjjz:dgg9qE86bbarc94fcbahag9ca1:NfghRbbai8Xbe9c:c:qj:bw9:9c:q;c1:I1e:d9c:b:c:e1z9:gg9cjjjjjz:dg8J9qE86bbarc95fag9c8F1:NgicKtc8F91aha8J9c8N1:NfghRbbG86bbarc96fcbahaicjeGcr4fgiRbbag9cjjjjjl:dg8J9qE86bbarc97fcbaia8J9c8L1:NfgiRbbag9cjjjjjd:dg8J9qE86bbarc98fcbaia8J9c8K1:NfgiRbbag9cjjjjje:dg8J9qE86bbarc99fcbaia8J9c8J1:NfgiRbbag9cjjjj;ab:dg8J9qE86bbarc9:fcbaia8J9cg1:NfgiRbbag9cjjjja:dg8J9qE86bbarcufcbaia8J9ch1:NfgiRbbag9cjjjjz:dgg9qE86bbaiag9ca1:NfhixikaraiRblaiRbbghco4g8Ka8KciSg8KE86bbaqaofgrcGfaiclfa8Kfg8KRbbahcl4ciGg8La8LciSg8LE86bbarcVfa8Ka8Lfg8KRbbahcd4ciGg8La8LciSg8LE86bbarc7fa8Ka8Lfg8KRbbahciGghahciSghE86bbarctfa8Kahfg8KRbbaiRbeghco4g8La8LciSg8LE86bbarc91fa8Ka8Lfg8KRbbahcl4ciGg8La8LciSg8LE86bbarc4fa8Ka8Lfg8KRbbahcd4ciGg8La8LciSg8LE86bbarc93fa8Ka8Lfg8KRbbahciGghahciSghE86bbarc94fa8Kahfg8KRbbaiRbdghco4g8La8LciSg8LE86bbarc95fa8Ka8Lfg8KRbbahcl4ciGg8La8LciSg8LE86bbarc96fa8Ka8Lfg8KRbbahcd4ciGg8La8LciSg8LE86bbarc97fa8Ka8Lfg8KRbbahciGghahciSghE86bbarc98fa8KahfghRbbaiRbigico4g8Ka8KciSg8KE86bbarc99faha8KfghRbbaicl4ciGg8Ka8KciSg8KE86bbarc9:faha8KfghRbbaicd4ciGg8Ka8KciSg8KE86bbarcufaha8KfgrRbbaiciGgiaiciSgiE86bbaraifhixdkaraiRbwaiRbbghcl4g8Ka8KcsSg8KE86bbaqaofgrcGfaicwfa8Kfg8KRbbahcsGghahcsSghE86bbarcVfa8KahfghRbbaiRbeg8Kcl4g8La8LcsSg8LE86bbarc7faha8LfghRbba8KcsGg8Ka8KcsSg8KE86bbarctfaha8KfghRbbaiRbdg8Kcl4g8La8LcsSg8LE86bbarc91faha8LfghRbba8KcsGg8Ka8KcsSg8KE86bbarc4faha8KfghRbbaiRbig8Kcl4g8La8LcsSg8LE86bbarc93faha8LfghRbba8KcsGg8Ka8KcsSg8KE86bbarc94faha8KfghRbbaiRblg8Kcl4g8La8LcsSg8LE86bbarc95faha8LfghRbba8KcsGg8Ka8KcsSg8KE86bbarc96faha8KfghRbbaiRbvg8Kcl4g8La8LcsSg8LE86bbarc97faha8LfghRbba8KcsGg8Ka8KcsSg8KE86bbarc98faha8KfghRbbaiRbog8Kcl4g8La8LcsSg8LE86bbarc99faha8LfghRbba8KcsGg8Ka8KcsSg8KE86bbarc9:faha8KfghRbbaiRbrgicl4g8Ka8KcsSg8KE86bbarcufaha8KfgrRbbaicsGgiaicsSgiE86bbaraifhixekarai8Pbb83bbarcwfaicwf8Pbb83bbaiczfhikdnaoaC9pmbalcdfhlaoczfhraPai9RcL0mekkaoaC6moaimexokaCmva8FTmvkaqaAfhqa8Ecefg8Ecl9hmbkdndndndnawTmbasa8Acd4fRbbgociGPlbedrbkaATmdaza8Afh8Fazcj;cbfhhcbh8EaEhaina8FRbbhraahocbhlinaoahalfRbbgqce4cbaqceG9R7arfgr86bbaoadfhoaAalcefgl9hmbkaacefhaa8Fcefh8FahaAfhha8Ecefg8Ecl9hmbxikkaATmeaza8Afhaazcj;cbfhhcbhoceh8EaYh8FinaEaofhlaa8Vbbhrcbhoinala8FaofRbbcwtahaofRbbgqVc;:FiGce4cbaqceG9R7arfgr87bbaladfhlaLaocefgofmbka8FaQfh8FcdhoaacdfhaahaQfhha8EceGhlcbh8EalmbxdkkaATmbcbaocl49Rh8Eaza8AfRbbhqcwhoa3hlinalRbbaotaqVhqalcefhlaocwfgoca9hmbkcbhhaEh8FaYhainazcj;cbfahfRbbhrcwhoaahlinalRbbaotarVhralaAfhlaocwfgoca9hmbkara8E93aq7hqcbhoa8Fhlinalaqao486bbalcefhlaocwfgoca9hmbka8Fadfh8FaacefhaahcefghaA9hmbkkaEclfhEa3clfh3a8Aclfg8Aad6mbkaXazcjdfaAad2z1jjjb8AazazcjdfaAcufad2fadz1jjjb8AaAaOfhOaihxaimbkc9:hoxdkcbc99aPax9RakSEhoxekc9:hokavcj;kbf8Kjjjjbaok:XseHu8Jjjjjbc;ae9Rgv8Kjjjjbc9:hodnaeci9UgrcHfal0mbcuhoaiRbbgwc;WeGc;Ge9hmbawcsGgDce0mbavc;abfcFecjez:jjjjb8AavcUf9cu83ibavc8Wf9cu83ibavcyf9cu83ibavcaf9cu83ibavcKf9cu83ibavczf9cu83ibav9cu83iwav9cu83ibaialfc9WfhqaicefgwarfhldnaeTmbcmcsaDceSEhkcbhxcbhmcbhrcbhicbhoindnalaq9nmbc9:hoxikdndnawRbbgDc;Ve0mbavc;abfaoaDcu7gPcl4fcsGcitfgsydlhzasydbhHdndnaDcsGgsak9pmbavaiaPfcsGcdtfydbaxasEhDaxasTgOfhxxekdndnascsSmbcehOasc987asamffcefhDxekalcefhDal8SbbgscFeGhPdndnascu9mmbaDhlxekalcvfhlaPcFbGhPcrhsdninaD8SbbgOcFbGastaPVhPaOcu9kmeaDcefhDascrfgsc8J9hmbxdkkaDcefhlkcehOaPce4cbaPceG9R7amfhDkaDhmkavc;abfaocitfgsaDBdbasazBdlavaicdtfaDBdbavc;abfaocefcsGcitfgsaHBdbasaDBdlaocdfhoaOaifhidnadcd9hmbabarcetfgsaH87ebasclfaD87ebascdfaz87ebxdkabarcdtfgsaHBdbascwfaDBdbasclfazBdbxekdnaDcpe0mbaxcefgOavaiaqaDcsGfRbbgscl49RcsGcdtfydbascz6gPEhDavaias9RcsGcdtfydbaOaPfgzascsGgOEhsaOThOdndnadcd9hmbabarcetfgHax87ebaHclfas87ebaHcdfaD87ebxekabarcdtfgHaxBdbaHcwfasBdbaHclfaDBdbkavaicdtfaxBdbavc;abfaocitfgHaDBdbaHaxBdlavaicefgicsGcdtfaDBdbavc;abfaocefcsGcitfgHasBdbaHaDBdlavaiaPfgicsGcdtfasBdbavc;abfaocdfcsGcitfgDaxBdbaDasBdlaocifhoaiaOfhiazaOfhxxekaxcbalRbbgHEgAaDc;:eSgDfhzaHcsGhCaHcl4hXdndnaHcs0mbazcefhOxekazhOavaiaX9RcsGcdtfydbhzkdndnaCmbaOcefhxxekaOhxavaiaH9RcsGcdtfydbhOkdndnaDTmbalcefhDxekalcdfhDal8SbegPcFeGhsdnaPcu9kmbalcofhAascFbGhscrhldninaD8SbbgPcFbGaltasVhsaPcu9kmeaDcefhDalcrfglc8J9hmbkaAhDxekaDcefhDkasce4cbasceG9R7amfgmhAkdndnaXcsSmbaDhsxekaDcefhsaD8SbbglcFeGhPdnalcu9kmbaDcvfhzaPcFbGhPcrhldninas8SbbgDcFbGaltaPVhPaDcu9kmeascefhsalcrfglc8J9hmbkazhsxekascefhskaPce4cbaPceG9R7amfgmhzkdndnaCcsSmbashlxekascefhlas8SbbgDcFeGhPdnaDcu9kmbascvfhOaPcFbGhPcrhDdninal8SbbgscFbGaDtaPVhPascu9kmealcefhlaDcrfgDc8J9hmbkaOhlxekalcefhlkaPce4cbaPceG9R7amfgmhOkdndnadcd9hmbabarcetfgDaA87ebaDclfaO87ebaDcdfaz87ebxekabarcdtfgDaABdbaDcwfaOBdbaDclfazBdbkavc;abfaocitfgDazBdbaDaABdlavaicdtfaABdbavc;abfaocefcsGcitfgDaOBdbaDazBdlavaicefgicsGcdtfazBdbavc;abfaocdfcsGcitfgDaABdbaDaOBdlavaiaHcz6aXcsSVfgicsGcdtfaOBdbaiaCTaCcsSVfhiaocifhokawcefhwaocsGhoaicsGhiarcifgrae6mbkkcbc99alaqSEhokavc;aef8Kjjjjbaok:clevu8Jjjjjbcz9Rhvdnaecvfal9nmbc9:skdnaiRbbc;:eGc;qeSmbcuskav9cb83iwaicefhoaialfc98fhrdnaeTmbdnadcdSmbcbhwindnaoar6mbc9:skaocefhlao8SbbgicFeGhddndnaicu9mmbalhoxekaocvfhoadcFbGhdcrhidninal8SbbgDcFbGaitadVhdaDcu9kmealcefhlaicrfgic8J9hmbxdkkalcefhokabawcdtfadc8Etc8F91adcd47avcwfadceGcdtVglydbfgiBdbalaiBdbawcefgwae9hmbxdkkcbhwindnaoar6mbc9:skaocefhlao8SbbgicFeGhddndnaicu9mmbalhoxekaocvfhoadcFbGhdcrhidninal8SbbgDcFbGaitadVhdaDcu9kmealcefhlaicrfgic8J9hmbxdkkalcefhokabawcetfadc8Etc8F91adcd47avcwfadceGcdtVglydbfgi87ebalaiBdbawcefgwae9hmbkkcbc99aoarSEk:Lvoeue99dud99eud99dndnadcl9hmbaeTmeindndnabcdfgd8Sbb:Yab8Sbbgi:Ygl:l:tabcefgv8Sbbgo:Ygr:l:tgwJbb;:9cawawNJbbbbawawJbbbb9GgDEgq:mgkaqaicb9iEalMgwawNakaqaocb9iEarMgqaqNMM:r:vglNJbbbZJbbb:;aDEMgr:lJbbb9p9DTmbar:Ohixekcjjjj94hikadai86bbdndnaqalNJbbbZJbbb:;aqJbbbb9GEMgq:lJbbb9p9DTmbaq:Ohdxekcjjjj94hdkavad86bbdndnawalNJbbbZJbbb:;awJbbbb9GEMgw:lJbbb9p9DTmbaw:Ohdxekcjjjj94hdkabad86bbabclfhbaecufgembxdkkaeTmbindndnabclfgd8Ueb:Yab8Uebgi:Ygl:l:tabcdfgv8Uebgo:Ygr:l:tgwJb;:FSawawNJbbbbawawJbbbb9GgDEgq:mgkaqaicb9iEalMgwawNakaqaocb9iEarMgqaqNMM:r:vglNJbbbZJbbb:;aDEMgr:lJbbb9p9DTmbar:Ohixekcjjjj94hikadai87ebdndnaqalNJbbbZJbbb:;aqJbbbb9GEMgq:lJbbb9p9DTmbaq:Ohdxekcjjjj94hdkavad87ebdndnawalNJbbbZJbbb:;awJbbbb9GEMgw:lJbbb9p9DTmbaw:Ohdxekcjjjj94hdkabad87ebabcwfhbaecufgembkkk;oiliui99iue99dnaeTmbcbhiabhlindndnJ;Zl81Zalcof8UebgvciV:Y:vgoal8Ueb:YNgrJb;:FSNJbbbZJbbb:;arJbbbb9GEMgw:lJbbb9p9DTmbaw:OhDxekcjjjj94hDkalclf8Uebhqalcdf8UebhkabaiavcefciGfcetfaD87ebdndnaoak:YNgwJb;:FSNJbbbZJbbb:;awJbbbb9GEMgx:lJbbb9p9DTmbax:OhDxekcjjjj94hDkabaiavciGfgkcd7cetfaD87ebdndnaoaq:YNgoJb;:FSNJbbbZJbbb:;aoJbbbb9GEMgx:lJbbb9p9DTmbax:OhDxekcjjjj94hDkabaiavcufciGfcetfaD87ebdndnJbbjZararN:tawawN:taoaoN:tgrJbbbbarJbbbb9GE:rJb;:FSNJbbbZMgr:lJbbb9p9DTmbar:Ohvxekcjjjj94hvkabakcetfav87ebalcwfhlaiclfhiaecufgembkkk9mbdnadcd4ae2gdTmbinababydbgecwtcw91:Yaece91cjjj98Gcjjj;8if::NUdbabclfhbadcufgdmbkkk9teiucbcbyd:K1jjbgeabcifc98GfgbBd:K1jjbdndnabZbcztgd9nmbcuhiabad9RcFFifcz4nbcuSmekaehikaik;teeeudndnaeabVciGTmbabhixekdndnadcz9pmbabhixekabhiinaiaeydbBdbaiaeydlBdlaiaeydwBdwaiaeydxBdxaeczfheaiczfhiadc9Wfgdcs0mbkkadcl6mbinaiaeydbBdbaeclfheaiclfhiadc98fgdci0mbkkdnadTmbinaiaeRbb86bbaicefhiaecefheadcufgdmbkkabk:3eedudndnabciGTmbabhixekaecFeGc:b:c:ew2hldndnadcz9pmbabhixekabhiinaialBdxaialBdwaialBdlaialBdbaiczfhiadc9Wfgdcs0mbkkadcl6mbinaialBdbaiclfhiadc98fgdci0mbkkdnadTmbinaiae86bbaicefhiadcufgdmbkkabkk81dbcjwk8Kbbbbdbbblbbbwbbbbbbbebbbdbbblbbbwbbbbc:Kwkl8WNbb",e="b9H79TebbbeKl9Gbb9Gvuuuuueu9Giuuub9Geueuikqbbebeedddilve9Weeeviebeoweuec:q:6dkr;leDo9TW9T9VV95dbH9F9F939H79T9F9J9H229F9Jt9VV7bb8A9TW79O9V9Wt9F9KW9J9V9KW9wWVtW949c919M9MWVbdY9TW79O9V9Wt9F9KW9J9V9KW69U9KW949c919M9MWVblE9TW79O9V9Wt9F9KW9J9V9KW69U9KW949tWG91W9U9JWbvL9TW79O9V9Wt9F9KW9J9V9KWS9P2tWV9p9JtboK9TW79O9V9Wt9F9KW9J9V9KWS9P2tWV9r919HtbrL9TW79O9V9Wt9F9KW9J9V9KWS9P2tWVT949Wbwl79IV9RbDq;G9Mqlbzik9:evu8Jjjjjbcz9Rhbcbheincbhdcbhiinabcwfadfaicjuaead4ceGglE86bbaialfhiadcefgdcw9hmbkaec:q:yjjbfai86bbaecitc:q1jjbfab8Piw83ibaecefgecjd9hmbkk:183lYud97dur978Jjjjjbcj;kb9Rgv8Kjjjjbc9:hodnalTmbcuhoaiRbbgrc;WeGc:Ge9hmbarcsGgwce0mbc9:hoalcufadcd4cbawEgDadfgrcKcaawEgqaraq0Egk6mbaicefhxavaialfgmar9Rgoad;8qbbcj;abad9Uc;WFbGcjdadca0EhPdndndnadTmbaoadfhscbhzinaeaz9nmdamax9RaD6miabazad2fhHaxaDfhOaPaeaz9RazaPfae6EgAcsfgocl4cifcd4hCavcj;cbfaoc9WGgXcetfhQavcj;cbfaXci2fhLavcj;cbfaXfhKcbhYaoc;ab6h8AincbhodnawTmbaxaYcd4fRbbhokaocFeGhEcbh3avcj;cbfh5indndndndnaEa3cet4ciGgoc9:fPdebdkamaO9RaX6mwavcj;cbfa3aX2faOaX;8qbbaOaAfhOxdkavcj;cbfa3aX2fcbaX;8kbxekamaO9RaC6moaoclVcbawEhraOaCfhocbhidna8Ambamao9Rc;Gb6mbcbhlina5alfhidndndndndndnaOalco4fRbbgqciGarfPDbedibledibkaipxbbbbbbbbbbbbbbbbpklbxlkaiaopbblaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLg8Ecdp:mea8EpmbzeHdOiAlCvXoQrLpxiiiiiiiiiiiiiiiip9og8Fpxiiiiiiiiiiiiiiiip8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaaaoclffahc:q:yjjbfRbbfhoxikaiaopbbwaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLpxssssssssssssssssp9og8Fpxssssssssssssssssp8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaaaocwffahc:q:yjjbfRbbfhoxdkaiaopbbbpklbaoczfhoxekaiaopbbdaoRbbgacitc:q1jjbfpbibaac:q:yjjbfRbbgapsaoRbeghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPpklbaaaocdffahc:q:yjjbfRbbfhokdndndndndndnaqcd4ciGarfPDbedibledibkaiczfpxbbbbbbbbbbbbbbbbpklbxlkaiczfaopbblaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLg8Ecdp:mea8EpmbzeHdOiAlCvXoQrLpxiiiiiiiiiiiiiiiip9og8Fpxiiiiiiiiiiiiiiiip8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaaaoclffahc:q:yjjbfRbbfhoxikaiczfaopbbwaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLpxssssssssssssssssp9og8Fpxssssssssssssssssp8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaaaocwffahc:q:yjjbfRbbfhoxdkaiczfaopbbbpklbaoczfhoxekaiczfaopbbdaoRbbgacitc:q1jjbfpbibaac:q:yjjbfRbbgapsaoRbeghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPpklbaaaocdffahc:q:yjjbfRbbfhokdndndndndndnaqcl4ciGarfPDbedibledibkaicafpxbbbbbbbbbbbbbbbbpklbxlkaicafaopbblaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLg8Ecdp:mea8EpmbzeHdOiAlCvXoQrLpxiiiiiiiiiiiiiiiip9og8Fpxiiiiiiiiiiiiiiiip8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaaaoclffahc:q:yjjbfRbbfhoxikaicafaopbbwaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLpxssssssssssssssssp9og8Fpxssssssssssssssssp8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaaaocwffahc:q:yjjbfRbbfhoxdkaicafaopbbbpklbaoczfhoxekaicafaopbbdaoRbbgacitc:q1jjbfpbibaac:q:yjjbfRbbgapsaoRbeghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPpklbaaaocdffahc:q:yjjbfRbbfhokdndndndndndnaqco4arfPDbedibledibkaic8Wfpxbbbbbbbbbbbbbbbbpklbxlkaic8Wfaopbblaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLg8Ecdp:mea8EpmbzeHdOiAlCvXoQrLpxiiiiiiiiiiiiiiiip9og8Fpxiiiiiiiiiiiiiiiip8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngicitc:q1jjbfpbibaic:q:yjjbfRbbgipsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Ngqcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaiaoclffaqc:q:yjjbfRbbfhoxikaic8Wfaopbbwaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLpxssssssssssssssssp9og8Fpxssssssssssssssssp8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngicitc:q1jjbfpbibaic:q:yjjbfRbbgipsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Ngqcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spklbaiaocwffaqc:q:yjjbfRbbfhoxdkaic8Wfaopbbbpklbaoczfhoxekaic8WfaopbbdaoRbbgicitc:q1jjbfpbibaic:q:yjjbfRbbgipsaoRbegqcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPpklbaiaocdffaqc:q:yjjbfRbbfhokalc;abfhialcjefaX0meaihlamao9Rc;Fb0mbkkdnaiaX9pmbaici4hlinamao9RcK6mwa5aifhqdndndndndndnaOaico4fRbbalcoG4ciGarfPDbedibledibkaqpxbbbbbbbbbbbbbbbbpkbbxlkaqaopbblaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLg8Ecdp:mea8EpmbzeHdOiAlCvXoQrLpxiiiiiiiiiiiiiiiip9og8Fpxiiiiiiiiiiiiiiiip8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spkbbaaaoclffahc:q:yjjbfRbbfhoxikaqaopbbwaopbbbg8Eclp:mea8EpmbzeHdOiAlCvXoQrLpxssssssssssssssssp9og8Fpxssssssssssssssssp8Jg8Ep5b9cjF;8;4;W;G;ab9:9cU1:Ngacitc:q1jjbfpbibaac:q:yjjbfRbbgapsa8Ep5e9cjF;8;4;W;G;ab9:9cU1:Nghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPa8Fa8Ep9spkbbaaaocwffahc:q:yjjbfRbbfhoxdkaqaopbbbpkbbaoczfhoxekaqaopbbdaoRbbgacitc:q1jjbfpbibaac:q:yjjbfRbbgapsaoRbeghcitc:q1jjbfpbibp9UpmbedilvorzHOACXQLpPpkbbaaaocdffahc:q:yjjbfRbbfhokalcdfhlaiczfgiaX6mbkkaohOaoTmoka5aXfh5a3cefg3cl9hmbkdndndndnawTmbasaYcd4fRbbglciGPlbedwbkaXTmdavcjdfaYfhlavaYfpbdbhgcbhoinalavcj;cbfaofpblbg8JaKaofpblbg8KpmbzeHdOiAlCvXoQrLg8LaQaofpblbg8MaLaofpblbg8NpmbzeHdOiAlCvXoQrLgypmbezHdiOAlvCXorQLg8Ecep9Ta8Epxeeeeeeeeeeeeeeeeg8Fp9op9Hp9rg8Eagp9Uggp9Abbbaladfglaga8Ea8Epmlvorlvorlvorlvorp9Uggp9Abbbaladfglaga8Ea8EpmwDqkwDqkwDqkwDqkp9Uggp9Abbbaladfglaga8Ea8EpmxmPsxmPsxmPsxmPsp9Uggp9Abbbaladfglaga8LaypmwDKYqk8AExm35Ps8E8Fg8Ecep9Ta8Ea8Fp9op9Hp9rg8Ep9Uggp9Abbbaladfglaga8Ea8Epmlvorlvorlvorlvorp9Uggp9Abbbaladfglaga8Ea8EpmwDqkwDqkwDqkwDqkp9Uggp9Abbbaladfglaga8Ea8EpmxmPsxmPsxmPsxmPsp9Uggp9Abbbaladfglaga8Ja8KpmwKDYq8AkEx3m5P8Es8Fg8Ja8Ma8NpmwKDYq8AkEx3m5P8Es8Fg8KpmbezHdiOAlvCXorQLg8Ecep9Ta8Ea8Fp9op9Hp9rg8Ep9Uggp9Abbbaladfglaga8Ea8Epmlvorlvorlvorlvorp9Uggp9Abbbaladfglaga8Ea8EpmwDqkwDqkwDqkwDqkp9Uggp9Abbbaladfglaga8Ea8EpmxmPsxmPsxmPsxmPsp9Uggp9Abbbaladfglaga8Ja8KpmwDKYqk8AExm35Ps8E8Fg8Ecep9Ta8Ea8Fp9op9Hp9rg8Ep9Ug8Fp9Abbbaladfgla8Fa8Ea8Epmlvorlvorlvorlvorp9Ug8Fp9Abbbaladfgla8Fa8Ea8EpmwDqkwDqkwDqkwDqkp9Ug8Fp9Abbbaladfgla8Fa8Ea8EpmxmPsxmPsxmPsxmPsp9Uggp9AbbbaladfhlaoczfgoaX6mbxikkaXTmeavcjdfaYfhlavaYfpbdbhgcbhoinalavcj;cbfaofpblbg8JaKaofpblbg8KpmbzeHdOiAlCvXoQrLg8LaQaofpblbg8MaLaofpblbg8NpmbzeHdOiAlCvXoQrLgypmbezHdiOAlvCXorQLg8Ecep:nea8Epxebebebebebebebebg8Fp9op:bep9rg8Eagp:oeggp9Abbbaladfglaga8Ea8Epmlvorlvorlvorlvorp:oeggp9Abbbaladfglaga8Ea8EpmwDqkwDqkwDqkwDqkp:oeggp9Abbbaladfglaga8Ea8EpmxmPsxmPsxmPsxmPsp:oeggp9Abbbaladfglaga8LaypmwDKYqk8AExm35Ps8E8Fg8Ecep:nea8Ea8Fp9op:bep9rg8Ep:oeggp9Abbbaladfglaga8Ea8Epmlvorlvorlvorlvorp:oeggp9Abbbaladfglaga8Ea8EpmwDqkwDqkwDqkwDqkp:oeggp9Abbbaladfglaga8Ea8EpmxmPsxmPsxmPsxmPsp:oeggp9Abbbaladfglaga8Ja8KpmwKDYq8AkEx3m5P8Es8Fg8Ja8Ma8NpmwKDYq8AkEx3m5P8Es8Fg8KpmbezHdiOAlvCXorQLg8Ecep:nea8Ea8Fp9op:bep9rg8Ep:oeggp9Abbbaladfglaga8Ea8Epmlvorlvorlvorlvorp:oeggp9Abbbaladfglaga8Ea8EpmwDqkwDqkwDqkwDqkp:oeggp9Abbbaladfglaga8Ea8EpmxmPsxmPsxmPsxmPsp:oeggp9Abbbaladfglaga8Ja8KpmwDKYqk8AExm35Ps8E8Fg8Ecep:nea8Ea8Fp9op:bep9rg8Ep:oeg8Fp9Abbbaladfgla8Fa8Ea8Epmlvorlvorlvorlvorp:oeg8Fp9Abbbaladfgla8Fa8Ea8EpmwDqkwDqkwDqkwDqkp:oeg8Fp9Abbbaladfgla8Fa8Ea8EpmxmPsxmPsxmPsxmPsp:oeggp9AbbbaladfhlaoczfgoaX6mbxdkkaXTmbcbhocbalcl4gl9Rc8FGhiavcjdfaYfhravaYfpbdbh8Finaravcj;cbfaofpblbggaKaofpblbg8JpmbzeHdOiAlCvXoQrLg8KaQaofpblbg8LaLaofpblbg8MpmbzeHdOiAlCvXoQrLg8NpmbezHdiOAlvCXorQLg8Eaip:Rea8Ealp:Sep9qg8Ea8Fp9rg8Fp9Abbbaradfgra8Fa8Ea8Epmlvorlvorlvorlvorp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmwDqkwDqkwDqkwDqkp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmxmPsxmPsxmPsxmPsp9rg8Fp9Abbbaradfgra8Fa8Ka8NpmwDKYqk8AExm35Ps8E8Fg8Eaip:Rea8Ealp:Sep9qg8Ep9rg8Fp9Abbbaradfgra8Fa8Ea8Epmlvorlvorlvorlvorp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmwDqkwDqkwDqkwDqkp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmxmPsxmPsxmPsxmPsp9rg8Fp9Abbbaradfgra8Faga8JpmwKDYq8AkEx3m5P8Es8Fgga8La8MpmwKDYq8AkEx3m5P8Es8Fg8JpmbezHdiOAlvCXorQLg8Eaip:Rea8Ealp:Sep9qg8Ep9rg8Fp9Abbbaradfgra8Fa8Ea8Epmlvorlvorlvorlvorp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmwDqkwDqkwDqkwDqkp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmxmPsxmPsxmPsxmPsp9rg8Fp9Abbbaradfgra8Faga8JpmwDKYqk8AExm35Ps8E8Fg8Eaip:Rea8Ealp:Sep9qg8Ep9rg8Fp9Abbbaradfgra8Fa8Ea8Epmlvorlvorlvorlvorp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmwDqkwDqkwDqkwDqkp9rg8Fp9Abbbaradfgra8Fa8Ea8EpmxmPsxmPsxmPsxmPsp9rg8Fp9AbbbaradfhraoczfgoaX6mbkkaYclfgYad6mbkaHavcjdfaAad2;8qbbavavcjdfaAcufad2fad;8qbbaAazfhzc9:hoaOhxaOmbxlkkaeTmbaDalfhrcbhocuhlinaralaD9RglfaD6mdaPaeao9RaoaPfae6Eaofgoae6mbkaial9Rhxkcbc99amax9RakSEhoxekc9:hokavcj;kbf8Kjjjjbaokwbz:bjjjbk:TseHu8Jjjjjbc;ae9Rgv8Kjjjjbc9:hodnaeci9UgrcHfal0mbcuhoaiRbbgwc;WeGc;Ge9hmbawcsGgDce0mbavc;abfcFecje;8kbavcUf9cu83ibavc8Wf9cu83ibavcyf9cu83ibavcaf9cu83ibavcKf9cu83ibavczf9cu83ibav9cu83iwav9cu83ibaialfc9WfhqaicefgwarfhldnaeTmbcmcsaDceSEhkcbhxcbhmcbhrcbhicbhoindnalaq9nmbc9:hoxikdndnawRbbgDc;Ve0mbavc;abfaoaDcu7gPcl4fcsGcitfgsydlhzasydbhHdndnaDcsGgsak9pmbavaiaPfcsGcdtfydbaxasEhDaxasTgOfhxxekdndnascsSmbcehOasc987asamffcefhDxekalcefhDal8SbbgscFeGhPdndnascu9mmbaDhlxekalcvfhlaPcFbGhPcrhsdninaD8SbbgOcFbGastaPVhPaOcu9kmeaDcefhDascrfgsc8J9hmbxdkkaDcefhlkcehOaPce4cbaPceG9R7amfhDkaDhmkavc;abfaocitfgsaDBdbasazBdlavaicdtfaDBdbavc;abfaocefcsGcitfgsaHBdbasaDBdlaocdfhoaOaifhidnadcd9hmbabarcetfgsaH87ebasclfaD87ebascdfaz87ebxdkabarcdtfgsaHBdbascwfaDBdbasclfazBdbxekdnaDcpe0mbaxcefgOavaiaqaDcsGfRbbgscl49RcsGcdtfydbascz6gPEhDavaias9RcsGcdtfydbaOaPfgzascsGgOEhsaOThOdndnadcd9hmbabarcetfgHax87ebaHclfas87ebaHcdfaD87ebxekabarcdtfgHaxBdbaHcwfasBdbaHclfaDBdbkavaicdtfaxBdbavc;abfaocitfgHaDBdbaHaxBdlavaicefgicsGcdtfaDBdbavc;abfaocefcsGcitfgHasBdbaHaDBdlavaiaPfgicsGcdtfasBdbavc;abfaocdfcsGcitfgDaxBdbaDasBdlaocifhoaiaOfhiazaOfhxxekaxcbalRbbgHEgAaDc;:eSgDfhzaHcsGhCaHcl4hXdndnaHcs0mbazcefhOxekazhOavaiaX9RcsGcdtfydbhzkdndnaCmbaOcefhxxekaOhxavaiaH9RcsGcdtfydbhOkdndnaDTmbalcefhDxekalcdfhDal8SbegPcFeGhsdnaPcu9kmbalcofhAascFbGhscrhldninaD8SbbgPcFbGaltasVhsaPcu9kmeaDcefhDalcrfglc8J9hmbkaAhDxekaDcefhDkasce4cbasceG9R7amfgmhAkdndnaXcsSmbaDhsxekaDcefhsaD8SbbglcFeGhPdnalcu9kmbaDcvfhzaPcFbGhPcrhldninas8SbbgDcFbGaltaPVhPaDcu9kmeascefhsalcrfglc8J9hmbkazhsxekascefhskaPce4cbaPceG9R7amfgmhzkdndnaCcsSmbashlxekascefhlas8SbbgDcFeGhPdnaDcu9kmbascvfhOaPcFbGhPcrhDdninal8SbbgscFbGaDtaPVhPascu9kmealcefhlaDcrfgDc8J9hmbkaOhlxekalcefhlkaPce4cbaPceG9R7amfgmhOkdndnadcd9hmbabarcetfgDaA87ebaDclfaO87ebaDcdfaz87ebxekabarcdtfgDaABdbaDcwfaOBdbaDclfazBdbkavc;abfaocitfgDazBdbaDaABdlavaicdtfaABdbavc;abfaocefcsGcitfgDaOBdbaDazBdlavaicefgicsGcdtfazBdbavc;abfaocdfcsGcitfgDaABdbaDaOBdlavaiaHcz6aXcsSVfgicsGcdtfaOBdbaiaCTaCcsSVfhiaocifhokawcefhwaocsGhoaicsGhiarcifgrae6mbkkcbc99alaqSEhokavc;aef8Kjjjjbaok:clevu8Jjjjjbcz9Rhvdnaecvfal9nmbc9:skdnaiRbbc;:eGc;qeSmbcuskav9cb83iwaicefhoaialfc98fhrdnaeTmbdnadcdSmbcbhwindnaoar6mbc9:skaocefhlao8SbbgicFeGhddndnaicu9mmbalhoxekaocvfhoadcFbGhdcrhidninal8SbbgDcFbGaitadVhdaDcu9kmealcefhlaicrfgic8J9hmbxdkkalcefhokabawcdtfadc8Etc8F91adcd47avcwfadceGcdtVglydbfgiBdbalaiBdbawcefgwae9hmbxdkkcbhwindnaoar6mbc9:skaocefhlao8SbbgicFeGhddndnaicu9mmbalhoxekaocvfhoadcFbGhdcrhidninal8SbbgDcFbGaitadVhdaDcu9kmealcefhlaicrfgic8J9hmbxdkkalcefhokabawcetfadc8Etc8F91adcd47avcwfadceGcdtVglydbfgi87ebalaiBdbawcefgwae9hmbkkcbc99aoarSEk:SPliuo97eue978Jjjjjbca9Rhiaec98Ghldndnadcl9hmbdnalTmbcbhvabhdinadadpbbbgocKp:RecKp:Sep;6egraocwp:RecKp:Sep;6earp;Geaoczp:RecKp:Sep;6egwp;Gep;Kep;LegDpxbbbbbbbbbbbbbbbbp:2egqarpxbbbjbbbjbbbjbbbjgkp9op9rp;Kegrpxbb;:9cbb;:9cbb;:9cbb;:9cararp;MeaDaDp;Meawaqawakp9op9rp;Kegrarp;Mep;Kep;Kep;Jep;Negwp;Mepxbbn0bbn0bbn0bbn0gqp;KepxFbbbFbbbFbbbFbbbp9oaopxbbbFbbbFbbbFbbbFp9op9qarawp;Meaqp;Kecwp:RepxbFbbbFbbbFbbbFbbp9op9qaDawp;Meaqp;Keczp:RepxbbFbbbFbbbFbbbFbp9op9qpkbbadczfhdavclfgval6mbkkalaeSmeaipxbbbbbbbbbbbbbbbbgqpklbaiabalcdtfgdaeciGglcdtgv;8qbbdnalTmbaiaipblbgocKp:RecKp:Sep;6egraocwp:RecKp:Sep;6earp;Geaoczp:RecKp:Sep;6egwp;Gep;Kep;LegDaqp:2egqarpxbbbjbbbjbbbjbbbjgkp9op9rp;Kegrpxbb;:9cbb;:9cbb;:9cbb;:9cararp;MeaDaDp;Meawaqawakp9op9rp;Kegrarp;Mep;Kep;Kep;Jep;Negwp;Mepxbbn0bbn0bbn0bbn0gqp;KepxFbbbFbbbFbbbFbbbp9oaopxbbbFbbbFbbbFbbbFp9op9qarawp;Meaqp;Kecwp:RepxbFbbbFbbbFbbbFbbp9op9qaDawp;Meaqp;Keczp:RepxbbFbbbFbbbFbbbFbp9op9qpklbkadaiav;8qbbskdnalTmbcbhvabhdinadczfgxaxpbbbgopxbbbbbbFFbbbbbbFFgkp9oadpbbbgDaopmbediwDqkzHOAKY8AEgwczp:Reczp:Sep;6egraDaopmlvorxmPsCXQL358E8FpxFubbFubbFubbFubbp9op;7eawczp:Sep;6egwp;Gearp;Gep;Kep;Legopxbbbbbbbbbbbbbbbbp:2egqarpxbbbjbbbjbbbjbbbjgmp9op9rp;Kegrpxb;:FSb;:FSb;:FSb;:FSararp;Meaoaop;Meawaqawamp9op9rp;Kegrarp;Mep;Kep;Kep;Jep;Negwp;Mepxbbn0bbn0bbn0bbn0gqp;KepxFFbbFFbbFFbbFFbbp9oaoawp;Meaqp;Keczp:Rep9qgoarawp;Meaqp;KepxFFbbFFbbFFbbFFbbp9ogrpmwDKYqk8AExm35Ps8E8Fp9qpkbbadaDakp9oaoarpmbezHdiOAlvCXorQLp9qpkbbadcafhdavclfgval6mbkkalaeSmbaiczfpxbbbbbbbbbbbbbbbbgopklbaiaopklbaiabalcitfgdaeciGglcitgv;8qbbdnalTmbaiaipblzgopxbbbbbbFFbbbbbbFFgkp9oaipblbgDaopmbediwDqkzHOAKY8AEgwczp:Reczp:Sep;6egraDaopmlvorxmPsCXQL358E8FpxFubbFubbFubbFubbp9op;7eawczp:Sep;6egwp;Gearp;Gep;Kep;Legopxbbbbbbbbbbbbbbbbp:2egqarpxbbbjbbbjbbbjbbbjgmp9op9rp;Kegrpxb;:FSb;:FSb;:FSb;:FSararp;Meaoaop;Meawaqawamp9op9rp;Kegrarp;Mep;Kep;Kep;Jep;Negwp;Mepxbbn0bbn0bbn0bbn0gqp;KepxFFbbFFbbFFbbFFbbp9oaoawp;Meaqp;Keczp:Rep9qgoarawp;Meaqp;KepxFFbbFFbbFFbbFFbbp9ogrpmwDKYqk8AExm35Ps8E8Fp9qpklzaiaDakp9oaoarpmbezHdiOAlvCXorQLp9qpklbkadaiav;8qbbkk:oDllue97euv978Jjjjjbc8W9Rhidnaec98GglTmbcbhvabhoinaiaopbbbgraoczfgwpbbbgDpmlvorxmPsCXQL358E8Fgqczp:Segkclp:RepklbaopxbbjZbbjZbbjZbbjZpx;Zl81Z;Zl81Z;Zl81Z;Zl81Zakpxibbbibbbibbbibbbp9qp;6ep;NegkaraDpmbediwDqkzHOAKY8AEgrczp:Reczp:Sep;6ep;MegDaDp;Meakarczp:Sep;6ep;Megxaxp;Meakaqczp:Reczp:Sep;6ep;Megqaqp;Mep;Kep;Kep;Lepxbbbbbbbbbbbbbbbbp:4ep;Jepxb;:FSb;:FSb;:FSb;:FSgkp;Mepxbbn0bbn0bbn0bbn0grp;KepxFFbbFFbbFFbbFFbbgmp9oaxakp;Mearp;Keczp:Rep9qgxaDakp;Mearp;Keamp9oaqakp;Mearp;Keczp:Rep9qgkpmbezHdiOAlvCXorQLgrp5baipblbpEb:T:j83ibaocwfarp5eaipblbpEe:T:j83ibawaxakpmwDKYqk8AExm35Ps8E8Fgkp5baipblbpEd:T:j83ibaocKfakp5eaipblbpEi:T:j83ibaocafhoavclfgval6mbkkdnalaeSmbaiczfpxbbbbbbbbbbbbbbbbgkpklbaiakpklbaiabalcitfgoaeciGgvcitgw;8qbbdnavTmbaiaipblbgraipblzgDpmlvorxmPsCXQL358E8Fgqczp:Segkclp:RepklaaipxbbjZbbjZbbjZbbjZpx;Zl81Z;Zl81Z;Zl81Z;Zl81Zakpxibbbibbbibbbibbbp9qp;6ep;NegkaraDpmbediwDqkzHOAKY8AEgrczp:Reczp:Sep;6ep;MegDaDp;Meakarczp:Sep;6ep;Megxaxp;Meakaqczp:Reczp:Sep;6ep;Megqaqp;Mep;Kep;Kep;Lepxbbbbbbbbbbbbbbbbp:4ep;Jepxb;:FSb;:FSb;:FSb;:FSgkp;Mepxbbn0bbn0bbn0bbn0grp;KepxFFbbFFbbFFbbFFbbgmp9oaxakp;Mearp;Keczp:Rep9qgxaDakp;Mearp;Keamp9oaqakp;Mearp;Keczp:Rep9qgkpmbezHdiOAlvCXorQLgrp5baipblapEb:T:j83ibaiarp5eaipblapEe:T:j83iwaiaxakpmwDKYqk8AExm35Ps8E8Fgkp5baipblapEd:T:j83izaiakp5eaipblapEi:T:j83iKkaoaiaw;8qbbkk;uddiue978Jjjjjbc;ab9Rhidnadcd4ae2glc98GgvTmbcbheabhdinadadpbbbgocwp:Recwp:Sep;6eaocep:SepxbbjFbbjFbbjFbbjFp9opxbbjZbbjZbbjZbbjZp:Uep;Mepkbbadczfhdaeclfgeav6mbkkdnavalSmbaic8WfpxbbbbbbbbbbbbbbbbgopklbaicafaopklbaiczfaopklbaiaopklbaiabavcdtfgdalciGgecdtgv;8qbbdnaeTmbaiaipblbgocwp:Recwp:Sep;6eaocep:SepxbbjFbbjFbbjFbbjFp9opxbbjZbbjZbbjZbbjZp:Uep;Mepklbkadaiav;8qbbkk9teiucbcbydj1jjbgeabcifc98GfgbBdj1jjbdndnabZbcztgd9nmbcuhiabad9RcFFifcz4nbcuSmekaehikaikkkebcjwklz:Dbb",t=new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,3,2,0,0,5,3,1,0,1,12,1,0,10,22,2,12,0,65,0,65,0,65,0,252,10,0,0,11,7,0,65,0,253,15,26,11]),n=new Uint8Array([32,0,65,2,1,106,34,33,3,128,11,4,13,64,6,253,10,7,15,116,127,5,8,12,40,16,19,54,20,9,27,255,113,17,42,67,24,23,146,148,18,14,22,45,70,69,56,114,101,21,25,63,75,136,108,28,118,29,73,115]);if(typeof WebAssembly!="object")return{supported:!1};var s=WebAssembly.validate(t)?o(e):o(i),r,a=WebAssembly.instantiate(s,{}).then(function(p){r=p.instance,r.exports.__wasm_call_ctors()});function o(p){for(var _=new Uint8Array(p.length),x=0;x<p.length;++x){var v=p.charCodeAt(x);_[x]=v>96?v-97:v>64?v-39:v+4}for(var S=0,x=0;x<p.length;++x)_[S++]=_[x]<60?n[_[x]]:(_[x]-60)*64+_[++x];return _.buffer.slice(0,S)}function l(p,_,x,v,S,A,R){var P=p.exports.sbrk,w=v+3&-4,M=P(w*S),C=P(A.length),U=new Uint8Array(p.exports.memory.buffer);U.set(A,C);var k=_(M,v,S,C,A.length);if(k==0&&R&&R(M,w,S),x.set(U.subarray(M,M+v*S)),P(M-P(0)),k!=0)throw new Error("Malformed buffer data: "+k)}var c={NONE:"",OCTAHEDRAL:"meshopt_decodeFilterOct",QUATERNION:"meshopt_decodeFilterQuat",EXPONENTIAL:"meshopt_decodeFilterExp"},u={ATTRIBUTES:"meshopt_decodeVertexBuffer",TRIANGLES:"meshopt_decodeIndexBuffer",INDICES:"meshopt_decodeIndexSequence"},h=[],f=0;function d(p){var _={object:new Worker(p),pending:0,requests:{}};return _.object.onmessage=function(x){var v=x.data;_.pending-=v.count,_.requests[v.id][v.action](v.value),delete _.requests[v.id]},_}function g(p){for(var _="self.ready = WebAssembly.instantiate(new Uint8Array(["+new Uint8Array(s)+"]), {}).then(function(result) { result.instance.exports.__wasm_call_ctors(); return result.instance; });self.onmessage = "+m.name+";"+l.toString()+m.toString(),x=new Blob([_],{type:"text/javascript"}),v=URL.createObjectURL(x),S=h.length;S<p;++S)h[S]=d(v);for(var S=p;S<h.length;++S)h[S].object.postMessage({});h.length=p,URL.revokeObjectURL(v)}function b(p,_,x,v,S){for(var A=h[0],R=1;R<h.length;++R)h[R].pending<A.pending&&(A=h[R]);return new Promise(function(P,w){var M=new Uint8Array(x),C=++f;A.pending+=p,A.requests[C]={resolve:P,reject:w},A.object.postMessage({id:C,count:p,size:_,source:M,mode:v,filter:S},[M.buffer])})}function m(p){var _=p.data;if(!_.id)return self.close();self.ready.then(function(x){try{var v=new Uint8Array(_.count*_.size);l(x,x.exports[_.mode],v,_.count,_.size,_.source,x.exports[_.filter]),self.postMessage({id:_.id,count:_.count,action:"resolve",value:v},[v.buffer])}catch(S){self.postMessage({id:_.id,count:_.count,action:"reject",value:S})}})}return{ready:a,supported:!0,useWorkers:function(p){g(p)},decodeVertexBuffer:function(p,_,x,v,S){l(r,r.exports.meshopt_decodeVertexBuffer,p,_,x,v,r.exports[c[S]])},decodeIndexBuffer:function(p,_,x,v){l(r,r.exports.meshopt_decodeIndexBuffer,p,_,x,v)},decodeIndexSequence:function(p,_,x,v){l(r,r.exports.meshopt_decodeIndexSequence,p,_,x,v)},decodeGltfBuffer:function(p,_,x,v,S,A){l(r,r.exports[u[S]],p,_,x,v,r.exports[c[A]])},decodeGltfBufferAsync:function(p,_,x,v,S){return h.length>0?b(p,_,x,u[v],c[S]):a.then(function(){var A=new Uint8Array(p*_);return l(r,r.exports[u[v]],A,p,_,x,r.exports[c[S]]),A})}}})();Ee();Ae();Ee();Ae();var Qt=Uint8Array,_s=Uint16Array,pb=Int32Array,Au=new Qt([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),Tu=new Qt([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),mb=new Qt([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),Ru=function(i,e){for(var t=new _s(31),n=0;n<31;++n)t[n]=e+=1<<i[n-1];for(var s=new pb(t[30]),n=1;n<30;++n)for(var r=t[n];r<t[n+1];++r)s[r]=r-t[n]<<5|n;return{b:t,r:s}},Cu=Ru(Au,2),Pu=Cu.b,gb=Cu.r;Pu[28]=258,gb[258]=28;var Iu=Ru(Tu,0),bb=Iu.b,O1=Iu.r,rc=new _s(32768);for($e=0;$e<32768;++$e)Jn=($e&43690)>>1|($e&21845)<<1,Jn=(Jn&52428)>>2|(Jn&13107)<<2,Jn=(Jn&61680)>>4|(Jn&3855)<<4,rc[$e]=((Jn&65280)>>8|(Jn&255)<<8)>>1;var Jn,$e,pr=(function(i,e,t){for(var n=i.length,s=0,r=new _s(e);s<n;++s)i[s]&&++r[i[s]-1];var a=new _s(e);for(s=1;s<e;++s)a[s]=a[s-1]+r[s-1]<<1;var o;if(t){o=new _s(1<<e);var l=15-e;for(s=0;s<n;++s)if(i[s])for(var c=s<<4|i[s],u=e-i[s],h=a[i[s]-1]++<<u,f=h|(1<<u)-1;h<=f;++h)o[rc[h]>>l]=c}else for(o=new _s(n),s=0;s<n;++s)i[s]&&(o[s]=rc[a[i[s]-1]++]>>15-i[s]);return o}),mr=new Qt(288);for($e=0;$e<144;++$e)mr[$e]=8;var $e;for($e=144;$e<256;++$e)mr[$e]=9;var $e;for($e=256;$e<280;++$e)mr[$e]=7;var $e;for($e=280;$e<288;++$e)mr[$e]=8;var $e,Du=new Qt(32);for($e=0;$e<32;++$e)Du[$e]=5;var $e;var vb=pr(mr,9,1);var xb=pr(Du,5,1),ic=function(i){for(var e=i[0],t=1;t<i.length;++t)i[t]>e&&(e=i[t]);return e},Mn=function(i,e,t){var n=e/8|0;return(i[n]|i[n+1]<<8)>>(e&7)&t},sc=function(i,e){var t=e/8|0;return(i[t]|i[t+1]<<8|i[t+2]<<16)>>(e&7)},yb=function(i){return(i+7)/8|0},_b=function(i,e,t){return(e==null||e<0)&&(e=0),(t==null||t>i.length)&&(t=i.length),new Qt(i.subarray(e,t))};var Mb=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 data","invalid extra field","date not in range 1980-2099","filename too long","stream finishing","invalid zip data","comment too long"],wn=function(i,e,t){var n=new Error(e||Mb[i]);if(n.code=i,Error.captureStackTrace&&Error.captureStackTrace(n,wn),!t)throw n;return n},wb=function(i,e,t,n){var s=i.length,r=n?n.length:0,a=s*8,o=!t,l=e.i,c=o||l!=2,u=e.f||0,h=e.p||0,f=e.b||0,d=e.l,g=e.d,b=e.m,m=e.n;if(!s||u&&!d)return o?new Qt(0):t.subarray(0,e.b||0);o&&(t=new Qt(s*3));var p=function(He){var Mt=t.length;if(He>Mt){var I=new Qt(Math.max(Mt*2,He));I.set(t),t=I}};do{if(!d){u=Mn(i,h,1);var _=Mn(i,h+1,3);if(h+=3,_)if(_==1)d=vb,g=xb,b=9,m=5;else if(_==2){var A=Mn(i,h,31)+257,R=Mn(i,h+10,15)+4,P=A+Mn(i,h+5,31)+1;h+=14;for(var w=new Qt(P),M=new Qt(19),C=0;C<R;++C)M[mb[C]]=Mn(i,h+C*3,7);h+=R*3;for(var U=ic(M),k=(1<<U)-1,N=pr(M,U,1),C=0;C<P;){var W=N[Mn(i,h,k)];h+=W&15;var x=W>>4;if(x<16)w[C++]=x;else{var D=0,Y=0;for(x==16?(Y=3+Mn(i,h,3),h+=2,D=w[C-1]):x==17?(Y=3+Mn(i,h,7),h+=3):x==18&&(Y=11+Mn(i,h,127),h+=7);Y--;)w[C++]=D}}var V=w.subarray(0,A),Z=w.subarray(A);b=ic(V),m=ic(Z),d=pr(V,b,1),g=pr(Z,m,1)}else wn(1);else{var x=yb(h)+4,v=i[x-4]|i[x-3]<<8,S=x+v;if(S>s){l&&wn(0);break}c&&p(f+v),t.set(i.subarray(x,Math.min(S,x+t.length-f)),f),e.b=f+=v,e.p=h=S*8,e.f=u;continue}if(h>a){l&&wn(0);break}}c&&p(f+131072);for(var ie=(1<<b)-1,re=(1<<m)-1,Re=h;;Re=h){var D=d[sc(i,h)&ie],Xe=D>>4;if(h+=D&15,h>a){l&&wn(0);break}if(D||wn(2),Xe<256)t[f++]=Xe;else if(Xe==256){Re=h,d=null;break}else{var et=Xe-254;if(Xe>264){var C=Xe-257,Ve=Au[C];et=Mn(i,h,(1<<Ve)-1)+Pu[C],h+=Ve}var j=g[sc(i,h)&re],J=j>>4;j||wn(3),h+=j&15;var Z=bb[J];if(J>3){var Ve=Tu[J];Z+=sc(i,h)&(1<<Ve)-1,h+=Ve}if(h>a){l&&wn(0);break}c&&p(f+131072);var fe=f+et;if(f<Z){var Pe=r-Z,ye=Math.min(Z,fe);for(Pe+f<0&&wn(3);f<ye;++f)t[f]=n[Pe+f]}for(;f<fe;++f)t[f]=t[f-Z]}}e.l=d,e.p=Re,e.b=f,e.f=u,d&&(u=1,e.m=b,e.d=g,e.n=m)}while(!u&&(c||f<t.length));return f!=t.length&&o?_b(t,0,f):t.subarray(0,f)};var Sb=new Qt(0);var Eb=function(i){(i[0]!=31||i[1]!=139||i[2]!=8)&&wn(6,"invalid gzip data");var e=i[3],t=10;e&4&&(t+=(i[10]|i[11]<<8)+2);for(var n=(e>>3&1)+(e>>4&1);n>0;n-=!i[t++]);return t+(e&2)},Ab=function(i){var e=i.length;return(i[e-4]|i[e-3]<<8|i[e-2]<<16|i[e-1]<<24)>>>0};function Lu(i,e){var t=Eb(i),n=i.length-t-8,s=Ab(i);return(n<0||s>n*1032)&&wn(6,"invalid gzip data"),wb(i.subarray(t,-8),{i:2},e&&e.out||new Qt(s),e&&e.dictionary)}var Tb=typeof TextDecoder<"u"&&new TextDecoder,Rb=0;try{Tb.decode(Sb,{stream:!0}),Rb=1}catch{}async function Fi(i){let e=new Uint8Array(i);if(e[0]!==31||e[1]!==139)return e;if(typeof DecompressionStream!="function")return Lu(e);let n=new ReadableStream({start(s){s.enqueue(e),s.close()}}).pipeThrough(new DecompressionStream("gzip"));return new Uint8Array(await new Response(n).arrayBuffer())}Ee();Ae();var Fu=`
precision highp float;
precision highp int;
uniform vec3 cameraPosition;
uniform sampler2D environment;
flat in vec4 kind;
in vec2 tile;
in vec2 original;
in vec3 surface;
in vec3 pos;
in vec3 N;
out vec4 displayColor;

float edge(float d,float w,float pixel){
  float halfPixel=max(pixel*.58,.0005);
  return min(1.,w/halfPixel)*(1.-smoothstep(max(0.,w-halfPixel),w+halfPixel,abs(d)));
}
vec3 coating(vec3 r,float gloss){
  vec2 uv=vec2(.5+atan(r.x,-r.z)*.15915494,.5+asin(clamp(r.y,-1.,1.))*.31830989);
  return textureLod(environment,uv,gloss).rgb;
}
void main(){
  float x=(tile.x-.5)*5.,y=(tile.y-.5)*2.5,h=original.x/16.;
  float ax=abs(x),ay=abs(y);
  vec3 n=normalize(N), eye=cameraPosition-pos, v=normalize(eye);
  float dist=length(eye);
  float px=max(max(fwidth(x),fwidth(y)),fwidth(h));
  float style=floor(kind.y+.5);
  float yaw=kind.w*6.28318530718;
  vec3 lateral=vec3(-sin(yaw),0.,-cos(yaw));
  float side=abs(dot(n,lateral));
  float axle=x<0.?-1.36:1.31;
  vec2 hub=vec2(x-axle,h-.316);
  float radius=length(hub);
  // Add a small crown to the lower door panels and the rolled lip
  // around the wheel arch. The sill turns away from the sky.
  if(style==36.&&h<.97&&ay>.78){
    float sidePanel=side*smoothstep(.78,.89,ay);
    n=normalize(n+vec3(0.,sidePanel*(.17*(h-.55)+.09*tanh((h-.705)*48.)
              -.32*(1.-smoothstep(.20,.32,h))+.12*edge(radius-.397,.017,.025)),0.));
  }
  vec3 r=reflect(-v,n);
  float grazing=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  float spec=pow(max(0.,dot(r,sun)),195.);
  float diffusion=max(0.,dot(sun,n));
  float hemi=.64+.29*n.y+.20*diffusion;
  vec3 probe=coating(r,(style==37.?.32:1.14)+smoothstep(4.,39.,dist)*1.85);
  vec3 c;
  if(style==36.){
    vec3 paint=vec3(kind.x/255.,kind.z,surface.z);
    float ambient=smoothstep(.17,.95,h);
    c=paint*(hemi+.065*ambient);
    vec3 reflected=mix(probe,vec3(.49,.48,.45),.61*(1.-smoothstep(-.55,-.05,r.y)));
    c=mix(c,reflected,.086+.35*grazing);
    c+=(reflected-.46)*(.126+.012*n.y)+.60*spec;
    c*=.81+.19*smoothstep(.17,.49,h);
    if(h<.95&&h>.19){
      float seam=0.;
      if(ay>.82&&ax<1.6){
        float bend=.042*pow(2.*h-1.,2.);
        float d=min(abs(x+.211-bend),abs(x-.882+bend));
        float back=-.91-.385*smoothstep(.38,.875,h);
        d=min(d,abs(x-back));
        d=min(d,max(abs(x)-.871,abs(h-.258)));
        seam=edge(d,.0045,px);
        c*=1.-.33*edge(radius-.368,.012,px);
        c+=.072*edge(radius-.389,.005,px);
        c+=.10*edge(h-.731,.005,px)-.07*edge(h-.721,.008,px);
        float pull=length(vec2(min(abs(x+.04),abs(x+1.12)),(h-.800)*2.25));
        c*=1.-.33*(1.-smoothstep(.028,.12,pull));
      }
      if(ax>1.75){
        float d=min(abs(h-(x<0.?.538:.494)),abs(ay-(x<0.?.64:.70)));
        seam=max(seam,edge(d,.004,px)*smoothstep(1.82,2.1,ax));
      }
      c*=1.-.75*seam;
    }
  }else if(style==37.){
    vec3 cabin=vec3(.054,.078,.099)+.041*smoothstep(.85,1.45,h);
    vec3 glass=probe*vec3(.69,.80,.85);
    c=mix(cabin,glass,.44+.43*grazing+.12*n.y);
    c+=.9*spec;
  }else if(style==98.){
    c=vec3(.043,.052,.061)*hemi+probe*(.057+.18*grazing);
    if(x>2.09&&h<.685&&ay<.43)c*=.63+.19*cos(y*242.)*step(px,.024);
    if(ay>.85&&radius<.186){
      c+=.116*edge(radius-.142,.027,px);
      c+=.35*(1.-smoothstep(.03,.039,radius))+.13*edge(radius-.048,.0035,px);
    }
  }else if(style==99.){
    c=vec3(.51,.54,.565)*hemi+probe*.35+.23*grazing+.5*spec;
    if(radius<.23){
      float spoke=cos(11.*atan(hub.y,hub.x)-.856);
      c*=.72+.08*spoke+.15*edge(radius-.204,.005,px);
    }
    if(x>2.105&&h<.675&&h>.545)c*=.66;
    if(ax>2.15&&ay<.202&&abs(h-.478)<.020){
      float bar=smoothstep(-.4,.1,cos((y+.015)*118.));
      c=mix(vec3(.59,.59,.56),vec3(.21,.213,.22),mix(bar,.52,smoothstep(.021,.05,px)));
    }
  }else if(style==100.||style==101.){
    float u=ay-(x>0.?.61:.535);
    float z=(h-.739)-.07*(ay-.47);
    float lens=length(vec2(u,z*1.28));
    float led=edge(z+.022,.009,px);
    float ring=edge(lens-.050,.012,px)+edge(lens-.025,.005,px);
    if(style==101.)c=vec3(.35,.027,.021)+vec3(.29,.063,.029)*(ring+led);
    else c=vec3(.39,.42,.46)+vec3(.24,.25,.26)*ring+.38*led;
    c+=probe*.205+.30*spec+.026*cos(z*380.)*step(px,.016);
  }else if(style==102.){
    c=vec3(.096,.099,.11)*(.83+.32*n.y+.21*diffusion);
    c+=.026*edge(radius-.238,.004,px)+.022*edge(radius-.289,.003,px);
    c*=.56+.44*smoothstep(0.,.11,h);
  }else{
    c=vec3(.86,.87,.86)*(.92+.08*n.y);
    if(abs(h-.478)<.059&&ay<.243){
      float rule=min(.24-ay,.056-abs(h-.478));
      c*=1.-.85*edge(rule,.006,px);
      if(y*sign(x)>.202)c=vec3(.11,.23,.46);
    }
  }
  // Blend the lamp surrounds into the curved wing. Slim connecting
  // strips sit just above the bumper and below the main lenses.
  if(ax>1.64&&style!=102.){
    float end=x>0.?1.:-1.;
    float lateralLamp=ay-.24*min(0.,ax-2.1);
    float d=clamp((lateralLamp-.29)*1.7,0.,1.);
    float z=h-.737-.021*d;
    float cap=.048+.011*d;
    float box=max(max(.30-lateralLamp,abs(z)-cap),1.78+.104*pow(abs(z-.025)*11.,2.)-ax);
    float fade=1.-smoothstep(-.002,.006+.26*px,box);
    if(box<.012+.4*px&&h>.615&&h<.89){
      float edgeGloss=edge(box,.004,px);
      float strip=edge(z+.018,.0075,px);
      if(end<0.){
        float bars=.5+.5*cos((lateralLamp+ax*.40)*189.)*(1.-smoothstep(.021,.048,px));
        vec3 tail=vec3(.38,.019,.018)+vec3(.21,.027,.014)*bars+.071*probe;
        tail+=vec3(.30,.03,.016)*edge(z-.014,.017,px);
        tail+=vec3(.14,.17,.17)*strip*(1.-smoothstep(.43,.59,lateralLamp));
        c=mix(c,tail,fade);
      }else{
        float cell=min(abs(lateralLamp-.467),abs(lateralLamp-.616));
        float circle=length(vec2(cell,(z-.011)*1.27));
        float ring=edge(circle-.040,.010,px)+.46*edge(circle-.024,.006,px);
        vec3 lamp=vec3(.118,.14,.164)+probe*.32+vec3(.34,.355,.37)*ring;
        lamp+=.31*strip+.17*edge(z-.038,.005,px);
        c=mix(c,lamp,fade);
      }
      c*=1.-.55*edgeGloss;
    }
    if(h<.51&&h>.18&&style==36.){
      float bumper=edge(h-.448,.004,px)*smoothstep(.42,.72,ay);
      c*=.89+.11*smoothstep(.28,.435,h)-.56*bumper;
      c+=.051*edge(h-.459,.003,px);
    }
  }
  float haze=smoothstep(19.,161.,dist)*.57;
  displayColor=vec4(mix(clamp(c,.018,1.),vec3(.78,.82,.86),haze),1.);
}`;Ee();Ae();function gr(i,e){return Zn(yr("models/"+i+".bin"),e,async t=>{let n=await Fi(t),s=4+new DataView(n.buffer,n.byteOffset).getUint32(0,!0),{version:r,groups:a}=JSON.parse(new TextDecoder().decode(n.subarray(4,s)));if(r!==1||!a.length||n.length!==a.reduce((l,c)=>l+c.vb+c.ib,s))throw Error("Непълен модел на улицата.");await Kn.ready;let o=s;return a.map(l=>{let{nv:c,ni:u,vb:h,ib:f,scale:d}=l,g=new Uint8Array(c*12),b=c<65535?new Uint16Array(u):new Uint32Array(u);Kn.decodeVertexBuffer(g,c,12,n.subarray(o,o+h)),o+=h,Kn.decodeIndexBuffer(new Uint8Array(b.buffer),u,b.BYTES_PER_ELEMENT,n.subarray(o,o+f)),o+=f;let m=new Float32Array(3*c),p=new Int16Array(g.buffer);for(let v=0;v<c;v++)for(let S=0;S<3;S++)m[3*v+S]=p[6*v+S]/d;let _=new ht,x=new ai(g,12);return _.setAttribute("position",new je(m,3)),_.setAttribute("normal",new bn(new ai(new Int8Array(g.buffer),12),3,6,!0)),_.setAttribute("finish",new bn(x,1,9)),_.setAttribute("uv",new bn(x,2,10,!0)),_.setIndex(new je(b,1)),_.computeBoundingSphere(),{...l,geometry:_}})}).catch(t=>(e.aborted||console.warn("Улица",i,t.message),null))}var Ms=`
precision highp float;
precision highp int;
in vec3 position;
in vec3 normal;
in float finish;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
flat out float kind;
out vec3 local;
out vec3 N;
out vec2 st;
out vec3 pos;
void main(){
  kind=finish;
  st=uv;
  local=vec3(position.x,-position.z,position.y);
  pos=(modelMatrix*vec4(position,1.)).xyz;
  N=mat3(modelMatrix)*normal;
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;Ee();Ae();Ee();Ae();var Uu=[[7.03,-2.22,5.26,180],[-.15,4.12,4.29,-90],[15.37,5.53,3.17,90],[7.16,11.96,4.75,0],[-18.23,-2.73,2.26,90],[6.8,-15.68,2.67,0]];var Nu=Uu.map(([i,e,t,n])=>{let s=n*Math.PI/180,r=[Math.round(Math.sin(s)),0,-Math.round(Math.cos(s))],a=o=>"vec3("+o.map(l=>l.toFixed(3)).join(",")+")";return{center:a([i,t,-e]),axis:a(r)}}),ws=`
uniform sampler2D bounceMap;
uniform float hasBounce;
vec3 reflectStreet(vec3 orig, vec3 ray, float id, float lod, vec3 fallback){
  if(hasBounce<.5)return fallback;
  vec3 center,axis;
  ${Nu.map(({center:i,axis:e},t)=>(t?"else ":"")+(t===Nu.length-1?"":"if(id=="+t+".)")+"{center="+i+";axis="+e+";}").join(`
  `)}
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
`;var Pb=`
precision highp float;
precision highp int;
uniform sampler2D environment;
uniform sampler2D sunMap;
uniform float hasSun;
uniform float estate;
uniform vec3 paint;
uniform vec3 cameraPosition;
uniform mat4 modelMatrix;
flat in float kind;
in vec3 local;
in vec2 st;
in vec3 N;
in vec3 pos;
out vec4 displayColor;

float edge(float d,float w,float pixel){
  float aa=max(.0006,pixel*.57);
  return min(1.,w/aa)*(1.-smoothstep(max(.0,w-aa),w+aa,abs(d)));
}
float sq(float t){return t*t;}
float box(vec2 p,vec2 size,float r){
  vec2 d=abs(p)-size+r;
  return length(max(d,vec2(0.)))+min(0.,max(d.x,d.y))-r;
}
${ws}
vec3 sky(vec3 r,float gloss){
  // Finite street width keeps foliage and walls attached to the street.
  vec3 ray=normalize(r+.024*(pos-modelMatrix[3].xyz));
  vec2 uv=vec2(.5+atan(ray.x,-ray.z)*.15915494,.5+asin(clamp(ray.y,-1.,1.))*.31830989);
  vec3 env=textureLod(environment,uv,gloss).rgb;
  // The windscreens see the shop, the garage row and the sky. Use the
  // same parallax as the facade glass and let the clear coat blur the
  // secondary reflection. Do not copy the car into its own reflection.
  if(hasBounce>.5){
    float facing=r.x>.0?4.:1.;
    if(pos.x>12.)facing=r.z<-.24?5.:r.x<0.?1.:2.;
    vec3 bounced=reflectStreet(pos,r,facing,min(3.49,gloss+.49),env);
    float weight=(.42+.41*smoothstep(-.16,.52,r.y))*(1.-smoothstep(.59,.86,r.y));
    env=mix(env,bounced,weight);
  }
  env=mix(vec3(.432,.417,.409),env,smoothstep(-.54,-.055,r.y));
  return max(vec3(.012),env*1.145-.103);
}
void main(){
  float x=local.x,y=local.y,z=local.z;
  float ax=abs(x),ay=abs(y);
  vec3 eye=cameraPosition-pos;
  float dist=length(eye);
  vec3 v=normalize(eye);
  vec3 n=N/max(.001,length(N));
  if(dot(n,v)<0.)n=-n;
  float px=max(max(fwidth(z),fwidth(y)),fwidth(x));
  float nv=clamp(dot(n,v),0.,1.);
  vec3 r=reflect(-v,n);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  vec2 ground=vec2(pos.x,-pos.z)+vec2(.585,.65)*pos.y/.486;
  float cover=texture(sunMap,(ground+vec2(25.,28.))/64.).r*hasSun;
  float light=(1.-cover*.82)*(pos.x< -6.?.34:1.);
  float lambert=max(0.,dot(n,sun))*light;
  float spec=pow(max(0.,dot(r,sun)),254.)*light;
  float edgeLight=pow(1.-nv,3.);
  vec3 film=sky(r,.48+1.53*smoothstep(3.,34.,dist));
  float hemi=.635+.304*n.y+.344*lambert;
  vec3 c=paint*(hemi+.05);
  vec3 env=sky(r,2.+1.2*smoothstep(3.,34.,dist));
  float ambient=.64+.36*smoothstep(.15,.64,z);
  float pearl=smoothstep(.376,.56,min(paint.r,paint.g));
  c=mix(c,env,.095+.479*edgeLight);
  c+=(film-.413)*(.19+.055*n.y-.067*pearl)+1.43*spec;
  // Uneven daylight on a painted clear coat. The primary highlight
  // follows the shoulder; diffuse paint softens the reflection below.
  c+=vec3(.895,.956,1.)*.031*pow(max(0.,r.y),4.);
  c*=1.-.131*pearl*(1.-.35*n.y);
  c*=1.-.136*cover*(.8+.2*n.y);
  c+=vec3(.041,.032,.019)*smoothstep(.77,1.42,z);
  c*=ambient;

  if(kind==10.||kind==11.){
    float t=st.x*9.;
    float q=st.y;
    bool side=kind==11.;
    float window;
    if(side){
      float a=mix(2.07,1.58,estate)+.32*sq(1.-q);
      float b=8.61-.85*sq(1.-q);
      float low=.125+(t-4.9)*(t-4.9)*.003;
      window=min(min(.831-q,q-low)*.43,min(t-a,b-t)*.24);
    }else{
      float front=min(t-6.49,8.69-t);
      float rear=min(t-.644,2.16-t);
      window=min(max(front,rear)*.305,(.926-q)*.62);
    }
    if(window>-.015){
      vec3 frame=vec3(.035,.037,.039)+film*.124;
      vec3 view=normalize(transpose(mat3(modelMatrix))*v);
      // Place seat backs and head restraints behind the glazing, with
      // the correct parallax when passing alongside the car.
      vec3 at=local-vec3(view.x,-view.z,view.y)*(.364/max(.33,nv));
      float seat=min(abs(at.x+.021),abs(at.x+.944));
      if(!side)seat=abs(abs(at.y)-.381);
      float occupancy=min(box(vec2(seat,at.z-.827),vec2(.23,.209),.063),
                          box(vec2(seat,at.z-1.159),vec2(.119,.086),.037));
      float interior=smoothstep(-.027,.023,occupancy);
      float brightness=.57+.43*smoothstep(-.973,-.32,x);
      vec3 cabin=mix(vec3(.042,.041,.045),vec3(.102,.121,.118)+.031*n.y,interior)*brightness;
      vec3 pane=mix(cabin,film*vec3(.72,.839,.914),.401+.39*edgeLight+.12*n.y);
      pane+=spec*.8;
      if(side){
        float post=min(abs(t-5.01)*.595,abs(t-3.65)*.66+.03*estate);
        if(estate>.5)post=min(post,abs(t-3.77)*.51+.016);
        pane=mix(frame+.031*film,pane,smoothstep(.036,.039+px,post));
        pane*=1.-.48*edge(post-.042,.004,px);
      }
      vec3 rim=mix(frame,pane,smoothstep(.014,.019+px,window));
      if(side)rim+=.25*edge(window-.001,.0035,px);
      c=mix(c,rim,smoothstep(-.006-px,-.002+px,window));
    }
  }else if(kind==0.){
    float well=length(vec2(x-(x<0.?-1.36:1.31),z-.319));
    if(ay>.786&&z<.935&&ax<1.735){
      float rear=-1.227+.315*(1.-smoothstep(.41,.881,z));
      float front=.952-.117*smoothstep(.21,.79,z);
      float seam=min(abs(x-rear),min(abs(x+.208-.035*sq(2.*z-1.)),abs(x-front)));
      if(well<.371)seam=.1;
      if(x>-.938&&x<.89)seam=min(seam,abs(z-.231));
      c*=1.-.791*edge(seam,.004,px);
      c*=1.-.35*edge(well-.373,.009,px);
      c+=.079*edge(well-.395,.006,px);
      c+=.054*edge(z-.732+.028*x,.004,px);
      c*=.93+.07*smoothstep(.231,.49,z);
    }
    if(x>1.17&&z>.791){
      float ridge=ay-(.602+.074*(x-1.72));
      c+=.077*edge(ridge,.017,px)-.107*edge(ridge-.013,.012,px);
      c*=1.-.685*edge(ay-.701+.052*(x-1.72),.003,px);
    }
    if(ax>1.699&&z>.14&&z<.985){
      float front=step(.0,x);
      float around=ay+max(0.,2.05-ax)*.384;
      float baseline=mix(.726,.688,front)+.099*(around-.486);
      float h=z-baseline;
      float tip=1.-smoothstep(.804,.982,around);
      float d=max(abs(h)-(.047+.038*tip),max(.31-around,1.746-ax));
      d=max(d,max((around-.786)*.16-h-.061,abs(h)*.74+.274-around));
      d=max(d,z-(.774+.021*tip));
      if(d<px*1.5){
        float shade=1.-smoothstep(-.001,.013,d+.009);
        vec3 lens;
        if(front>.5){
          float cell=length(vec2(min(abs(around-.466),abs(around-.653)),h-.008));
          float projector=edge(cell-.047,.012,px)+edge(cell-.022,.003,px);
          float runner=edge(h+.033,.007,px)+edge(h-.049,.006,px);
          float mask=.26+.74*smoothstep(.285,.466,around);
          lens=vec3(.066,.081,.11)+.321*film+.306*projector*mask+runner*.372*mask;
          lens+=.101*exp(-689.*sq(cell))+.12*edge(cell-.064,.003,px);
          lens+=vec3(.31,.16,.02)*edge(around-.815,.024,px);
        }else{
          float row=.5+.5*cos((around+ax*.422)*286.);
          float led=edge(h-.024,.019,px)+.84*edge(h+.02,.011,px);
          lens=vec3(.253,.017,.024)+film*.123+vec3(.345,.061,.041)*(led+.21*row);
          lens+=.42*edge(h+.048,.009,px)*tip*(1.-smoothstep(.49,.65,around));
        }
        lens*=.48+.52*shade;
        c=mix(c,lens,1.-smoothstep(-px,px,d));
        c*=1.-.67*edge(d,.004,px);
      }
      if(x>2.005){
        float gap=box(vec2(ay,z-.619),vec2(.373,.106),.046);
        gap=min(gap,box(vec2(ay,z-.296),vec2(.49,.075),.03));
        gap=min(gap,box(vec2(ay-.663,z-.333),vec2(.094,.064),.021));
        float lines=cos(z*235.)*.5+.5;
        vec3 mesh=vec3(.039,.042,.043)+lines*.054;
        mesh+=edge(gap+.008,.005,px)*.287;
        mesh+=edge(z-.336,.013,px)*smoothstep(.55,.617,ay)*.468;
        c=mix(c,mesh,1.-smoothstep(-px,px,gap));
      }
      if(x< -2.01){
        float gate=box(vec2(ay,z-.81),vec2(.613,.378),.17);
        c*=1.-.807*edge(gate,.0045,px);
        c+=.19*edge(z-.424,.006,px)*(1.-smoothstep(.52,.61,ay));
        float profile=box(vec2(ay-.654,z-.359),vec2(.11,.018),.014);
        c=mix(c,vec3(.404,.024,.021)+film*.083,1.-smoothstep(-px,px,profile));
      }
      float bumper=mix(.26,.205,front)+.013*ay;
      c=mix(vec3(.053,.054,.064)+.049*film,c,smoothstep(bumper,bumper+.011,z));
      c*=1.-.52*edge(z-.412,.0036,px);
    }
  }else if(kind==1.){
    float radius=length(vec2(x-(x<0.?-1.36:1.31),z-.319));
    float rubber=.082+.03*hemi+.015*sin(radius*714.);
    rubber+=.031*edge(radius-.254,.006,px)+.019*edge(radius-.292,.003,px);
    c=vec3(.94,.974,1.)*rubber*(.399+.601*smoothstep(.014,.117,z));
  }else if(kind==2.||kind==3.){
    c=vec3(.041,.046,.048)*hemi+.074*film;
    if(kind==3.)c+=.061*hemi;
  }else if(kind==4.||kind==5.){
    c=vec3(.957,.978,1.)*(.44*hemi+.107*edgeLight)+.411*film+spec;
    if(kind==5.)c*=.48;
  }else if(kind==6.)c=.497+.52*film;
  else if(kind==7.){
    c=vec3(.82,.823,.814)*(.811+.251*hemi);
    float side=y*sign(x);
    if(side<-.214)c=vec3(.084,.165,.37);
    else if(abs(st.y-.5)<.292&&abs(y)<.202){
      // A deliberately defocused registration with no legible text.
      float p=sin(y*141.+.93*cos(z*166.))+cos(201.*y-.5*sin(z*349.));
      float ink=.485+.115*sin(213.*y)+.137*p+.103*cos(291.*z);
      c*=mix(ink,.52,smoothstep(.009,.027,px));
    }
  }else if(kind==12.)c=film*.89;
  float tyreD=abs(x-(x<0.?-1.36:1.31));
  float shadow=(1.-smoothstep(.157,.468,tyreD))*(1.-smoothstep(.071,.20,z));
  c*=1.-.198*shadow;
  c*=1.-.124*cover;
  c*=1.-.32*(1.-smoothstep(.0,.181,z));
  displayColor=vec4(mix(clamp(c,.013,1.),vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57),1.);
}`;function zu(i,e,t,n){for(let{geometry:s,type:r,poses:a}of i)for(let{location:o,yaw:l,slope:c,color:u}of a){let h=parseInt(u.slice(1),16),f=new L(h>>16,h>>8&255,h&255).multiplyScalar(1/255),d=new xn({glslVersion:_n,side:Ze,toneMapped:!1,uniforms:{environment:{value:t},paint:{value:f},estate:{value:+(r==="estate")},sunMap:n.sunMap,hasSun:n.hasSun,bounceMap:n.bounceMap,hasBounce:n.hasBounce},vertexShader:Ms,fragmentShader:Pb}),g=new Ye(s,d),[b,m,p]=o;g.position.set(b,p,-m),g.rotation.set(0,l*Math.PI/180,Math.atan(c||0),"YZX"),r==="estate"&&(g.scale.x=1.066),g.name="parked-"+r,g.renderOrder=6,e.add(g)}}Ee();Ae();var Ib=`
precision highp float;
precision highp int;
uniform sampler2D environment;
uniform sampler2D interiors;
uniform sampler2D sunMap;
uniform float hasSun;
uniform vec3 cameraPosition;
flat in float kind;
in vec3 N;
in vec2 st;
in vec3 pos;
out vec4 displayColor;
${ws}

vec2 spherical(vec3 d){
  return vec2(.5+atan(d.x,-d.z)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
}
vec3 room(float id,vec3 d,float angle,float lod){
  vec2 uv=spherical(normalize(d));
  uv.x=fract(uv.x+angle);
  vec2 m=(vec2(mod(id,2.),floor(id*.5))+clamp(uv,.012,.988))*vec2(.5,.25);
  return textureLod(interiors,m,lod).rgb;
}
float line(float d,float w,float pixel){
  float aa=max(.0004,pixel*.57);
  return min(1.,w/aa)*(1.-smoothstep(max(.0,w-aa),w+aa,abs(d)));
}
float rand(float n){
  return fract((n*.753843+1.837)*fract(n*.31239));
}
vec3 displayRoom(float seed,vec2 tangent,vec3 n,float lod,bool cafe){
  vec2 p=vec2(dot(pos,vec3(n.z,0.,-n.x)),pos.y);
  vec2 through=vec2((st.x-.5)*1.93,pos.y-2.28)-tangent*1.71;
  float index=cafe?6.:7.;
  float turn=cafe?.351:.372;
  turn+=.081*(rand(seed+1.7)-.5);
  vec3 ray=vec3(through,-1.51);
  vec3 shop=room(index,ray,turn,max(.025,lod-.317));
  shop=pow(shop,vec3(1.47))*vec3(.883,.82,.77);
  if(!cafe){
    // Seen through the open aisle between the shelves and the windows.
    // Products sit behind a second plane so that shelf edges pass in
    // front of them when looking along the frontage.
    vec2 aisle=p-tangent*.655;
    float shelf=abs(fract(aisle.y/.391)-.5);
    float breakAt=smoothstep(.03,.092,abs(fract(aisle.x*.44)-.5));
    float low=1.-smoothstep(2.51,2.54,aisle.y);
    float ridge=(1.-smoothstep(.0,.099,shelf))*breakAt*low;
    shop*=1.-.52*ridge;
    shop+=vec3(.35,.239,.088)*ridge;
    vec2 light=p-tangent*1.18;
    float led=exp(-189.*abs(light.y-2.82));
    shop+=vec3(1.,.959,.86)*led;
  }
  return shop;
}
void main(){
  vec3 ray=cameraPosition-pos;
  float dist=length(ray);
  vec3 v=ray/max(.001,dist);
  vec3 n=normalize(N);
  if(dot(n,v)<0.)n=-n;
  float nv=max(.075,dot(n,v));
  vec3 r=reflect(-v,n);
  float glare=pow(1.-nv,3.);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  vec2 ground=vec2(pos.x,-pos.z)+vec2(.585,.65)*pos.y/.486;
  vec2 treeUV=(ground+vec2(25.,28.))/64.;
  float mask=1.-smoothstep(.412,.498,max(abs(treeUV.x-.5),abs(treeUV.y-.5)));
  float canopy=texture(sunMap,treeUV).r*hasSun*mask*(1.-smoothstep(2.,9.,pos.y));
  float beam=max(0.,dot(n,sun))*(1.-canopy*.92);
  float light=(.584+.19*n.y+.54*beam)*(.906+.094*smoothstep(.41,5.,pos.y));
  float type=mod(kind,10.);
  float seed=floor(kind*.1)+.52;
  float a=rand(seed),b=rand(seed+.61),f=rand(seed+1.2);
  float px=max(fwidth(st.x),fwidth(st.y));
  vec3 col;
  if(type<5.){
    vec2 tangent=vec2(dot(v,vec3(n.z,0.,-n.x)),v.y)/nv;
    float lod=clamp(log2(max(.01,dist*.056)),.32,2.4);
    vec3 reflection=textureLod(environment,spherical(r),lod+1.08).rgb*
      vec3(.701,.807,.916);
    if(type<2.){
      // Three lights per bay, a lower sash on selected enclosed balconies.
      vec2 uv=st-.5;
      float width=type<1.?2.271:.712;
      vec2 rear=uv*vec2(width,1.825)-tangent*1.345;
      vec3 interior=room(floor(a*6.),vec3(rear,-1.312),b,lod);
      interior*=vec3(.565,.543,.5)*(.483+.46*f);
      vec2 drape=uv-tangent*vec2(.12/width,.081);
      float folds=.74+.187*cos(drape.x*103.+sin(drape.y*1.667))+.094*sin(drape.x*67.);
      vec3 fabric=mix(vec3(.792,.782,.751),vec3(.558,.484,.413),f);
      float drawn=smoothstep(.093,.14,abs(drape.x)-.303*b+.034*sin(3.*drape.y+3.46*a));
      interior=mix(interior,fabric*folds*light*.897,drawn*smoothstep(.25,.283,a));
      float roller=smoothstep(.655,.69,f);
      float drop=smoothstep(.71-b*.947,.714-b*.947,drape.y);
      float slat=.71+.091*sin(drape.y*164.)*(1.-smoothstep(.011,.027,px));
      interior=mix(interior,vec3(.901,.89,.856)*slat*light,drop*roller);
      vec2 recess=min(st,1.-st);
      float edge=min(recess.x*width,recess.y*1.825);
      float seal=min(edge,.933);
      if(type<1.){
        float division=abs(abs(uv.x)-.167)*width;
        seal=min(seal,division*1.74+.013);
      }
      if(b>.736&&st.x<.67)seal=min(seal,abs(st.y-.747)*2.555+.009);
      float depth=.56+.44*smoothstep(.047,.208,edge);
      interior*=depth*(.84+.16*folds);
      float sky=smoothstep(.0,.3,r.y);
      float amount=.168+.144*sky+.435*glare+.081*f;
      col=mix(interior,reflection,amount);
      col+=.13*pow(max(0.,dot(r,sun)),63.);
      col*=1.-.281*line(seal-.061,.011,px);
      vec3 frame=mix(vec3(.914,.892,.819),vec3(.169,.192,.188),smoothstep(.72,.76,b))*light;
      frame*=.77+.23*smoothstep(.021,.055,seal);
      col=mix(frame,col,smoothstep(.041-px*.51,.054+px*.51,seal));
    }else{
      reflection=reflectStreet(pos,r,4.,lod+.047,reflection)*vec3(.871,.916,.972);
      vec3 inside=displayRoom(seed,tangent,n,lod,type==3.);
      float deep=min(min(st.x,1.-st.x),min(st.y,1.-st.y));
      float trans=.371+glare*.444;
      col=mix(inside,reflection,trans)*(.73+.269*smoothstep(.009,.058,deep));
      if(type==2.){
        float brand=max(line(st.y-.919,.069,px),line(st.y-.051,.024,px));
        col=mix(col,vec3(.152,.437,.193)*light,brand*.91);
      }
    }
  }else if(type==6.){
    // Heat-pump housings, radial grille and the compressor fan.
    vec2 center=(st-vec2(.375,.5))*vec2(1.36,1.);
    float d=length(center);
    float theta=atan(center.y,center.x);
    float oscillate=cos(theta*4.-d*4.)*.5+.5;
    float ring=line(abs(fract(d*16.)-.5),.12,px*14.);
    float bars=line(abs(fract(theta*2.544)-.5),.039,px*2.1);
    float grid=max(ring,bars);
    vec3 fan=vec3(.141,.161,.161)+.141*oscillate+.397*grid;
    fan=mix(fan,vec3(.561),1.-smoothstep(.053,.081,d));
    col=mix(fan,vec3(.842,.822,.758),smoothstep(.388,.43,d))*light;
    col*=1.-.231*line(st.x-.712,.014,px);
    if(st.x>.78&&st.x<.924&&st.y>.623&&st.y<.764)col*=vec3(.4,.611,.71);
  }else if(type==7.||type==8.){
    col=type==7.?vec3(.418,.41,.38)*light:vec3(.205,.222,.213)*light;
  }else{
    col=vec3(.767,.737,.684)*light;
  }
  displayColor=vec4(mix(clamp(col,.016,1.),vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57),1.);
}`;function Ou(i,e,t,n,s){let r=new xn({glslVersion:_n,side:Ze,toneMapped:!1,uniforms:{environment:{value:t},interiors:{value:s},sunMap:n.sunMap,hasSun:n.hasSun,bounceMap:n.bounceMap,hasBounce:n.hasBounce},vertexShader:Ms,fragmentShader:Ib});for(let{geometry:a,type:o}of i){let l=new Ye(a,r);l.name=o,l.renderOrder=7,e.add(l)}}Ee();Ae();var Db=`
precision highp float;
precision highp int;
uniform sampler2D sunMap;
uniform float hasSun;
uniform float scarlet;
uniform sampler2D petals;
uniform vec3 cameraPosition;
flat in float kind;
in vec3 local;
in vec3 N;
in vec2 st;
in vec3 pos;
out vec4 displayColor;

void main(){
  vec3 v=normalize(cameraPosition-pos),n=normalize(N);
  const vec3 sun=vec3(-.585,.486,.650);
  vec2 ground=vec2(pos.x,-pos.z)+vec2(.585,.65)*pos.y/.486;
  vec3 shadow=texture(sunMap,(ground+vec2(25.,28.))/64.).rgb;
  float cover=mix(shadow.g,shadow.b,smoothstep(5.,7.7,pos.y))*hasSun;
  float direct=max(.0,dot(n,sun))*(1.-cover*.88);
  float unlit=.51+.105*n.y;
  vec3 color=vec3(.143,.148,.135);
  vec2 uv=st*2.-1.;
  float size=length(uv);
  bool bud=kind==6.||kind==8.;
  vec2 chart=vec2(.5*(st.x+(bud?1.:0.)),st.y);
  vec4 pigment=texture(petals,chart);
  float mask=1.;
  if(bud||kind==4.||kind==5.){
    if(pigment.a<.16)discard;
    mask=smoothstep(.16,.62,pigment.a);
  }
  float seed=.5+.5*sin(dot(local,vec3(3.47,6.3,1.82))+pos.x*18.+pos.y*6.);
  float spec=pow(max(0.,dot(normalize(v+sun),n)),34.);
  if(kind<3.){
    float stone=.945+.085*sin(local.x*462.+local.z*5.);
    color*=kind==0.?stone:1.55;
    color+=.153*spec;
    if(kind==2.)color=vec3(.104,.066,.042);
  }else if(bud){
    float variation=.548+.721*pigment.g;
    vec3 ivory=mix(vec3(.951,.686,.251),vec3(.939,.905,.826),smoothstep(.0,.44,size));
    vec3 red=mix(vec3(.428,.032,.066),vec3(.887,.128,.213),smoothstep(.08,.84,size));
    color=mix(ivory,red,scarlet)*(kind==8.?.846:1.)*variation;
    direct=abs(dot(n,sun))*.45;
    unlit=.568+.186*seed;
  }else{
    color=pigment.rgb*vec3(.924,1.,.876)*(.69+seed*.304);
    color+=spec*.126;
    if(kind==5.)color=color*vec3(.89,1.,1.23)+.013;
    if(kind==7.)color=vec3(.165,.354,.047);
    if(kind==7.)color*=.574;
    direct=.65*direct+.21*abs(dot(n,sun));
  }
  float occlusion=.642+.334*smoothstep(.935,1.19,local.z);
  occlusion+=.275*smoothstep(.185,.242,-local.y);
  vec3 light=vec3(.845,.926,1.07)*unlit+vec3(1.07,1.,.79)*direct;
  displayColor=vec4(clamp(color*light*occlusion,.013,1.),mask);
}`;function ku(i,e,t,n){let s=[];for(let{geometry:r,type:a,poses:o}of i){r.computeBoundingBox();let l=new xn({glslVersion:_n,side:Ze,toneMapped:!1,alphaToCoverage:!0,uniforms:{petals:{value:n},scarlet:{value:+(a==="scarlet")},sunMap:t.sunMap,hasSun:t.hasSun},vertexShader:Ms,fragmentShader:Db});for(let[c,u,h]of o){let f=new Ye(r,l);f.position.set(c,h,-u),f.userData.bounds=r.boundingBox.clone().translate(f.position),f.name="Balcony "+a,f.renderOrder=3,e.add(f),s.push(f)}}return s}Ee();Ae();var Lb=`
attribute float finish;
uniform sampler2D sunMap;
uniform sampler2D groundLight;
uniform float hasSun;
uniform float hasGround;
varying vec3 tint;
void main(){
  mat4 world=modelMatrix*instanceMatrix;
  vec3 pos=(world*vec4(position,1.)).xyz;
  vec3 size=vec3(dot(world[0].xyz,world[0].xyz),dot(world[1].xyz,world[1].xyz),dot(world[2].xyz,world[2].xyz));
  vec3 n=normalize(mat3(world)*(normal/size));
  const vec3 sun=vec3(-.585,.486,.650);
  vec2 ground=(vec2(pos.x,-pos.z)+vec2(25.,28.))/64.;
  vec2 ray=ground-sun.xz*pos.y/sun.y/64.;
  float fade=1.-smoothstep(.418,.5,max(abs(ground.x-.5),abs(ground.y-.5)));
  float branches=texture2D(sunMap,ray).r*hasSun;
  vec3 pavement=texture2D(groundLight,ground).rgb*hasGround;
  float shadow=mix(1.,(1.-branches)*(1.-pavement.r),fade);
  float bot=.316+.684*smoothstep(-.012,.634,position.y);
  float seed=.5+.5*sin(dot(world[3].xz,vec2(6.7,31.76)));
  float sky=.53+.146*n.y+.20*position.y;
  float sunny=(.394+.536*abs(dot(n,sun)))*shadow;
  float herb=clamp(uv.x*1.21,.016,.638);
  vec3 green=mix(vec3(.416,.641,.19),vec3(.88,.85,.39),seed);
  if(finish==3.){
    green*=vec3(.829,.9,.946);
    float exposed=clamp(position.y+.32*dot(n,sun),0.,1.);
    bot*=.42+.594*exposed;
  }
  if(finish==5.)green=mix(green,vec3(1.84,.846,.193),smoothstep(.5,.71,uv.y));
  vec3 light=vec3(.81,.914,1.08)*sky+vec3(1.05,.94,.675)*sunny;
  vec3 blade=green*(herb+.086)*light*bot;
  blade*=1.-fade*(.2*pavement.g+.126*pavement.b);
  tint=mix(blade,vec3(.78,.82,.86),smoothstep(19.,161.,distance(cameraPosition,pos))*.57);
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`,Fb=`
varying vec3 tint;
void main(){
  gl_FragColor=vec4(clamp(tint,.012,1.),1.);
}`;function Bu(i,e,t,n){let s=new at({vertexShader:Lb,fragmentShader:Fb,toneMapped:!1,side:Ze,uniforms:{sunMap:t.sunMap,hasSun:t.hasSun,groundLight:{value:n},hasGround:{value:n?1:0}}}),r=[],a=new Ut;for(let{geometry:o,type:l,poses:c}of i){let u=new Map;for(let h of c){let[f,d]=h,g=f>17300?0:f<-12e3?1:d<-1e4?2:d>12400?3:4;u.has(g)||u.set(g,[]),u.get(g).push(h)}for(let h of u.values()){let f=new Wn(o,s,h.length);f.name="Verge "+l;for(let[d,[g,b,m,p,_,x,v]]of h.entries())a.position.set(g*.001,m*.001,-b*.001),a.rotation.y=p*Math.PI/180,a.scale.set(_*.001,v*.001,x*.001),a.updateMatrix(),f.setMatrixAt(d,a.matrix);f.computeBoundingSphere(),f.computeBoundingBox(),f.renderOrder=8,e.add(f),r.push(f)}}return r}Ee();Ae();Ee();Ae();var Vu=["lobby_mid","f1_hall","f2_hall","f3_hall","a3_living","a3_kitchen","a4_living","a4_kitchen","a3_bed5","a3_bed4","a4_bed1","a4_bed2","a3_entry","a4_hall","a3_bath","a4_bath","a3_util","a4_utility","lobby_entry","stair_g"];var Gu=i=>Number(i).toFixed(4),ac=(...i)=>"vec"+i.length+"("+i.map(Gu).join(",")+")";function Rt(i){let e=i.replace("_kitchen","_living").replace("a4_hall","a4_entry"),t=Mr[e]||[[9.38,14.01,6.2,8.1]],[n,s,r,a]=[0,1,2,3].map(o=>Math[o%2?"max":"min"](...t.map(l=>l[o])));return`cell=${Gu(Vu.indexOf(i))};eye=${ac(...wc[i].slice(0,2))};low=${ac(n,r)};high=${ac(s,a)};`}var Hu=`
uniform sampler2D roomMaps;
uniform float localMaps;
vec3 roomLight(vec3 reflected,float blur){
  float level=slab(pos.y);
  vec3 p=vec3(pos.x,-pos.z,pos.y-level);
  vec3 d=vec3(reflected.x,-reflected.z,reflected.y);
  float cell;
  vec2 low,high,eye;
  if(level<1. || (p.x>9.30&&p.y>6.17)){
    ${Rt("lobby_mid")}
    if(level>1.){
      ${Rt("f1_hall")}
      cell=level>9.?3.:level>6.?2.:1.;
    }else if(p.y>8.){
      ${Rt("stair_g")}high.y=11.6;low.x=11.32;
    }else if(p.x>12.5){${Rt("lobby_entry")}}
  }else if(p.y>=6.19){
    if(p.y>7.84&&p.x>8.24){${Rt("a3_util")}}
    else if(p.y>7.84&&p.x>4.29){${Rt("a3_bed4")}}
    else if(p.y>8.29||(p.y>7.84&&p.x>2.59)){${Rt("a3_bed5")}}
    else if(p.x<2.59){${Rt("a3_bath")}}
    else{${Rt("a3_entry")}}
  }else if(p.x<3.86){
    if(p.y>3.32){${Rt("a3_kitchen")}}
    else{${Rt("a3_living")}}
  }else if(p.x>11.90&&p.y>4.16){${Rt("a4_bath")}}
  else if(p.x<6.24&&p.y>5.09){${Rt("a4_utility")}}
  else if(p.y>4.49&&p.x>6.20){${Rt("a4_hall")}}
  else if(p.x>10.69){${Rt("a4_bed2")}}
  else if(p.x>7.46){${Rt("a4_bed1")}}
  else if(p.y>2.18){${Rt("a4_kitchen")}}
  else{${Rt("a4_living")}}
  vec3 lo=vec3(low,0.),hi=vec3(high,2.685);
  p=clamp(p,lo+.018,hi-.018);
  vec3 plane=mix(lo,hi,step(vec3(.0),d));
  vec3 t=abs(plane-p)/max(abs(d),vec3(.0001));
  float span=min(min(t.x,t.y),t.z);
  vec3 from=normalize(p+d*span-vec3(eye,1.60));
  vec2 uv=vec2(atan(from.x,from.y)*.15915494,asin(clamp(from.z,-1.,1.))*.31830989)+.5;
  float lod=clamp(blur,.0,4.);
  vec2 margin=vec2(1./256.,1./128.)*exp2(ceil(lod)-.91);
  vec2 corner=vec2(mod(cell,4.),7.-floor(cell*.25));
  return textureLod(roomMaps,(corner+clamp(uv,margin,1.-margin))*vec2(.25,.125),lod).rgb;
}
`;Ee();Ae();var Wu=`
uniform sampler2D streetMap;
uniform sampler2D sunMap;
uniform sampler2D rootMap;
uniform float hasRoots;
uniform float hasStreet;
uniform float hasSun;
float luminanceOf(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}

// At equal height on the light ray, the same leaf covers the pavement,
// garage, balcony or wall. Resolve the receiver's height before filtering
// so a tree below a balcony cannot cast a shadow onto the roof.
float leafShade(){
  vec2 p=vec2(pos.x,-pos.z)+vec2(.585,.650)/.486*pos.y;
  vec2 uv=(p+vec2(25.,28.))/64.;
  float fade=1.-smoothstep(.415,.499,max(abs(uv.x-.5),abs(uv.y-.5)));
  vec3 layer=texture(sunMap,uv).rgb;
  float cover=mix(layer.r,layer.g,smoothstep(.6,3.8,pos.y));
  cover=mix(cover,layer.b,smoothstep(4.23,7.68,pos.y));
  return clamp(cover,0.,1.)*fade*(1.-smoothstep(8.13,11.86,pos.y))*hasSun;
}

// Centred, colour calibrated Poly Haven reflectance scans. Wrap only after
// calculating the footprint. Seams have no influence on the mip selector.
vec3 scan(float id,vec2 coord){
  vec2 index=vec2(mod(id,3.),floor(id/3.));
  const float size=(62./64.)/3.;
  vec2 m=(index+.5)/3.+(fract(coord)-.5)*size;
  return (textureGrad(streetMap,m,dFdx(coord)*size,dFdy(coord)*size).rgb-.5)*hasStreet;
}
float coarse(vec2 uv){return luminanceOf(scan(7.,uv));}

#ifdef GLAZING
${ws}
// A ray reflected by a recessed living room also sees its own balcony.
// Intersect the actual ceiling, side return, light fitting and rail before
// sampling the more distant street. All intervals are floor-relative.
vec3 balconyBounce(vec3 light,vec3 ray,float pane){
  if(pos.y<3.55||pos.z<-.4||abs(pos.x-5.7)<1.9||pos.x>11.01)return light;
  bool left=pos.x<3.80;
  float floorY=slab(pos.y);
  float limit=left?2.10:1.65;
  float back=left?.50:0.;
  float wall=left?3.65:7.75;
  float direction=left?1.:-1.;
  float height=pos.y-floorY;
  float upper=step(0.,ray.y);
  float t=abs(upper*2.7-height)/max(.0003,abs(ray.y));
  vec3 hit=pos+t*ray;
  float across=left?hit.x:10.98-hit.x;
  float side=(wall-hit.x)*direction;
  float depth=min(limit-hit.z,min(across,side));
  float covered=smoothstep(-.018,.027,min(depth,hit.z-back+.17));
  float recess=clamp(min(side,hit.z-back),0.,1.4);
  vec3 ceiling=vec3(.584,.538,.489)*(.54+.45*recess+.081*upper);
  float spot=length(hit.xz-(left?vec2(1.82,1.20):vec2(9.30,.82)));
  ceiling+=vec3(.647,.55,.473)*(1.-smoothstep(.046,.089,spot))*upper;
  vec3 result=mix(light,ceiling,covered);
  float crossing=(wall-pos.x)/(abs(ray.x)<.00001?.00001:ray.x);
  float z=pos.z+crossing*ray.z;
  if(crossing>.066&&crossing<t&&direction*ray.x>.0&&z<1.65&&z>back-.06){
    float sideZ=height+ray.y*crossing;
    float opening=smoothstep(.04,.31,min(sideZ,2.7-sideZ));
    vec3 sideLight=vec3(.525,.434,.373)*(.61+.39*opening);
    if(!left&&z>.354&&z<1.14&&sideZ<2.49)sideLight*=.37;
    result=mix(result,sideLight,1.-smoothstep(1.63,1.665,z));
  }
  // Slim aluminium cap and clear glass of the balustrade.
  float crossRail=(limit-.05-pos.z)/max(.001,ray.z);
  float railY=height+ray.y*crossRail;
  float railX=pos.x+ray.x*crossRail;
  if(railX>(left?.05:7.75)&&railX<(left?4.05:10.93)&&
     crossRail>.05&&crossRail<t&&ray.z>.02){
    float below=(1.-smoothstep(.98,1.04,railY))*smoothstep(.02,.05,railY);
    result*=1.-below*vec3(.121,.061,.041);
    result*=1.-.618*(1.-smoothstep(.009,.027,abs(railY-1.034)));
  }
  return mix(light,result,pane);
}
void outerPane(inout vec3 rgb,inout float opacity,vec3 n,vec3 v,vec3 r,
               float edge,float outside,bool railing,float dist){
  // Slight thermal bow of a double glazed unit, including a weaker reflection
  // from its second surface. The variation stays with each actual pane.
  vec2 p=vec2(abs(n.z)>.66?pos.x:-pos.z,pos.y);
  vec2 spring=sin(p*vec2(4.61,2.44)+.71*sin(p.yx*2.83));
  vec3 along=vec3(n.z,0.,-n.x);
  vec3 bump=along*spring.x+vec3(0.,spring.y,0.);
  vec3 ray=normalize(r+bump*(railing?.0023:.0063));
  float blur=.012+smoothstep(7.,32.,dist)*.52;
  float id=(pos.x<.39&&abs(n.x)>.655)?1.:(pos.x>13.79&&abs(n.x)>.655)?2.:
           (pos.z< -8.)?3.:0.;
  vec3 reflected=reflectStreet(pos,ray,id,blur,district(ray,blur));
  if(!railing){
    vec3 ref2=normalize(ray+.0065*along+vec3(0.,.004,0.));
    vec3 second=reflectStreet(pos,ref2,id,blur+.69,reflected);
    reflected=mix(reflected,second,.147);
  }
  float skyReturn=smoothstep(.325,.72,ray.y);
  reflected=mix(reflected,fromSky(ray),.357*skyReturn);
  if(!railing&&id==0.)reflected=balconyBounce(reflected,ray,.943);
  // Very bright outside, much lower exposure behind the glass. The
  // blue-green absorption is weaker in the clear tempered railings.
  vec3 white=railing?vec3(.758,.861,.848):vec3(.571,.615,.674);
  vec3 tint=max(reflected*1.126-.088,vec3(.019))*white;
  float grazing=pow(max(0.,1.-dot(n,v)),2.6);
  float lower=1.-smoothstep(2.95,3.46,pos.y);
  float unit=.5+.5*sin(p.x*1.634+cos(p.y*1.11)*1.32);
  float density=railing?.164:mix(.685+.143*unit,.649,lower);
  float alpha=mix(density,.942,grazing);
  tint+=vec3(.016,.03,.031)*(1.-grazing);
  if(railing){
    // Tempered panels meet in a clear butt joint. Keep the seal beneath
    // the real metal cap and give the polished edges a slight green bias.
    float h=pos.y-slab(pos.y);
    float span=pos.x<4.2?1.:pos.z< -9.?1.235:1.06;
    float offset=pos.x<4.2?.05:pos.z< -9.?8.53:7.75;
    float side=abs(n.x)>.68?1.:0.;
    float u=mix((pos.x-offset)/span,(pos.z-(pos.x<4.2?.5:0.))/.794,side);
    float joint=(fract(u+.5)-.5)*mix(span,.794,side);
    float seam=band(joint,.0041);
    float flash=band(joint-.005,.0027);
    float gasket=1.-smoothstep(.0,.017,min(h-.054,1.022-h));
    tint*=1.-.56*gasket;
    tint+=vec3(.003,.017,.016);
    tint=mix(tint,vec3(.084,.211,.185),seam*.844);
    tint+=vec3(.39,.455,.423)*flash;
    float polish=1.-smoothstep(.0,.06,abs(joint));
    tint+=vec3(.071,.104,.104)*polish*smoothstep(-.4,.85,ray.y);
    alpha+=clamp(.17*flash+.37*seam+.22*gasket,0.,1.-alpha);
  }else{
    // At the head the clear pane looks back into the shadow of its
    // 130 mm reveal.
    float h=pos.y-slab(pos.y);
    float head=(1.-smoothstep(.0,.14,abs(h-2.418)))*smoothstep(3.55,3.8,pos.y);
    tint*=1.-.14*head;
  }
  float sun=dot(ray,normalize(vec3(-.585,.486,.650)));
  tint+=vec3(1.,.914,.758)*(.56*pow(max(0.,sun),113.)+1.6*pow(max(0.,sun),2061.));
  rgb=mix(rgb,tint,outside);
  opacity=mix(opacity,alpha,outside);
}
#else
float westGrade(float y){
  float grade=mix(.80,.35,clamp((y+8.50)/8.,0.,1.));
  grade=mix(grade,.135,clamp((y+.50)/5.,0.,1.));
  return mix(grade,.01,clamp((y-4.50)/4.60,0.,1.));
}
float streetGrade(vec2 xy){
  // The building side of the ramp stays level at the garage thresholds
  // before dropping to the footpath. The opposite kerb has another grade.
  float y=xy.y;
  if(xy.x<.05){
    if(y>=-.5)return westGrade(y)-.002;
    return mix(.792,.348,clamp((y+2.10)/1.60,0.,1.));
  }
  float east=.35-.215*clamp((y+1.20)/5.60,0.,1.)-.065*clamp((y-10.)/3.3,0.,1.);
  if(y>11.78)return mix(.010,east,clamp((xy.x-11.8)/2.4,0.,1.));
  if(xy.x>14.13){
    if(y>1.65)return east;
    return mix(.792,.35-.215*(2.85/5.6),clamp(y/1.65,0.,1.));
  }
  return .792;
}
float perimeter(vec2 p){
  // Footprint of the three setbacks. A tight band of contact occlusion is
  // narrower than a single texel of the terrain bake.
  vec2 a=abs(p-vec2(2.05,4.85))-vec2(2.05,6.95);
  vec2 b=abs(p-vec2(7.54,5.075))-vec2(3.44,6.725);
  vec2 c=abs(p-vec2(12.59,5.90))-vec2(1.61,5.90);
  return min(length(max(a,0.)),min(length(max(b,0.)),length(max(c,0.))));
}
vec3 limestone(vec3 c,vec2 uv,float dist){
  // Individual honed 600 x 300 mm stones with alternated headers. Remap
  // the inside of a scanned block, keeping grout on the survey grid.
  vec2 id=uv/vec2(.60,.30);
  id.x+=mod(floor(id.y),2.)*.5;
  float seed=hash(vec3(floor(id),4.6));
  vec2 local=fract(id)-.5;
  const vec2 patchSize=vec2(.386,.237);
  vec2 flip=vec2(seed<.5?-1.:1.,mod(seed*2.,1.)<.5?-1.:1.);
  vec2 q=vec2(.564,.158)+patchSize*local*flip+vec2(.057,.041)*(seed-.5);
  vec2 dx=dFdx(uv)/vec2(.60,.30)*patchSize;
  vec2 dy=dFdy(uv)/vec2(.60,.30)*patchSize;
  const float size=(62./64.)/3.;
  vec3 mineral=(textureGrad(streetMap,vec2(1./6.)+(q-.5)*size,dx*size,dy*size).rgb-.5)*hasStreet;
  float cloud=coarse(uv*.74);
  vec2 g=(.5-abs(local))*vec2(.60,.30);
  float joint=min(g.x,g.y);
  float groove=band(joint,.0031);
  float bevel=band(joint-.0051,.0026);
  float lip=(g.x<g.y?local.x:-local.y);
  float height=pos.y-streetGrade(vec2(pos.x,-pos.z));
  float wear=smoothstep(0.,.36,height);
  float level=luminanceOf(c);
  float indirect=.166*(1.-smoothstep(.172,.766,level));
  c+=vec3(.93,.938,.968)*indirect;
  c*=vec3(1.019,1.015,1.009);
  c*=1.+.548*mineral+.263*cloud+.085*(seed-.5)-.225*groove+.12*lip*bevel;
  float pores=grain(1.,uv*3.1,vec3(0.)).x;
  float close=1.-smoothstep(7.,29.,dist);
  float caulk=1.-smoothstep(.0,.023,max(0.,height));
  float base=1.-smoothstep(.01,.108,height+.038*cloud);
  // Fine mineral inclusions and joint edges stop short of the rubber seal.
  c*=1.+(.23*pores-.095*(1.-wear)-.118*base-.206*caulk)*close;
  c*=vec3(1.,.992,.979)*(1.+.129*coarse(uv*vec2(.17,.254)));
  c*=1.-.064*exp(-48.*abs(pos.y-3.405));
  return c;
}
// A narrow zone of bounced light and shadow at the actual facade returns.
// The opening extents and three slab levels come from build_structure.py.
float rebate(vec2 p,vec4 opening){
  vec2 d=max(opening.xy-p,p-opening.zw);
  return min(1.,length(max(d,0.)));
}
float reveal(vec3 n,float h){
  float x=pos.x,y=-pos.z;
  if(pos.y<3.41||pos.y>12.10||abs(n.y)>.3)return 1.;
  float d=1.;
  vec2 south=vec2(x,h),side=vec2(y,h);
  if(n.z>.88){
    if(abs(y+.5)<.023){
      d=min(rebate(south,vec4(.55,.22,2.65,2.50)),rebate(south,vec4(2.65,0.,3.45,2.50)));
    }else if(abs(y+1.65)<.023)d=rebate(south,vec4(4.35,.22,7.05,2.50));
    else if(abs(y)<.023){
      d=min(rebate(south,vec4(8.82,.22,10.12,2.50)),rebate(south,vec4(8.02,0.,8.82,2.5)));
      d=min(d,rebate(south,vec4(11.60,.22,13.60,2.45)));
    }
  }else if(n.x<-.88&&abs(x)<.023){
    d=min(rebate(side,vec4(2.68,.22,3.68,2.45)),rebate(side,vec4(7.53,1.62,8.13,2.25)));
    d=min(d,rebate(side,vec4(8.9,.22,10.9,2.45)));
  }else if(n.x>.88&&abs(x-14.2)<.023){
    d=min(rebate(side,vec4(4.2,1.62,4.8,2.25)),rebate(side,vec4(6.45,.22,7.95,2.45)));
  }else if(n.z<-.88&&abs(y-11.80)<.023){
    d=rebate(south,vec4(5.29,.22,7.29,2.45));
  }
  float lip=(1.-smoothstep(.0,.013,d))*.087;
  float occlusion=(1.-smoothstep(.0,.132,d))*.046;
  float drip=(1.-smoothstep(.0,.076,d))*step(h,.22);
  return 1.+lip-occlusion-.153*drip;
}
vec3 exteriorCeiling(vec3 c,vec3 n,float h){
  if(n.y>-.84||h<2.608||pos.y<6.21)return c;
  bool left=pos.x<4.1;
  bool right=pos.x>=7.75&&pos.x<=11.00;
  bool back=right&&pos.z< -10.3;
  float outer=back?11.8:(left?2.10:1.65);
  float depth=(back?-pos.z:pos.z);
  float reach=depth-(back?10.3:(left?.5:.0));
  if((!left&&!right)||reach<0.||depth>outer+.015)return c;
  float side=left?3.65-pos.x:(back?min(pos.x-8.53,11.-pos.x):pos.x-7.75);
  float space=left&&side<0.?depth-1.65:min(reach,side);
  float margin=min(outer-depth,back?1.:(left?pos.x:10.98-pos.x));
  float d=length(pos.xz-(back?vec2(9.76,-11.04):left?vec2(1.82,1.20):vec2(9.30,.82)));
  float edge=smoothstep(.04,.63,margin);
  float gap=band(margin-.047,.0054);
  // Light rolls off towards the deep joint, with a warm return from
  // the exposed paving and a softer pool around each recessed lamp.
  c*=1.02-.066*edge-.127*(1.-smoothstep(.0,.31,space))-.29*gap;
  c+=vec3(.143,.118,.089)*exp(-9.8*d)+.052*band(margin-.038,.004);
  return c;
}
vec3 mineralRender(vec3 c,vec3 n,vec2 uv,float dist){
  float shade=1.-smoothstep(.28,.70,luminanceOf(c));
  c+=vec3(.112,.111,.117)*shade;
  float brushed=coarse(uv*vec2(.28,.506));
  float blotches=coarse(uv*.118+vec2(.08,.58));
  float grit=grain(1.,uv*3.81,vec3(0.)).x;
  float run=coarse(uv*vec2(1.23,.139)+.65);
  float top=1.-smoothstep(0.,.53,abs(pos.y-12.31));
  float amount=1.+.151*brushed+.177*blotches+.085*run-.076*top;
  // Drip grooves just below coping, soft contact under the cantilevers.
  float fromTop=12.56-pos.y;
  float eave=1.-smoothstep(.0,.05,fromTop);
  float nearest=abs(mod(pos.y-3.40+1.45,2.90)-1.45);
  float under=1.-smoothstep(0.,.115,nearest);
  float bay=1.-smoothstep(.06,.68,min(abs(pos.x-3.65),abs(pos.x-7.75)));
  amount*=1.-eave*.139-under*bay*.123;
  amount+=grit*.207*(1.-smoothstep(5.,25.,dist));
  float facing=abs(pos.x-14.2)<.03||abs(pos.x)<.03?1.:0.;
  float darker=.045*(1.-shade)*(.48+.52*facing);
  float h=mod(pos.y-3.60+.126,2.90)-.126;
  amount*=reveal(n,h);
  float edge=min(abs(h-2.70),abs(h+.20));
  float projected=step(.49,pos.z)*step(3.43,pos.y);
  float ledge=(1.-smoothstep(.0,.017,edge))*projected;
  amount+=.064*ledge;
  vec3 colour=c*amount*vec3(1.013,.998,.956)*(1.-darker);
  return exteriorCeiling(colour,n,h);
}
vec3 paving(vec3 c,vec2 source,float style,float dist){
  vec2 street=pos.xz;
  float id=style==6.?1.:style==20.?2.:3.;
  float size=id==1.?2.50:id==2.?1.80:2.45;
  vec3 chips=scan(id,source/size);
  float dust=coarse(street*.18);
  float fine=luminanceOf(scan(5.,street*.81));
  // The atlas encodes large scale energy and recesses. Keep the
  // reflectance of each stone independent of its sun visibility.
  vec3 slab=style==21.?vec3(.673,.65,.617):style==6.?vec3(.769,.71,.64):vec3(.69,.65,.602);
  c=mix(slab,c*1.11+.111,.363);
  if(style==6.){
    // Occasional wheel tracks and worn colour near the garage entrances.
    vec4 delta=abs(abs(pos.x-vec4(2.06,5.75,9.12,12.58))-.766);
    float wheel=min(min(delta.x,delta.y),min(delta.z,delta.w));
    float wear=(1.-smoothstep(.024,.219,wheel+dust*.22))*smoothstep(-.4,.4,pos.x)*
           smoothstep(-1.,1.,pos.z)*(1.-smoothstep(4.,8.,pos.z));
    c*=1.-.092*wear;
  }
  float edge=min(abs(pos.x+4.40),abs(pos.z-9.60));
  if(style==21.)edge=min(abs(pos.x+7.),abs(pos.x+14.13));
  float lip=1.-smoothstep(.011,.096,edge+.11*dust);
  float weathering=.268*coarse(street*vec2(.396,.305))+.177*dust;
  float micro=1.-smoothstep(3.,16.,dist);
  if(style!=21.){
    float wall=perimeter(vec2(pos.x,-pos.z));
    float seam=1.-smoothstep(.006,.026,wall+.017*fine);
    float joint=1.-smoothstep(.0,.21,wall+.064*weathering);
    c*=1.-.317*seam-.162*joint;
  }
  // Aggregate in the gaps remains dark even when the hard faces catch sun.
  float recess=1.-smoothstep(-.278,-.029,luminanceOf(chips));
  return c*(1.+.84*chips+weathering+.48*micro*fine-.212*lip-.085*recess);
}
vec3 bitumen(vec3 c,vec2 p,float style,float edge,float dist){
  vec2 uv=pos.xz;
  float road=style==22.?1.:0.;
  float noise=coarse(uv*.12);
  float dust=coarse(uv*vec2(.42,.083)+.47);
  vec3 weather=scan(5.,uv*vec2(.213,.254));
  vec3 grains=scan(4.,p/6.26);
  float detail=1.-smoothstep(3.,21.,dist);
  float ca=abs(pos.x+10.55);
  float curb=3.48-ca;
  float track=1.-smoothstep(.1,.52,abs(abs(ca-1.74)-.777)+dust*.33);
  float side=(1.-smoothstep(.07,.59,curb+dust*.63))*road;
  float falloff=smoothstep(.04,.331,luminanceOf(c));
  // Recover the diffusely lit aggregate even in the block's shadow.
  vec3 dry=mix(vec3(.553,.532,.507),vec3(.415,.403,.395),road);
  c=mix(dry,c+.173,.378);
  c*=1.+.36*weather+.65*grains+.235*dust+.26*noise-.074*track*road;
  c+=vec3(.045,.044,.043)*edge*(.51+.49*falloff);
  if(side>.005){
    vec3 grit=scan(8.,uv*.42);
    c=mix(c,(grit+.29)*vec3(1.16,1.04,.826),side*clamp(.358+1.16*dust,0.,.716));
    c*=.77+.23*smoothstep(.0,.11,curb);
  }
  float crumb=luminanceOf(scan(5.,uv*.96));
  c+=crumb*.31*detail;
  return c;
}
vec3 lawn(vec3 c,vec2 p){
  float height=coarse(p*.1);
  float drought=coarse(p*.033+.57);
  vec3 turf=scan(6.,p*.176);
  float blades=luminanceOf(scan(6.,p*.675));
  vec3 gravel=scan(8.,p*.41+height*.09);
  float amount=clamp(.31+height*.812+drought*1.65+turf.r*.726,.01,.956);
  vec3 color=mix(vec3(.26,.375,.138),vec3(.595,.505,.313),amount);
  float brightness=luminanceOf(c);
  return color*(.473+1.22*brightness)*(1.+turf+gravel*.615+blades*.489+height*.294);
}
vec3 outsideSurface(vec3 c,vec3 n,vec3 refl,vec2 uv,vec2 source,float style,float edge,float dist){
  vec2 xy=vec2(pos.x,-pos.z);
  if(hasStreet<.5){
    // A missing colour texture is independent of the light bake. Preserve
    // the original geometry, shadowing and contact on a failed transfer.
    if(hasGround>.5&&n.y>.69&&pos.y<1.46&&
       (style==11.||style==6.||style==8.||style==12.||(style>=20.&&style<=23.))){
      vec2 uv=(vec2(pos.x,-pos.z)+vec2(25.,28.))/64.;
      float fade=1.-smoothstep(.415,.499,max(abs(uv.x-.5),abs(uv.y-.5)));
      vec3 shade=texture(groundLight,uv).rgb*fade;
      float sunLoss=1.-(1.-shade.r)*(1.-leafShade());
      if(style==11.)c*=(1.-vec3(.316,.295,.186)*sunLoss)*(1.-.54*shade.g);
      else c*=1.-.076*sunLoss-.112*shade.b-.42*shade.g;
    }
    return c;
  }
  bool adjacent=exterior>.9;
  bool stone=style==7.;
  bool skin=style==1.&&(pos.x<.138||pos.x>14.061||pos.z>-.12||pos.z< -11.661||pos.z< -11.3&&pos.x>8.3&&pos.x<11.15);
  bool finish=stone||skin||style==83.||style==91.||style==92.;
  if(!adjacent&&!finish)return c;
  float shadow=leafShade();
  float before=luminanceOf(c);
  if(stone)c=limestone(c,source,dist);
  else if(skin)c=mineralRender(c,n,uv,dist);
  else if(style==6.||style==20.||style==21.)c=paving(c,source,style,dist);
  else if(style==8.||style==22.)c=bitumen(c,source,style,edge,dist);
  else if(style==11.)c=lawn(c,xy);
  else if(style==12.){
    float seam=abs(fract(pos.z+.50)-.5);
    float chip=luminanceOf(scan(5.,pos.xz*1.34));
    c=(c+.035)*(1.+.52*chip+.364*coarse(pos.xz*.61)-.39*band(seam,.007));
  }else if(style==83.){
    vec3 coat=district(refl,4.2);
    float highlight=.5+.5*refl.y;
    c+=coat*(.032+edge*.091)+vec3(.968,.985,.99)*(.011+.031*highlight);
    float slat=fract((pos.y-.85)*10.);
    float rib=abs(slat-.5);
    float width=fwidth(pos.y)*10.;
    float roll=1.-smoothstep(.071,.451,width);
    float along=sin(pos.x*1.07+refl.x*3.1)*.52+.48;
    float sheen=(.77+.23*along)*(.48-slat);
    float crown=1.-smoothstep(.013,.085,abs(rib-.304));
    float shade=1.-smoothstep(.011,.096,3.05-pos.y);
    vec4 delta=abs(pos.x-vec4(2.05,5.65,9.13,12.44))-vec4(1.45,1.45,1.45,1.36);
    float jamb=1.-smoothstep(.0,.113,min(min(abs(delta.x),abs(delta.y)),min(abs(delta.z),abs(delta.w))));
    float glint=smoothstep(.034,.482,refl.y)*smoothstep(.0,.61,along);
    c+=vec3(.070,.075,.078)*(.57*sheen+.31*crown+.455*glint)*roll;
    float stain=coarse(uv*vec2(.73,.216));
    c*=1.+.138*stain*(1.-smoothstep(.88,1.52,pos.y));
    c*=1.+.154*coarse(uv*vec2(.213,1.84))-.19*jamb-.134*shade;
    c*=1.-.17*(1.-smoothstep(.804,.864,pos.y));
  }else if(style==39.){
    float deposit=coarse(uv*.108);
    float runs=coarse(uv*vec2(.394,.07)+.25);
    float dust=coarse(uv*vec2(.52,.46));
    float weather=.7-.36*smoothstep(1.,15.,pos.y);
    c*=vec3(1.012,.992,.962)*(1.+weather*(.778*deposit+.64*runs+.78*dust));
  }
  // Diffuse sky fill is cooler in the penumbra; only the direct sun is
  // occluded. The baked shadows of the neighbouring blocks already carry
  // part of this loss, so avoid multiplying those edges twice.
  if(adjacent&&hasGround>.5&&pos.y<1.46&&n.y>.69&&
     (style==11.||style==6.||style==8.||style==12.||(style>=20.&&style<=23.))){
    vec2 sampleUV=(xy+vec2(25.,28.))/64.;
    float fade=1.-smoothstep(.414,.5,max(abs(sampleUV.x-.5),abs(sampleUV.y-.5)));
    vec3 light=texture(groundLight,sampleUV).rgb*fade;
    float obscured=1.-(1.-light.r)*(1.-shadow);
    float ambient=max(.096,1.-.612*light.g-.33*light.b);
    if(style==11.||style==23.)ambient*=1.-hasRoots*fade*texture(rootMap,sampleUV).r;
    float radius=max(abs(sampleUV.x-.5),abs(sampleUV.y-.5));
    if(radius>.308&&hasRoots>.5){
      vec2 broadUV=(xy+vec2(89.,92.))/192.;
      vec2 distant=texture(rootMap,broadUV).gb;
      float farFade=1.-smoothstep(1.33,1.495,radius);
      float blend=smoothstep(.308,.443,radius);
      obscured=mix(obscured,distant.r*farFade,blend);
      ambient=mix(ambient,1.-.718*distant.g*farFade,blend);
    }
    float sun=1.-obscured;
    float glitter=pow(max(0.,dot(refl,normalize(vec3(-.585,.486,.650)))),17.);
    c*=ambient*(1.-vec3(.434,.383,.305)*obscured);
    c+=sun*glitter*vec3(.152,.136,.111);
    if(style==6.||style==20.)c*=vec3(1.019,1.003,.969);
    return c;
  }
  float sunFacing=smoothstep(.01,.37,dot(n,normalize(vec3(-.585,.486,.650))));
  float direct=smoothstep(.13,.5,before);
  if(style==11.)direct=.75;
  if(style==83.)direct=.52;
  if(style==8.||style==22.)direct=.37+.63*smoothstep(.16,.403,before);
  if(style==35.||style==86.||style==85.)direct=.11;
  float visible=shadow*sunFacing*(.058+.942*direct);
  if(stone||skin){
    float bounce=.022*smoothstep(-.84,.93,n.x)*direct;
    c+=vec3(.994,.939,.917)*bounce;
  }
  return c*(1.-vec3(.439,.381,.29)*visible);
}
#endif
`;var qu=`
uniform sampler2D sky;
vec3 fromSky(vec3 d) {
  float u = .5 + atan(d.x,-d.z) * .15915494309;
  float v = .5 + asin(clamp(d.y,-1.,1.)) * .31830988618;
  // At the rear meridian U wraps by one full turn. Ignore that jump when
  // selecting mip levels, otherwise a dashed line crosses the sky.
  vec2 st=vec2(u,clamp(2.*v-1.,.01,.999));
  vec2 dx=dFdx(st),dy=dFdy(st);
  dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
  return textureGrad(sky,st,dx,dy).rgb;
}`,Xu=`
varying vec3 worldDir;
void main(){
  worldDir=position;
  vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=p.xyww;
}`,ju=qu+`
uniform float studio;
varying vec3 worldDir;
void main(){
  vec3 d=normalize(worldDir);
  vec3 sun=fromSky(d);
  float ca=dot(d,normalize(vec3(-.585,.486,.650)));
  float bright=pow(max(0.,ca),12.);
  float blue=max(0.,sun.b-sun.r);
  vec3 noon=sun*vec3(1.034,1.067,1.061)+vec3(-.074,.039,.081)*blue;
  vec3 glare=vec3(1.,.96,.882)*(.137*bright+.163*pow(max(0.,ca),83.));
  sun=min(vec3(1.),noon+glare+vec3(.93,.916,.886)*smoothstep(.99989,.999982,ca));
  vec3 below=mix(vec3(.58,.65,.60),vec3(.76,.81,.82),smoothstep(-.04,.01,d.y));
  gl_FragColor=vec4(mix(mix(below,sun,smoothstep(-.02,.08,d.y)),vec3(.69,.64,.625),studio),1.);
}`,Yu=`
precision highp float;
precision highp int;
in vec3 position;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec4 shade;
in vec4 stone;
in vec2 data;
// Evaluate UV derivatives at pixel centres. Centroid interpolation makes
// the sampling footprint vary on the diagonal of an MSAA quad.
out vec2 tile;
flat out vec4 kind;
out vec2 original;
out vec3 surface;
out vec3 pos;
out vec3 N;
void main(){
  tile=uv;
  kind=vec4(data,stone.w,shade.w);
  original=((shade.xz+shade.yw*256.)*255.-32768.)/1024.;
  surface=shade.xyz;
  pos=(modelMatrix*vec4(position,1.)).xyz;
  N=normalize(mat3(modelMatrix)*(stone.xyz*2.-1.));
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`,Ku=`
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec3 cameraPosition;
uniform mat4 modelMatrix;
out vec4 displayColor;
`+qu+Mc+`
#include <tonemapping_pars_fragment>
uniform sampler2D lightmap;
uniform sampler2D detail;
uniform sampler2D printMap;
uniform sampler2D textileMap;
uniform float hasTextiles;
uniform float hasPrints;
uniform sampler2D finishMap;
uniform float hasFinish;
uniform sampler2D environment;
uniform sampler2D groundLight;
uniform sampler2D planterMap;
uniform float hasPlanters;
uniform float hasGround;
uniform float core;
uniform float studio;
uniform float isPressed;
uniform float leverAngle;
uniform float cabinHeight;
uniform float exterior;
uniform float clipHeight;
in vec2 tile;
flat in vec4 kind;
in vec2 original;
in vec3 surface;
in vec3 pos;
in vec3 N;

// Y stores the detail in the albedo; the chroma offsets store the XY
// components of Poly Haven normals. The gutter makes adjacent tiles independent.
vec3 grain(float style,vec2 materialUV,vec3 norm){
  float id=(style==14.||style==18.)?11.:style==19.?2.:style>=20.?style-8.:style-1.;
  float size=id==0.?2.45:id==1.?3.1:id==2.?(style==19.?.9:1.45):id==3.?1.2:
      id==4.?.27:id==5.?2.50:id==6.?1.2:id==7.?6.05:id==8.?2.:id==9.?1.5:id==10.?2.:id==11.?2.4:
      id==12.?1.80:id==13.?2.45:id==14.?6.26:2.20;
  vec2 v=materialUV/size;
  vec2 up=vec2(4.);
  vec2 index=vec2(mod(id,4.),floor(id/4.));
  vec2 scale=vec2(512./532.)/up;
  vec2 coord=(index+vec2(.5))/up+(fract(v)-.5)*scale;
  vec3 tex=textureGrad(detail,coord,dFdx(v)*scale,dFdy(v)*scale).rgb;
  float luma=dot(tex,vec3(.299,.587,.114));
  return vec3(luma-.5,tex.r-luma,tex.b-luma);
}
// The light atlas includes 7-9 pixels of padding between neighbouring
// charts. At very oblique incidence a full mip footprint would mix unrelated
// walls, especially on the narrow underside of each opening.
vec3 lightingAtlas(sampler2D radiance,vec2 uv,float resolution) {
  vec2 gx=dFdx(uv),gy=dFdy(uv);
  float limit=3.45/resolution;
  gx*=min(1.,limit/max(length(gx),1e-8));
  gy*=min(1.,limit/max(length(gy),1e-8));
  return textureGrad(radiance,uv,gx,gy).rgb;
}
float hash(vec3 p){
  vec3 p3=fract(p*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float band(float x,float edge){
  float aa=clamp(fwidth(x),.00024,.08);
  float thickness=1.-smoothstep(edge-.45*aa,edge+.45*aa,abs(x));
  return thickness*min(1.,edge*2./aa);
}
float grout(vec2 uv,vec2 dim,float width,bool stagger){
  if(stagger)uv.x+=mod(floor(uv.y/dim.y),2.)*dim.x*.5;
  vec2 g=(fract(uv/dim+.5)-.5)*dim;
  return max(band(g.x,width),band(g.y,width));
}
// The same probe that bounds the property is used both in handrails and
// window glass. Apply parallax compensation near the street, then blend to
// the far sky above the apartment blocks.
vec3 district(vec3 r,float gloss){
  // Intersect a reflected ray with the street, the opposite façades and
  // the ground plane. Their apparent position changes with the observer.
  vec3 center=vec3(7.10,5.75,-4.85);
  vec3 rel=pos-center;
  vec3 d=r;
  if(exterior<.91&&studio<.5){
    vec3 reach=mix(vec3(-21.0,-.10,-30.0),vec3(28.,24.,32.),step(vec3(0.),r));
    vec3 travel=abs(reach-pos)/max(abs(r),vec3(.0005));
    float t=min(min(travel.x,travel.y),travel.z);
    d=normalize(r+rel/max(t,2.0));
  }
  vec2 uv=vec2(.5+atan(d.x,-d.z)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
  vec3 local=textureLod(environment,uv,gloss).rgb;
  return mix(local,fromSky(r),smoothstep(.38,.75,d.y));
}
float slab(float y){
  return y<3.56?.25:y<6.46?3.60:y<9.36?6.50:9.40;
}
${Hu}
float lineSpot(float dx,float y,float a){
  vec3 l=vec3(dx,y,a);
  return max(0.,a+.08)/pow(.145+dot(l,l),1.25);
}
// Recessed spot positions match build_core.py. The lightmaps carry the
// indirect light and large-scale shadows. Add direct response at grazing
// angles, plus a subtle ceiling bounce and roughness-dependent hotspots.
float downlight(vec3 p,float h){
  float z=2.69-h;
  float dz=p.z+7.15;
  return lineSpot(10.0-p.x,dz,z)+lineSpot(11.17-p.x,dz,z)
        +lineSpot(12.34-p.x,dz,z)+lineSpot(13.45-p.x,dz,z);
}
vec3 plaster(vec3 light,vec3 norm,vec3 v,vec2 uv,float h){
  float ceiling=step(.73,abs(norm.y));
  float luma=dot(light,vec3(.26,.64,.10));
  float direct=min(1.,.50*downlight(pos,h));
  float b=clamp(.509+.318*luma,.39,1.05)+direct*.085;
  b=mix(b,.473+luma*.328,ceiling);
  float nearEdge=min(abs(pos.x-9.45),min(abs(pos.z+8.),abs(pos.z+6.30)));
  if(abs(norm.x)>.8)nearEdge=min(abs(pos.z+8.),abs(pos.z+6.30));
  if(abs(norm.z)>.8)nearEdge=min(abs(pos.x-9.45),abs(pos.x-13.85));
  float recess=1.-smoothstep(.01,.34,nearEdge);
  float base=1.-smoothstep(0.,.3,h);
  float cove=1.-smoothstep(0.,.32,abs(2.69-h));
  b-=.051*recess+.068*base+.044*cove*(1.-ceiling);
  // A hint of reflected light on the fine corner of the plaster reveal.
  float seam=min(nearEdge,abs(2.694-h));
  b+=.072*exp(-245.*seam)*(1.-ceiling);
  b+=.008*clamp(h-.5,0.,1.5);
  // Narrow trim and switch plates are smaller than a lightmap texel.
  // Their contact shadow follows the actual face of the wall.
  vec2 point=vec2(pos.x,h);
  float occlusion=0.;
  float frame=20.;
  if(abs(norm.x)>.85&&abs(pos.x-9.45)<.014&&pos.y>3.6){
    frame=max(abs(-pos.z-7.20)-.512,h-2.112);
    occlusion=length(max(abs(vec2(-pos.z,h)-vec2(6.584,1.300))-vec2(.034,.053),0.));
  }else if(abs(norm.z)>.85&&abs(pos.z+6.30)<.014){
    if(pos.y>3.6){
      frame=max(abs(pos.x-10.4)-.512,h-2.112);
      occlusion=length(max(abs(point-vec2(9.784,1.300))-vec2(.034,.053),0.));
    }else occlusion=10.;
    float sw=min(abs(pos.x-11.4425),abs(pos.x-13.4025));
    occlusion=min(occlusion,length(max(vec2(sw,abs(h-1.063))-vec2(.0425),0.)));
  }else if(abs(norm.z)>.85&&abs(pos.z+8.)<.012){
    frame=max(abs(pos.x-10.12)-.602,h-2.305);
    occlusion=length(max(abs(point-vec2(10.911,1.067))-vec2(.056,.114),0.));
  }else occlusion=10.;
  b-=.129*exp(-120.*occlusion)+.092*exp(-85.*max(0.,frame));
  // A brushed, matte finish. Grain remains finer than the stone skirting.
  vec3 plasterGrain=grain(1.,uv*1.94,norm);
  b+=.045*plasterGrain.x+.067*plasterGrain.y+.011*(hash(floor(pos*920.))-.5);
  b+=.08*grain(1.,uv*6.35,norm).x;
  vec3 target=mix(vec3(1.,.926,.848),vec3(1.,.91,.826),ceiling)*b;
  float spot=length(vec2(min(abs(pos.x-13.45),min(abs(pos.x-12.34),min(abs(pos.x-11.17),abs(pos.x-10.)))),pos.z+7.15));
  target+=vec3(1.,.90,.81)*ceiling*(.40*exp(-8.*spot)+.12*exp(-22.*spot));
  return mix(target,light,.174);
}
// A continuous coat of plaster covers the brick, the floor slab and the
// thin returns around the stairwell. The flight pitches differ on the ground
// floor. Follow each one when shading the skirting and underside above it.
vec3 stairPlaster(vec3 baked,vec2 uv,vec3 norm){
  float x=pos.x,y=-pos.z,z=pos.y;
  bool east=x>12.60;
  float turn=smoothstep(10.24,10.48,y);
  float treadSide=.5+.5*clamp((x-12.60)/.83,-1.,1.);
  float ground=east?3.60-.1675*clamp((y-8.01)/.28+.5,0.,9.):
                    .25+.1675*clamp((y-8.29)/.28+.5,0.,8.);
  float upper=east?6.50-.171*clamp((y-8.57)/.28+.5,0.,7.):
                   3.60+.17*clamp((y-8.57)/.28+.5,0.,7.);
  ground=mix(ground,mix(1.59,2.0925,treadSide),turn);
  upper=mix(upper,mix(4.79,5.303,treadSide),turn);
  float nearFlight=min(abs(z-ground+.045),min(abs(z-upper+.045),abs(z-upper-2.855)));
  float corner=min(abs(11.45-y),min(abs(x-11.35),abs(x-13.85)));
  if(abs(norm.x)>.7)corner=abs(11.45-y);
  else corner=min(abs(x-11.35),abs(x-13.85));
  float reach=clamp((y-8.0)/3.45,0.,1.);
  float b=.831-.121*reach+.014*norm.z;
  b-=.125*exp(-5.*nearFlight)+.053*exp(-5.*corner)+.067*exp(-9.*abs(12.1-z));
  b+=.044*exp(-340.*corner)+.018*smoothstep(2.5,4.6,z);
  b+=grain(1.,uv*1.95,norm).x*.107+grain(1.,uv*6.35,norm).x*.076+
    .012*(hash(floor(pos*920.))-.5);
  float slabDist=min(abs(z-3.49),min(abs(z-6.39),abs(z-9.29)));
  float weight=.145*smoothstep(.15,.43,slabDist);
  return mix(vec3(1.,.934,.869)*b,baked,weight);
}
vec3 satin(vec3 r,vec3 norm,vec3 v,float h,float gloss){
  // Rough brushed nickel reflects the opposite wall, door and window.
  // Intersect the actual planes to keep the highlights tied to the eye.
  float t=clamp((-pos.z-6.30)/max(.001,r.z),0.,7.);
  vec3 at=pos+r*t;
  float y=h+r.y*t;
  float lit=.32+.24*smoothstep(-.4,2.1,y)+.12*smoothstep(12.,14.,at.x);
  float door=(1.-smoothstep(.23,.94,abs(at.x-10.4)))*(1.-smoothstep(1.7,2.75,y));
  lit-=.132*door;
  lit+=.112*(1.-smoothstep(0.,1.15,abs(y-.01)));
  // Horizontal brushed reflections broaden a highlight along the grain.
  lit+=.111*exp(-3.2*abs(y-2.37))+.113*exp(-3.6*abs(y-1.10));
  // Shallow crowns in a brushed steel panel broaden reflections of the
  // ceiling lamps into horizontal lines. The glints follow the viewer.
  float glint=h+.24*r.y+.038*sin(12.*pos.x+1.4*pos.z);
  lit+=.114*exp(-15.*abs(glint-2.057))+.116*exp(-19.*abs(glint-1.875))
    +.055*exp(-13.*abs(glint-1.278))-.063*exp(-10.*abs(glint-1.015));
  lit+=.07*exp(-8.*abs(h-.48))-.17*exp(-11.*abs(h));
  lit-=.058*exp(-2.5*abs(y-.58));
  float relief=abs(norm.z);
  lit=mix(lit*.74+.15*abs(r.x),lit,relief);
  // The softly rolled edges and grain stay with each panel, while
  // reflections of the light and opposite wall remain in the landing.
  vec3 localPos=pos-modelMatrix[3].xyz;
  float span=mod(localPos.x-9.656,.464);
  float crease=min(span,.464-span);
  lit-=.074*exp(-94.*crease);
  lit+=.119*exp(-94.*abs(crease-.012));
  float banding=.027*sin(r.y*26.+r.x*3.7)+.018*sin(r.y*43.+r.x*3.1);
  float brush=hash(floor(localPos*vec3(18.,1510.,12.)))-.5;
  lit+=banding+.024*brush-.046+.029*sin(pos.x*8.+1.9*r.x);
  float highlight=.18*smoothstep(.03,1.,max(0.,r.y))+.09*exp(-8.*abs(r.x-.7));
  lit+=highlight+.24*pow(1.-abs(dot(v,norm)),4.);
  vec3 base=vec3(1.,.895,.786)*lit;
  float l=min(1.,max(0.,r.y))*smoothstep(-.2,.3,r.z);
  base+=.052*exp(-2.51*abs(y-1.10))+.021*exp(-2.*abs(y-.58));
  return base+.084*l;
}
vec3 unpackRadiance(vec3 encoded) {
  vec3 c=encoded*encoded;
  return c/max(.025,1.-max(max(c.r,c.g),c.b));
}
vec3 tone(vec3 light){
  vec3 c = AgXToneMapping(max(light,vec3(0.)));
  vec3 display=pow(max(c,vec3(0.)),vec3(.454545));
  float grey=dot(display,vec3(.2126,.7152,.0722));
  display=mix(vec3(grey),display,1.08);
  return clamp((display-.45)*1.12+.45,0.,1.);
}

${Wu}
void main(){
  vec3 dir=cameraPosition-pos;
  #ifdef CUTAWAY
    if(pos.y>clipHeight)discard;
  #endif
  float dist=length(dir);
  vec3 v=dir/max(.001,dist);
  vec3 n=normalize(N);
  if(dot(n,v)<0.)n=-n;
  float nv=max(0.,dot(n,v));
  vec3 refl=reflect(-v,n);
  float edge=pow(1.-nv,4.);
  float rough=clamp(kind.z,.09,.96);
  float style=floor(kind.y+.5);
  float type=floor(kind.x+.5);
  vec3 color=surface*surface;
  float opacity=1.;
  vec3 outRgb;
  float outside=max(exterior,step(pos.y,3.55)*max(step(14.20,pos.x), step(pos.x,-.01)));
  bool inBuilding=pos.x>.01&&pos.x<14.19&&pos.z>-11.79&&pos.z<1.67;
  bool useRoom=localMaps>.5&&inBuilding&&studio<.5&&exterior<.9;
  vec3 sun=normalize(vec3(-.585,.486,.650));
  #ifdef GLAZING
  // The exporter emits glass, frosted glass and sheers in their own
  // transparent batches. Avoid compiling the opaque PBR shader a second time.
  if(type==2. || type==3.){
    bool guard=style==15.;
    bool lobby=core>.5&&pos.y<3.48&&pos.x>12.85&&pos.z>-8.1&&pos.z< -6.1;
    vec3 reflection=district(refl,(guard?.54:.06)+smoothstep(3.,20.,dist)*1.02);
    // Evaluate each pane from its own side. Crossing a fixed boundary in
    // front of the building must never turn reflections on or off at once.
    float over=abs(n.x)>abs(n.z)?(pos.x<7.1?-dir.x:dir.x):(pos.z< -4.85?-dir.z:dir.z);
    float glassOut=(lobby||exterior>.02)?smoothstep(-.23,.23,over):0.;
    if(guard)glassOut=smoothstep(.15,2.5,max(max(-cameraPosition.x,cameraPosition.x-14.2),
      max(cameraPosition.z-1.6,-cameraPosition.z-11.80)));
    float skyFac=.89+.11*smoothstep(-.4,.15,refl.y);
    reflection=mix(vec3(.24,.30,.29),reflection,skyFac);
    vec3 inside=reflection;
    if(useRoom&&!guard)inside=roomLight(refl,.8);
    reflection=mix(inside,reflection*vec3(.74,.808,.88),glassOut);
    opacity=(guard?mix(.054,.18,glassOut):mix(.068,lobby?.165:.443,glassOut))+edge*.41;
    outRgb=mix(vec3(.34,.50,.53),reflection,.85);
    if(type==3.){
      opacity=.89;
      outRgb=mix(vec3(.72,.79,.80),reflection,.36)+.047*(hash(floor(pos*400.))-.5);
    }
    outRgb+=vec3(.90,.77,.60)*pow(max(.0001,dot(sun,refl)),80.)*.7;
    if(type==2.&&exterior>.4&&studio<.5&&glassOut>.001){
      outerPane(outRgb,opacity,n,v,refl,edge,glassOut,guard,dist);
    }else if(type==2.&&lobby&&studio<.5&&glassOut>.001&&hasBounce>.5){
      // The clear entrance door admits a view into the hall. Only its
      // outside catches the treetops and the pavement across the lane.
      vec3 street=reflectStreet(pos,refl,2.,.32,reflection);
      float fresnel=.136+.285*edge;
      outRgb=mix(outRgb,street*vec3(.763,.844,.881),glassOut*.85);
      opacity=mix(opacity,fresnel,glassOut);
    }
  } else if(type==7.){
    float fibre=.5+.5*cos((pos.x-pos.z)*370.);
    outRgb=vec3(.91,.892,.85)*(.90+.10*fibre);
    opacity=.28+.09*fibre;
  }
  #else
  if(type==4. || type==5.){
    vec3 ambient=fromSky(refl);
    float h=.45+.45*refl.y;
    vec3 steel=mix(vec3(.38,.34,.30),vec3(.99,.97,.94),smoothstep(.0,.56,h));
    float streak=sin(refl.x*12.+refl.z*4.)*.055+sin(refl.z*18.+refl.x*24.)*.04;
    float horizon=smoothstep(.0,.065,abs(h-.45));
    float side=.6+.4*(.5+.5*cos(refl.x*6.+refl.z*13.));
    vec3 room=steel*(.78+.22*horizon)*(side+streak*(1.-rough));
    room=mix(room,ambient,clamp(outside*.43+.10,0.,1.));
    if(useRoom&&style!=27.&&style!=42.&&style!=44.){
      vec3 local=roomLight(refl,clamp(rough*6.8,.18,3.9));
      float brightness=dot(local,vec3(.3,.6,.1));
      vec3 reflected=mix(vec3(brightness),local,.74);
      room=mix(room,reflected*(.85+.22*edge),type==4.?.96:.86);
      room+=max(vec3(0.),reflected-.80)*.8;
    }
    if(style==16.) room+=.022*(hash(floor(pos*vec3(4.,820.,5.)))-.5);
    vec3 tint=type==4.?vec3(.99,.99,.96):mix(color,surface,.65);
    outRgb=clamp(room*(tint*1.14+.15)+vec3(edge*.12),0.,1.);
    if(style==27.)outRgb=satin(refl,n,v,pos.y-slab(pos.y),rough);
    if(style==42.){
      // Keep the side jambs distinct from both plaster and the doors.
      // The display floats over one continuous, horizontally brushed lintel.
      float h=pos.y-slab(pos.y);
      float side=1.-abs(n.z);
      float corner=min(abs(pos.x-9.518),abs(pos.x-10.722));
      float band=.073*exp(-16.*abs(h-2.23))-.10*exp(-20.*abs(h-2.114));
      float b=.519+.10*refl.y+.053*abs(refl.x)+.055*sin(6.*refl.x+3.*refl.y)+.12*edge;
      float spec=.15*exp(-18.*abs(pos.x-10.63-.15*refl.x))+.18*exp(-22.*abs(h-2.153));
      b+=spec+.12*exp(-9.*abs(pos.x-9.59));
      float lap=.028*(hash(floor(pos*vec3(16.,1160.,14.)))-.5);
      vec3 tint=vec3(1.,.923,.866);
      vec3 trim=tint*(b+band+lap-.11*side+.11*exp(-98.*corner));
      // The horizontal underside is exactly 2.100 m above the slab.
      // Keep the branch away from that plane. Perspective interpolation
      // can put adjacent fragments a fraction of a micron on either side.
      if(h<2.099){
        float rim=.094*exp(-96.*corner)-.083*exp(-59.*abs(corner-.147));
        vec3 swept=satin(refl,n,v,h,.24);
        trim=mix(trim,swept,.58)+rim+lap-.076*exp(-6.*h);
        trim*=1.-.33*side*smoothstep(7.98,8.10,-pos.z);
      }
      outRgb=trim;
    }
    if(style==44.){
      // Millimetre grooves in the aluminium extrusion. Keep the two fixed
      // rails aligned with the actual inner and outer sliding panels.
      float y=-pos.z;
      float u=y<7.88&&y>6.36?pos.x:y;
      float aa=max(.00001,fwidth(u));
      float rib=(fract(u*122.+.5)-.5)/122.;
      float ribs=band(rib,.00115)-.56*band(rib-.00185,.00081);
      float patina=.038*(hash(floor(pos*vec3(19.,33.,1533.)))-.5);
      float sill=.37+.18*abs(n.y)+.115*refl.y+.14*edge;
      sill+=patina+min(1.,.0025/aa)*.107*ribs;
      if(y>7.90){
        float distToTrack=min(abs(y-8.127),abs(y-8.168));
        if(y>8.22)distToTrack=min(abs(y-8.25),abs(y-8.293));
        float jamb=abs(abs(pos.x-10.12)-.464);
        sill+=.148*exp(-392.*abs(distToTrack-.011))-.19*exp(-43.*distToTrack)
            -.105*exp(-22.*jamb)-.14*exp(-377.*abs(y-7.978));
      }else{
        sill+=.002+.076*sin(u*110.)*min(1.,.018/aa);
      }
      outRgb=vec3(1.,.943,.889)*sill;
    }
    if(style==50.||style==55.||style==57.){
      // Control plate and inner telescopic doors. The aluminium is brushed
      // horizontally, and stays attached to the car as it travels.
      float h=style==57.?pos.y-slab(pos.y):pos.y-cabinHeight;
      float r=dot(refl,normalize(vec3(.79,.24,.14)));
      float v=.58+.13*refl.y+.055*sin(refl.y*15.+refl.z*2.)+.07*r;
      v+=.086*exp(-9.*abs(refl.y-.33))+.062*exp(-9.*abs(refl.y+.37));
      float u=pos.x-modelMatrix[3].x;
      v+=.025*(hash(floor(vec3(u*8.,h*1540.,pos.z*13.)))-.5);
      if(style==55.){
        float crease=abs(fract((u-9.656)/.464+.5)-.5)*.464;
        v+=.065*exp(-128.*abs(crease-.010))-.084*exp(-90.*crease);
      }
      v+=edge*.13;
      if(style==50.){
        float inset=min(abs(h-1.137),abs(h-1.005));
        float keys=length(vec2(abs(pos.z+8.815)-.066,inset));
        v-=.15*exp(-97.*abs(keys-.035));
        v+=.043*exp(-51.*abs(abs(pos.z+8.815)-.142));
      }
      outRgb=vec3(1.,.945,.883)*v;
    }
    if(style==106.||style==107.){
      // Recessed spray plates. Resolve the silicone jets in concentric
      // rings on the actual underside and fade into their mean at distance.
      vec2 disc=tile*2.-1.;
      float r=length(disc);
      float aa=max(.002,.72*length(fwidth(disc)));
      float ringCount=style==106.?6.:4.;
      float stepSize=.898/ringCount;
      float row=floor(r/stepSize+.5);
      float spokeCount=max(1.,row*6.);
      float sector=atan(disc.y,disc.x+.000001)*.159154943*spokeCount+.5*row;
      float d=length(vec2((fract(sector+.5)-.5)*6.2831853*r/spokeCount,r-row*stepSize));
      float scale=style==106.?.021:.038;
      float outer=1.-smoothstep(scale*1.31-aa,scale*1.31+aa,d);
      float recess=1.-smoothstep(scale*.78-aa,scale*.78+aa,d);
      float jet=1.-smoothstep(scale*.39-aa,scale*.39+aa,d);
      float light=dot(outRgb,vec3(.24,.66,.1));
      float glow=.107*exp(-5.*abs(disc.y-.15*v.y))+.096*edge;
      float face=.251+.231*light+glow-.067*r;
      face+=(.23*outer-.111*recess-.232*jet)*(1.-smoothstep(.036,.13,aa));
      float lip=smoothstep(.936-aa,.936+aa,r);
      face-=.102*exp(-68.*abs(r-.923));
      vec3 rim=outRgb*.86+.071+.133*exp(-133.*abs(r-.968));
      outRgb=mix(vec3(.981,.99,1.)*face,rim,lip);
    }
    if(style==26.){
      // Polished edge on the lever and a dim reflection of the dark leaf
      // above the circular rose. Both follow the lighting in the landing.
      float sweep=.46+.167*refl.y+.086*n.y+.09*edge;
      sweep+=.325*exp(-35.*abs(refl.y-.225))-.183*exp(-9.*abs(refl.y+.064));
      sweep+=.22*exp(-24.*abs(refl.y-.71))+.026*(hash(floor(pos*1300.))-.5);
      vec3 nickel=vec3(1.,.938,.893)*sweep;
      outRgb=mix(nickel,room,.25)+.089*edge;
    }
    if(isPressed>.1)outRgb=mix(outRgb,vec3(1.,.80,.43),isPressed*.64);
  } else if(type==6.){
    outRgb=mix(surface,vec3(1.,.97,.91),.69);
    if(style==52.){
      // Backlit linen and the fine brass rim of each pendant.
      float h=pos.y-slab(pos.y);
      bool a=pos.x<3.86;
      bool high=h>1.36;
      float center=high?(a?1.59:1.715):(a?.855:.794);
      float halfHeight=high?(a?.12:.105):(a?.105:.0935);
      float fromEdge=halfHeight-abs(h-center);
      float shadeEdge=clamp(1.-fromEdge/halfHeight,0.,1.);
      vec2 uv=vec2(pos.x-pos.z,h);
      float weave=grain(5.,uv*1.35,n).x;
      float rib=sin(2570.*h+weave)*.016*(1.-smoothstep(.001,.0025,fwidth(h)));
      float glow=.216*(1.-shadeEdge*shadeEdge)+.091*nv;
      float bias=.099*dot(n,normalize(vec3(.46,.19,.77)));
      vec3 linen=vec3(.764,.607,.461)+vec3(.989,.938,.859)*glow+bias;
      float seam=band(fromEdge-.003,.0015);
      float hem=.092*exp(-136.*max(0.,fromEdge))+.105*seam;
      float rim=band(fromEdge-.006,.00098)*.074;
      outRgb=linen*(1.-hem)+weave*.31+rib+rim;
    }else if(style==53.){
      outRgb=vec3(1.,.942,.782)+vec3(.031,.084,.162)*nv;
    }else if(style==56.){
      outRgb=vec3(.79,.944,1.);
    }
    if(isPressed>.1)outRgb=mix(outRgb,vec3(1.,.79,.42),isPressed);
  } else {
    vec3 irradiance=surface;
    if(type==0.)irradiance=lightingAtlas(lightmap,tile,4096.);
    else if(type==8.&&hasTextiles>.5)irradiance=lightingAtlas(textileMap,tile,2048.);
    vec3 light=unpackRadiance(irradiance);
    vec3 absN=abs(n);
    vec2 boxUV=absN.y>.64?pos.xz:absN.x>.68?pos.zy:pos.xy;
    vec2 source=type==0.&&style!=11.?original:boxUV;
    float closeup=1.-smoothstep(5.,30.,dist);
    float intensity=0.;
    float textural=0.;
    float detailN=0.;
    float pattern=0.;
    if(style==13. && type==0.){
      // Door grooves follow the hinge axis, even as the panel turns.
      float u=abs(source.x);
      float q=u+abs(source.y-.95)*.74;
      float line=(fract(q/.0846+.5)-.5)*.0846;
      float channel=band(line,.0039);
      float mask=step(.012,u)*step(q,.734)*step(.02,source.y);
      textural=mask*(.16*band(line-.0055,.0012)-.59*channel);
    }else if(closeup>.001 && style>.5 && (style<12.5 || style==14. || (style>=18.&&style<=23.))){
      vec3 gr=grain(style,source,n);
      intensity=style==1.?.37:style==2.?.78:style==3.||style==4.||style==19.?.81:style==5.?1.06:
        style==6.||style>=20.?.92:style==7.?.44:style==8.||style==11.?1.15:style==9.?.64:.38;
      vec3 dx=dFdx(pos),dy=dFdy(pos);
      vec2 uvDx=dFdx(source),uvDy=dFdy(source);
      vec3 right=dx*uvDy.y-dy*uvDx.y;
      vec3 up=dy*uvDx.x-dx*uvDy.x;
      float direction=sign(uvDx.x*uvDy.y-uvDx.y*uvDy.x);
      vec3 perturb=direction*(right*gr.y+up*gr.z)/max(1e-8,max(length(right),length(up)));
      n=normalize(n+perturb*mix(.29,1.3,rough)*closeup);
      detailN=dot(sun,perturb)*.84;
      textural=gr.x*intensity+detailN;
      // Gypsum and fine screed in an apartment have a shallower relief
      // than poured concrete outdoors. Keep the aggregate, but at the
      // scale of the actual trowel marks, with the original daylight.
      if(exterior<.1&&core<.1&&(style==1.||style==2.)){
        vec3 fine=grain(style,boxUV*(style==1.?2.67:2.08),n);
        if(style==1.){
          textural=.138*gr.x+.155*fine.x+.27*detailN;
          light*=vec3(1.079,1.083,1.084);
        }else{
          textural=.225*gr.x+.161*fine.x+.38*detailN;
          light*=vec3(1.095,1.100,1.098);
        }
      }
      if(type==0.){
        if(style==7.&&(exterior<.4||studio>.5||hasStreet<.5))pattern=grout(source,vec2(.60,.30),.0025,true)*.29;
        if(style==14.)pattern=grout(source,vec2(1.20,.60),.0014,false)*.28;
        if(style==18.)pattern=grout(source,vec2(.60),.002,false)*.34;
      }
    }
    refl=reflect(-v,n);
    if(((style>=60.&&style<=68.)||style==104.||style==105.)&&hasFinish>.5&&closeup>.002){
      // Recover high-frequency pigment without applying the diffuse colour
      // twice. A coarse mip estimates the albedo already in the vertex bake.
      // The ceramic planter, its soil and its leaves share one UV sheet.
      float id=style>=104.?2.:style-60.;
      vec2 uv=(vec2(mod(id,3.),floor(id/3.))+(tile*384.+6.)/396.)/3.;
      vec3 pigment=texture(finishMap,uv).rgb;
      vec3 mean=textureLod(finishMap,uv,3.8).rgb;
      vec3 gain=clamp((pigment+.045)/(mean+.045),vec3(.49),vec3(1.7));
      float exposure=smoothstep(.03,.44,dot(light,vec3(.28,.64,.08)));
      if(id<3.&&style<104.){
        // Waxy leaves have a cooler highlight and warm subsurface light.
        float up=smoothstep(-.7,.95,n.y);
        float back=max(0.,-dot(n,sun));
        vec3 hue=mix(vec3(.32,.43,.15),pigment,.77);
        vec3 daylight=hue*hue*(.30+.24*up+.15*back);
        float wax=pow(max(.0001,dot(sun,refl)),12.)*(.029+.056*exposure);
        vec3 leaves=light*(.44+.24*up+.16*back)*gain+daylight*.14+vec3(wax);
        light=mix(light,leaves,closeup);
      }else{
        light*=mix(vec3(1.),gain*gain,closeup*.87);
        if(id>=6.||style==104.)light+=vec3(.022*edge+.031*pow(max(.0001,dot(sun,refl)),16.));
      }
    }
    if(style==89.||style==90.){
      // Low-pile wool or jute braided in circular rows. The direction is
      // anchored to the floor, with antialiasing at oblique viewpoints.
      vec2 m=pos.xz;
      float tuft=grain(5.,m*3.1,n).x;
      float fibre=grain(5.,m*.71,n).x;
      float thread=.29*fibre+.48*tuft;
      if(style==89.){
        float r=length(m-vec2(1.95,-2.02));
        float winding=sin(369.6*r+1.6*tuft);
        thread+=.14*winding*(1.-smoothstep(.004,.012,fwidth(r)));
      }else{
        float pile=sin(m.x*445.+1.9*fibre)*cos(m.y*560.);
        thread+=pile*.068*(1.-smoothstep(.003,.011,length(fwidth(m))));
      }
      light*=max(.56,1.+thread*closeup);
    }
    if(style==5. && type==1.)light*=.92+.19*max(0.,dot(n,sun))+.09*edge;
    if(style==17.)light*=.74+.54*abs(dot(n,sun));
    float sheen=(1.-rough)*(1.-rough);
    float spec=pow(max(.0001,dot(sun,refl)),mix(165.,10.,rough))*outside*.23;
    vec3 base=light*max(.24,1.+(textural-pattern)*closeup+sheen*.055);
    base+=light*(edge*.24*sheen)+spec*sheen;
    // Fresnel reflection of bright windows on low roughness surfaces.
    float coat=(.021+.94*edge)*sheen;
    vec3 windows=fromSky(refl);
    if(useRoom&&rough<.53&&exterior<.2)windows=roomLight(refl,min(3.9,6.4*rough));
    base+=coat*windows*windows*mix(.26,.76,outside)*clamp(length(light),.05,1.);
    outRgb=tone(base);
    float h=pos.y-slab(pos.y);
    float landingArea=smoothstep(9.26,9.45,pos.x)*(1.-smoothstep(13.85,14.05,pos.x))*
       smoothstep(6.07,6.27,-pos.z)*(1.-smoothstep(8.,11.25,-pos.z));
    if((style==1.||style==30.)&&landingArea>.001){
      outRgb=mix(outRgb,plaster(outRgb,n,v,boxUV,h),landingArea);
    }else if(style==96.){
      // A 130 mm plastered reveal faces the glazing. Keep the daylight
      // falling on the jamb, with contact at the frame and a thin arris.
      vec2 ends=type==0.?original/32.:tile*2.;
      float width=ends.x+ends.y;
      float fromFrame=(pos.x>13.79||-pos.z>10.9)?ends.y:ends.x;
      float illumination=dot(outRgb,vec3(.26,.64,.1));
      float side=max(0.,dot(n,sun));
      float lightV=.512+.268*illumination+.113*side+.088*step(-.5,n.y);
      if(width<.24){
        lightV-=.127*exp(-62.*fromFrame)+.063*exp(-16.*fromFrame);
        lightV+=.044*exp(-237.*abs(width-fromFrame));
      }
      lightV+=.048*grain(1.,boxUV*2.7,n).x+.017*edge;
      outRgb=vec3(1.,.972,.942)*lightV;
    }else if(style==97.){
      float luminance=dot(outRgb,vec3(.26,.64,.1));
      float bright=.332+.46*luminance+.104*max(.0,n.y);
      float polish=.055*edge+.021*smoothstep(-.27,.64,refl.y);
      outRgb=vec3(1.,.976,.949)*(bright+polish);
    }else if(style==91.||style==92.){
      // Anthracite powder coating. Two rolled lips, a slightly darker
      // gasket and a fine backlit bevel, in metres along the actual extrusion.
      vec2 ends=type==0.?original/32.:tile*2.;
      float d=min(ends.x,ends.y);
      float width=ends.x+ends.y;
      float px=clamp(fwidth(d),.0004,.045);
      float span=max(.0014,px);
      float rim=exp(-1.32*d/span)*(.0014/span);
      float lip=exp(-1.71*abs(d-.0046)/span)*(.0014/span);
      float channel=exp(-1.12*abs(d-.0062)/span)*(.0014/span);
      float sunlit=clamp(.24+1.23*dot(outRgb,vec3(.21,.72,.07))+.10*n.y,.12,.87);
      float speckle=(hash(floor(pos*460.))-.5)*.021*closeup;
      float exposure=.072+.135*sunlit+.016*n.y+speckle+.051*max(refl.y,0.);
      float offset=ends.x<ends.y?.75:1.;
      if(width<.18)exposure+=(.113*rim+.053*lip)*offset-.062*channel;
      float grazing=.031+.19*edge;
      if(style==92.)exposure=exposure*.79+.038*abs(refl.y)+.015;
      outRgb=mix(vec3(.944,.973,1.02)*exposure,outRgb,.247)+grazing*windows;
      outRgb+=.12*spec+.072*edge;
    }else if(style==28.||style==29.){
      // A 60 cm limestone grid, aligned to the threshold of the lift.
      vec2 m=(abs(n.y)>.69?pos.xz:boxUV)+vec2(-9.45,6.30);
      vec3 stoneGrain=grain(12.,m*1.35,n);
      float dirt=stoneGrain.x*.155+stoneGrain.y*.12;
      float joint=grout(m,vec2(.60),.00155,false);
      float polish=1.-abs(n.y);
      float key=.5+.5*refl.y;
      vec3 tileColor=mix(outRgb,vec3(.764,.703,.64),.33);
      outRgb=tileColor+(dirt-joint*.176)*closeup+.014*key+.018*edge;
      if(style==29.)outRgb=mix(outRgb,vec3(.78,.718,.65),.23);
    }else if(style==87.){
      // Powder-coated steel. Glints move on the upper edge of the handrail.
      float shine=pow(max(0.,dot(refl,normalize(vec3(.74,.59,.42)))),12.);
      float ink=.109+.055*n.y+.038*abs(n.z)+.037*refl.y+.064*edge;
      ink+=.102*shine+.018*(hash(floor(pos*695.))-.5);
      float side=abs(abs(pos.x-12.60)-.095);
      ink+=.056*exp(-740.*abs(side-.019))*max(.0,n.y);
      outRgb=vec3(1.,.95,.917)*ink+min(.039,dot(outRgb,vec3(.113)));
    }else if(style==88.){
      // Matching honed limestone on the straight and winding treads.
      float up=clamp(n.y,0.,1.);
      vec3 fine=grain(12.,boxUV*1.78,n);
      float pore=fine.x*.177+fine.y*.138;
      float gloss=.038*edge+.031*refl.y;
      float ambient=clamp(dot(outRgb,vec3(.257,.672,.071)),.15,.88);
      float tone=.428+.271*ambient+.112*up+pore+gloss;
      float wall=min(min(abs(pos.x-13.84),abs(pos.x-11.36)),abs(pos.z+11.44));
      tone-=.134*exp(-17.*wall);
      if(-pos.z<10.25&&up>.65){
        // Each 28 cm tread extends 6 mm over its riser. Anchor the
        // highlight to the physical nosing so it cannot wrap behind it.
        bool west=pos.x<12.60,groundFlight=pos.y<3.599;
        float startY=west?(groundFlight?8.29:8.57):10.25;
        float rise=groundFlight?.1675:(west?.17:.171);
        float startZ=groundFlight?(west?.25:2.0925):((pos.y<6.499?3.60:6.50)+(west?0.:1.703));
        float tread=floor((pos.y-startZ)/rise-.5);
        float nose=max(0.,(-pos.z-startY)*(west?1.:-1.)-.28*tread+.006);
        tone+=.041*exp(-230.*nose)-.156*exp(-56.*max(.0,.274-nose));
        float nearPost=min(abs(pos.x-12.505),abs(pos.x-12.695));
        float dy=abs(nose-.146);
        float plate=length(vec2(nearPost,min(dy,abs(dy-.0952))));
        tone-=.172*exp(-35.*max(0.,plate-.013));
        tone-=.054*band(nose-.028,.0014)+.036*band(nose-.035,.0013);
      }
      if(up<.65){
        float f0=pos.y<3.6?.25:pos.y<6.5?3.6:6.5;
        float rise=f0<1.?.1675:pos.x<12.6?.17:.171;
        if(f0>1.&&pos.x>=12.6)f0+=1.703;
        float top=rise*(1.-fract((pos.y-f0-.0005)/rise));
        // A 28 mm cap projects 6 mm past the riser. Its underside is
        // shaded, with a bright bevel where the cut edge meets the tread.
        if(-pos.z<=10.25){
          if(top>.027)
            tone-=.183*exp(-42.*(top-.027))+.101*exp(-60.*(rise-top));
          else tone+=.033+.056*exp(-290.*top);
        }
      }
      outRgb=vec3(1.,.921,.841)*tone;
    }else if(style==24.){
      // Stained walnut casings, the long grain runs along the jamb.
      vec2 wood=h>2.047?boxUV:boxUV.yx;
      float g=grain(19.,wood*vec2(.51,2.38),n).x;
      float lustre=grain(4.,wood*vec2(1.7,6.45),n).x;
      vec2 ends=type==0.?original/32.:tile*2.;
      float border=min(ends.x,ends.y);
      float rim=.053*exp(-291.*border)-.031*exp(-218.*abs(border-.005));
      float toneW=.197*dot(outRgb,vec3(.333))+.131;
      toneW+=(g*.153+lustre*.070)*closeup+.032*edge+.022*smoothstep(-.4,.64,refl.y);
      toneW-=.014*exp(-9.*h);
      outRgb=vec3(1.,.851,.749)*(toneW+rim)+edge*.062;
    }else if(style==25.){
      float bright=.55+.23*refl.y+.18*smoothstep(-.4,.15,n.y);
      outRgb=vec3(1.,.911,.818)*bright;
    }else if(style==31.||style==32.||style==33.||style==34.||style==41.){
      // Painted jambs, cabinet fronts and skirting have an enamel finish.
      // Carry the soft field across narrow bevels where the lightmap is sparse.
      float panel=dot(outRgb,vec3(.255,.645,.10));
      float side=.49+.51*abs(n.y)+.07*dot(n,normalize(vec3(.33,.86,.27)));
      vec3 finish=vec3(1.,.959,.913);
      float enamel=.474+.305*panel+.087*side;
      float shine=.032*(refl.y+.5)+.047*edge;
      if(style==31.||style==33.){
        // Narrow painted profiles do not have enough lightmap texels
        // for the bevels. Use their measured width and soft ambient falloff.
        vec2 ends=type==0.?original/32.:tile*2.;
        float border=min(ends.x,ends.y);
        float width=ends.x+ends.y;
        float satin=.063*exp(-297.*border)-.035*exp(-242.*abs(border-.004));
        float reveal=1.-smoothstep(.068,.128,width);
        if(style==31.){
          enamel=.529+.119*panel+.105*side+.063*reveal+satin;
          enamel+=.045*smoothstep(.0,1.98,h)-.083*exp(-7.*h);
          shine*=.62;
        }else{
          enamel=.419+.176*panel+.072*side+.149*smoothstep(.002,.078,h)+satin;
          shine*=.46;
        }
      }
      if(style==32.)enamel=.306+.521*panel+.068*side;
      if(style==34.){
        enamel=.211+.663*panel+.047*side;
        // The end panel curves through 90 degrees. Reconstruct the radial
        // normal across its narrow strips, including when it fills the view.
        vec2 radial=vec2(pos.x-.65,pos.z+4.88);
        if(h<.84&&all(greaterThan(radial,vec2(.0001)))&&abs(length(radial)-.30)<.0017){
          vec3 cn=normalize(vec3(radial.x,0.,radial.y));
          vec3 spec=reflect(-v,cn);
          float sourceLight=useRoom?dot(roomLight(spec,3.55),vec3(.255,.645,.10)):.43;
          float roll=smoothstep(.102,.725,h)-.58*smoothstep(.773,.845,h);
          enamel=.558+.102*cn.z+.063*roll+.049*panel;
          shine=.008+.064*sourceLight+.033*pow(max(0.,1.-dot(cn,v)),3.);
        }
      }
      if(style==41.){
        finish=vec3(1.,.974,.946);
        enamel=.328+.367*panel+.056*side;
      }
      outRgb=finish*(enamel+shine)+vec3(.006*(hash(floor(pos*1100.))-.5));
    }else if(style==83.){
      // Dark powder-coated aluminium. Each slat has its own rolled edge,
      // with cool sky fill even under the overhanging balconies.
      float facing=smoothstep(.02,.98,abs(n.z));
      float tint=.099+.041*n.y+.017*refl.y;
      float enamel=.023*grain(1.,boxUV*3.1,n).x;
      vec3 neutral=vec3(.88,.947,1.)*(tint+enamel);
      vec3 coatColor=district(refl,4.2);
      outRgb=outRgb*.60+neutral*(.78+.22*facing)+coatColor*(.037+.096*edge);
      outRgb*=.81+.19*smoothstep(.0,.17,pos.y-.79);
    }else if(style==84.){
      // Mineral-surfaced membrane with narrow overlaps and faint weathering.
      vec2 uv=mat2(.922,.388,-.388,.922)*pos.xz;
      float granules=grain(22.,uv*1.6,n).x;
      float patches=grain(2.,uv*.16,n).x;
      float seams=abs(fract(uv.x+.5)-.5);
      float soft=max(.005,fwidth(uv.x));
      float overlap=(1.-smoothstep(.0,.024+soft,seams))*min(1.,.026/soft);
      outRgb=mix(outRgb,vec3(.406,.409,.41),.24)
          *(1.+.39*granules+.22*patches-.173*overlap+.069*edge);
    }else if(style==85.){
      // A low shop front opposite the site reflects the pavement, the
      // street trees and the sky above the spectators' line of sight.
      vec3 reflection=district(refl,1.34);
      float sky=smoothstep(.03,.52,refl.y);
      float amount=.24+.31*sky+.24*edge;
      outRgb=mix(outRgb*.78,reflection*vec3(.78,.864,.92),amount);
    }else if(style==86.){
      // Neighbouring homes have curtains set back behind the glass. Their
      // movement relative to the frame comes from the current view vector.
      float seed=kind.w;
      vec2 inset=tile-vec2(v.z*n.x-v.x*n.z,v.y)*vec2(.145,.065)/max(.29,nv);
      float strand=cos(inset.x*34.+seed*21.);
      float gathers=.86+.14*strand;
      float cloth=(1.-smoothstep(.032,.096,abs(inset.x-.5)-.38))*
        smoothstep(seed*.81-.031,seed*.81+.02,inset.x);
      float shade=1.-smoothstep(.37,.72,seed);
      vec3 room=vec3(.073,.081,.087)+outRgb*.63;
      vec3 lace=vec3(.55,.516,.477)*gathers*(.68+.21*seed);
      float closed=smoothstep(.51+seed*.58,.526+seed*.58,inset.y);
      room=mix(room,lace,max(closed*.81,cloth*(.23+.40*shade)));
      vec2 edgeUV=min(tile,1.-tile);
      room*=.67+.33*smoothstep(.01,.17,min(edgeUV.x,edgeUV.y*1.9));
      float sky=smoothstep(-.075,.38,refl.y);
      vec3 reflection=mix(district(refl,2.4),fromSky(refl),sky);
      outRgb=mix(room,reflection*vec3(.72,.79,.87),.21+.155*sky+edge*.49);
      outRgb+=.08*smoothstep(.967,1.,seed);
    }else if(style==35.){
      // Glazing on the neighbouring blocks. Reflected sky varies with azimuth
      // and the height of each window. Keep panes behind railings darker.
      float window=hash(vec3(floor(pos.x*.42),floor((pos.y+.14)/2.91),floor(pos.z*.42)));
      vec3 skyGlass=fromSky(refl)*vec3(.72,.80,.85);
      float bright=smoothstep(-.28,.45,refl.y)*.25+.075+edge*.35;
      outRgb=mix(outRgb*(.73+.45*window),skyGlass,bright);
      outRgb+=.024*smoothstep(.73,.97,window);
    }else if(style==38.){
      // Narrow overlapping petals catch more sky light towards the tips.
      float raised=smoothstep(-.85,.86,n.y);
      vec3 stem=mix(vec3(.69,.70,.47),vec3(1.,.99,.968),raised);
      outRgb=mix(outRgb,stem,.26)+.024*edge;
    }else if(style==39.){
      vec2 p=boxUV;
      float render=grain(1.,p,n).x;
      float bands=grain(7.,p*vec2(.13,.33),n).x;
      float weather=grain(2.,vec2(p.x*.62,p.y*.072),n).x;
      float plinth=1.-smoothstep(.0,2.4,pos.y);
      float rain=1.-smoothstep(.0,.32,abs(fract((pos.y-.06)/2.92)-.08));
      float d=.159*render+.083*bands+.106*weather-.083*plinth-.021*rain;
      // Diffuse sky fill on rendered facades. A tree occluding the sun
      // does not also block all of the skylight from the opposite street.
      float shaded=1.-smoothstep(.0,.47,dot(outRgb,vec3(.3,.6,.1)));
      vec3 indirect=mix(outRgb,vec3(.43,.412,.398),shaded*.8);
      outRgb=indirect*(.98+d)+edge*.016;
    }else if(style==40.){
      float exposure=clamp(dot(outRgb,vec3(.29,.64,.07)),.05,1.);
      float through=.48+.40*n.y+.20*dot(n,sun);
      vec3 blade=mix(vec3(.058,.142,.054),vec3(.353,.501,.198),exposure);
      float roll=grain(11.,boxUV*4.8,n).x;
      outRgb=blade*(.83+.24*through+roll*.40)+vec3(.075,.088,.035)*edge;
    }else if(style==43.){
      outRgb=vec3(.321,.343,.337)*(.88+.21*abs(n.y)+.13*refl.y)+.064*outRgb;
    }else if(style==45.){
      float g=grain(3.,boxUV*vec2(1.63,.69),n).x;
      outRgb=mix(outRgb,vec3(.59,.427,.314),.24)+.34*g*closeup+edge*.043;
    }else if(style==108.||style==109.){
      // Both apartments use the same 460 × 330 mm basin, rotated in plan.
      // A rounded-rectangle field provides continuous cavities and contact
      // even where the rim is narrower than a texel in the lighting atlas.
      vec2 p=pos.x<7.?vec2(pos.x-1.92,-pos.z-7.986):vec2(12.43-pos.x,pos.z+4.444);
      vec2 r=abs(p)-vec2(.17,.105);
      float toSide=length(max(vec2(0.),r))+min(0.,max(r.x,r.y))-.06;
      float lit=clamp(dot(outRgb,vec3(.26,.64,.10)),.02,1.);
      if(style==108.){
        float rim=smoothstep(.950,.966,h);
        float bottom=1.-smoothstep(.855,.914,h);
        float inside=1.-smoothstep(-.013,-.004,toSide);
        float corner=exp(-56.*abs(toSide+.013))*bottom;
        float ao=.135*corner+.084*exp(-92.*abs(length(p)-.021));
        ao+=inside*(.091*bottom+.085*(1.-rim))+.121*exp(-118.*abs(h-.835));
        float through=.69+.085*n.y+.04*dot(n,normalize(vec3(.4,.8,.2)))+.156*lit+.044*rim-ao;
        vec3 china=vec3(.999,.976,.941)*through;
        outRgb=mix(china,windows,.085+.45*edge)+.44*max(vec3(0.),windows-.81);
      }else{
        float d=min(length(p-vec2(.32,.165))-.033,length(p-vec2(-.311,.139))-.049);
        d=min(d,length(p-vec2(0.,.19))-.026);
        d=max(0.,min(min(d,toSide),.234-p.y));
        float contact=.19*exp(-114.*d)+.115*exp(-24.*d);
        float salt=.081*grain(14.,p*3.3,n).x;
        float value=.644+.183*lit+.076*n.y+salt-contact;
        outRgb=mix(vec3(1.,.968,.916)*value,windows,.055+.26*edge);
      }
    }else if(style==46.){
      // Glazed porcelain. Diffuse interreflection stays soft across the
      // curved basin, while the tap, window and ceiling reflect in the glaze.
      float l=clamp(dot(outRgb,vec3(.26,.64,.10)),.08,1.);
      float through=.615+.167*n.y+.041*dot(n,normalize(vec3(.4,.8,.2)))+.116*l;
      vec3 china=vec3(.998,.961,.913)*through;
      outRgb=mix(china,windows,.086+.47*edge)+.68*max(vec3(0.),windows-.81);
    }else if(style==47.){
      // Tinted front glass on the television, oven and induction hob.
      outRgb=mix(outRgb*.50+vec3(.036,.039,.043),windows,.105+.38*edge);
      outRgb+=max(vec3(0.),windows-.85)*.26;
    }else if(style==77.&&hasPrints>.5){
      vec3 ink=texture(printMap,type==0.?original:tile).rgb;
      float bounce=clamp(dot(outRgb,vec3(.27,.65,.08)),0.,1.);
      outRgb=ink*(.77+.216*bounce)+.033*edge+.09*grain(5.,boxUV,n).x;
    }else if(style==78.||style==93.){
      // Long grain follows each veneer leaf. Both tabletops are rotated
      // 45 degrees on the plan. Their end grain follows the same datum.
      vec2 uv=boxUV;
      if(style==93.)uv=vec2(pos.x+pos.z,pos.z-pos.x)*.707107;
      float fibres=grain(4.,uv*vec2(2.29,.60),n).x;
      float pores=grain(3.,uv.yx*vec2(.89,6.14),n).x;
      float fine=grain(4.,uv*vec2(6.7,1.42),n).x;
      float lit=dot(outRgb,vec3(.26,.65,.09));
      vec3 oak=vec3(1.105,.975,.823)*(.202+.614*lit);
      float wood=(.158*fibres+.061*pores+.034*fine)*closeup;
      outRgb=mix(outRgb,oak,.67)+wood+.014*edge;
      outRgb=mix(outRgb,windows,(.023+.142*edge)*(.55+.45*lit));
      if(style==93.)outRgb-=.047*(1.-abs(n.y));
    }else if(style==94.){
      // Small stones are independent solids over a continuous bed of soil.
      float grit=grain(2.,boxUV*10.4,n).x;
      float lightV=dot(outRgb,vec3(.28,.64,.08));
      outRgb=vec3(1.09,.874,.686)*(.052+.59*lightV+.214*grit*closeup);
    }else if(style==95.){
      float terracotta=dot(outRgb,vec3(.28,.64,.08));
      float pores=grain(7.,boxUV*2.7,n).x;
      float fired=grain(1.,boxUV*.92,n).x;
      float lightV=.18+.49*terracotta+.058*n.y+.049*dot(n,sun);
      vec3 clay=vec3(1.197,.84,.659)*lightV;
      outRgb=mix(outRgb,clay,.71)+(.247*pores+.088*fired)*closeup+.051*edge;
    }else if(style==96.){
      float lit=dot(outRgb,vec3(.24,.62,.14));
      float occlusion=exp(-19.*abs(h-.107))+.46*exp(-20.*abs(h-.862));
      float sheen=.035*max(.0,refl.y)+.034*n.y+.052*edge;
      outRgb=vec3(1.,.964,.914)*(.436+.335*lit+sheen-.088*occlusion);
    }else if(style==79.){
      float diffuse=.62+.078*n.y+.142*dot(n,sun);
      vec3 flax=vec3(1.0,.915,.804)*diffuse;
      outRgb=mix(flax,outRgb,.29)+.32*grain(5.,boxUV,n).x+.04*edge;
    }else if(style==80.){
      float exposure=dot(outRgb,vec3(.26,.64,.1));
      float veins=grain(10.,boxUV*.83,n).x;
      float pores=grain(7.,boxUV*2.7,n).x;
      vec3 stone=vec3(1.04,.976,.91)*(.249+.72*exposure);
      outRgb=mix(outRgb,stone,.68)+(.274*veins+.071*pores)*closeup;
      outRgb=mix(outRgb,windows,.024+.28*edge);
    }else if(style==48.){
      // A fine open weave retains its colour even under warm lamplight.
      vec2 uv=boxUV*vec2(1.31,1.);
      vec3 thread=grain(5.,uv,n);
      vec3 shade=vec3(.82,.787,.752)*(.8+.215*n.y);
      outRgb=mix(outRgb,shade,.57)+thread.x*.21+.032*edge;
    }else if(style==49.){
      float car=pos.y-cabinHeight;
      bool side=abs(n.x)>.7;
      float w=side?-pos.z:pos.x;
      // The scans of the veneer run left to right. Bookmatch across the
      // upright panels, without moving the pattern with respect to the car.
      float seed=side?(pos.x<10.?1.21:.32):2.73;
      vec2 veneer=vec2(car*.65+seed,w*1.75);
      float timber=grain(3.,veneer,n).x;
      float fibre=grain(3.,veneer*vec2(1.35,3.8),n).x;
      float paint=dot(outRgb,vec3(.28,.62,.10));
      float shade=.305+.33*paint+.112*smoothstep(.05,2.1,car);
      shade+=.24*timber+.08*fibre+.007*(hash(floor(pos*vec3(640.,2.,558.)))-.5);
      float border=min(min(abs(pos.x-9.565),abs(pos.x-10.665)),min(abs(pos.z+8.36),abs(pos.z+9.84)));
      float corner=side?min(abs(pos.z+8.36),abs(pos.z+9.84)):min(abs(pos.x-9.565),abs(pos.x-10.665));
      shade-=.134*exp(-8.*corner)+.082*exp(-14.*min(abs(car-.10),abs(2.18-car)));
      shade-=.09*exp(-125.*max(0.,border))*(1.-step(.96,max(abs(n.z),abs(n.x))));
      if(pos.x>10.655){
        float box=max(abs(pos.z+8.815)-.155,abs(car-1.193)-.488);
        shade-=.177*exp(-53.*max(box,0.));
      }
      float spot=.079*exp(-3.7*abs(refl.y-.65))+.07*edge+.022*sin(7.*refl.z);
      outRgb=vec3(1.10,.743,.503)*shade+vec3(1.,.932,.864)*spot;
    }else if(style==51.){
      // Slightly convex face, machined edge, and warmer specular return
      // from the cabin lining. The engraving remains legible at all angles.
      float gleam=.77+.142*refl.y+.037*sin(refl.z*10.+refl.x*3.);
      outRgb=vec3(1.,.979,.93)*gleam+.15*edge;
    }else if(style==54.){
      float sheen=.019+.011*sin(4.5*refl.y+refl.x);
      outRgb=vec3(.036,.054,.062)+sheen+.082*edge+max(refl.y,0.)*.057;
    }else if(style==11.){
      // Ground sheets can extend hundreds of metres. World coordinates
      // avoid saturating the 16-bit per-object texture coordinates.
      float coarse=grain(11.,pos.xz*.095,n).x;
      float fine=grain(11.,pos.xz*1.03,n).x;
      float shift=grain(2.,pos.xz*.234,n).x;
      float lightV=dot(outRgb,vec3(.25,.65,.1));
      vec3 lawn=mix(vec3(.217,.303,.130),vec3(.544,.538,.282),
                    clamp(.56+coarse*1.17+.6*shift,0.,1.));
      outRgb=mix(lawn*(.38+lightV),outRgb,.21)*(.94+fine*.65+shift*.12);
    }else if(style==19.){
      float lightV=dot(outRgb,vec3(.25,.65,.1));
      float ribbon=grain(19.,source*vec2(.52,1.44),n).x;
      float vessel=grain(4.,source*vec2(1.03,5.6),n).x;
      float honey=.30+.53*lightV+(.46*ribbon+.097*vessel)*closeup;
      // Both sides use the same local datum at the hinge. The ambient
      // shadow stays on the moving oak strip when the handle is pressed.
      vec2 latch=vec2(.834-abs(source.y),source.x-1.05);
      float rose=min(length(latch)-.027,length(latch+vec2(.0,.125))-.024);
      vec2 lever=vec2(cos(leverAngle),-sin(leverAngle));
      float pressed=length(latch-vec2(0.,-.015)-
                           lever*clamp(dot(lever,latch),.0,.13));
      float relief=.37*exp(-137.*max(.0,rose))+.129*exp(-43.*pressed);
      float glint=.062*exp(-212.*abs(rose-.006))+.024*smoothstep(-.4,.51,refl.y);
      outRgb=vec3(1.125,.805,.576)*honey*(1.-relief)+edge*.087+glint;
    }else if(style==81.){
      // Moulded rocker switch and frame. Bevel highlights separate the two.
      float x=min(abs(pos.x-11.4425),abs(pos.x-13.4025));
      float rim=max(x,abs(h-1.0725));
      float shade=.725+.082*smoothstep(1.04,1.11,h)+.126*n.y;
      shade+=.129*exp(-794.*abs(rim-.036))-.218*exp(-1073.*abs(rim-.033));
      outRgb=vec3(1.,.948,.891)*(shade+.074*edge);
    }else if(style==82.){
      float shade=.78+.10*abs(n.y)+.06*refl.y;
      outRgb=vec3(1.,.939,.869)*(shade+.079*edge);
    }else if(style==13.){
      float micro=.015*(hash(floor(pos*750.))-.5);
      float bounced=.025*smoothstep(.03,.46,h)*(1.-smoothstep(1.76,2.05,h));
      float eye=length(vec2(abs(source.x)-.382,source.y-1.556));
      float gloss=.015*smoothstep(-.53,.81,refl.y);
      outRgb+=vec3(1.,.96,.89)*(.015+micro+bounced+gloss)+.017*edge;
      outRgb*=1.-.26*exp(-207.*max(0.,eye-.011));
    }
    if(style==1.&&pos.x>=11.330&&pos.x<=13.86&&pos.z<-7.895&&pos.z>=-11.46){
      bool side=abs(n.x)>.7&&min(abs(pos.x-11.35),abs(pos.x-13.85))<.013;
      bool rear=abs(n.z)>.7&&abs(pos.z+11.45)<.014;
      if(side||rear)outRgb=mix(outRgb,stairPlaster(outRgb,boxUV,n),
                              smoothstep(7.90,8.03,-pos.z));
    }
    // Local contact at the feet of the furniture. The map is independent
    // of the UV seams in the room atlases and follows the floor and rugs.
    if(hasGround>1.5&&abs(h)<.017&&n.y>.81){
      float occlusion=texture(groundLight,(vec2(pos.x,-pos.z)+vec2(.40,2.35))/15.).r;
      outRgb*=1.-min(.43,occlusion*.67);
    }
    if(hasPlanters>.5&&studio<.5&&style==18.&&pos.y>3.55&&pos.z>.0&&n.y>.68){
      // Three independent shadows in the furnished exterior. The two
      // terraces share a texture but never sample across the party wall.
      bool west=pos.x<4.10;
      vec2 st=west?vec2(pos.x,pos.z-.50):vec2(pos.x-7.75,pos.z);
      if(st.x>=0.&&st.x<3.99&&st.y>.0){
        vec2 uv=vec2(st.x*.125+(west?0.:.5),1.-st.y*.5);
        vec3 shadow=texture(planterMap,uv).rgb;
        float density=pos.y<6.45?shadow.r:pos.y<9.35?shadow.g:shadow.b;
        outRgb*=1.-density*vec3(.304,.268,.206)*smoothstep(.34,.88,outRgb.g);
      }
    }
    if(exterior>.4&&studio<.5){
      outRgb=outsideSurface(outRgb,n,refl,boxUV,source,style,edge,dist);
    }
    #ifdef CUTAWAY
    if(studio>.5&&clipHeight<12.5&&pos.y>clipHeight-2.02){
      // A cut model is illuminated from above. Keep the underlying light
      // variation while exposing rooms such as the enclosed garages.
      vec3 finish=vec3(.89,.855,.805);
      float fill=.068;
      if(style==1.||style==30.){finish=vec3(.992,.974,.944);fill=.48;}
      if(style==2.||style==28.||style==29.||style==14.)fill=.46;
      if(pos.y<1.6&&pos.z> -6.05&&pos.z<2.10&&pos.x<14.2&&pos.x>0.){
        fill=abs(n.y)>.9?.82:.61;
        finish=vec3(.806,.767,.718)+.033*grain(2.,boxUV,n).x;
      }
      outRgb=mix(outRgb,finish,fill);
    }
    #endif
    if(style==58.)outRgb=vec3(.079,.060,.042);
    else if(isPressed>.1)outRgb=mix(outRgb,vec3(1.,.75,.26),isPressed*.6);
  }
  // Entry panel. Button centres, speaker and lens use the measured coordinates
  // of the separate pieces. A recessed bezel catches a thin crescent of light.
  if(style>=70.&&style<=74.){
    vec2 p=vec2(-pos.z-6.185,pos.y-1.42);
    vec2 q=vec2(abs(p.x)-.045,p.y-clamp(floor(p.y/.065+.5),-1.,1.)*.065);
    float d=length(q);
    float anisotropy=hash(floor(pos*vec3(16.,1700.,9.)))-.5;
    float shadowKey=.17*exp(-69.*max(0.,d-.019));
    float specular=.25*exp(-19.*abs(refl.y-.33))+.083*sin(10.*refl.y+refl.x*3.);
    if(style==70.){
      float frame=1.-smoothstep(.0,.004,abs(abs(p.x)-.094));
      float plate=.58+.16*refl.y+specular+.033*anisotropy+frame*.16;
      plate-=shadowKey+.09*exp(-45.*abs(p.y-.116));
      outRgb=vec3(.99,.961,.934)*plate;
    }else if(style==71.){
      outRgb=vec3(.066,.065,.060)+vec3(.119,.142,.159)*(.72+.4*refl.y)
        +.077*exp(-10.*abs(p.y-.24));
      outRgb+=vec3(.89,.043,.013)*(1.-smoothstep(.001,.0035,length(p-vec2(-.045,.23))));
    }else if(style==72.){
      if(p.y>.15)d=length(p-vec2(.0,.227));
      float key=.71+.13*refl.y+specular+.04*anisotropy-.22*smoothstep(.011,.019,d);
      float rim=exp(-710.*abs(d-.017));
      outRgb=vec3(.98,.955,.933)*key+vec3(.69,.86,1.)*rim*.22;
    }else if(style==73.){
      vec2 uv=p-vec2(0.,.227);
      outRgb=vec3(.044,.075,.106)+vec3(.17,.21,.23)*exp(-192.*abs(length(uv)-.010));
      outRgb+=vec3(.78,.89,.98)*(1.-smoothstep(.001,.0032,length(uv-vec2(.004,.006))));
    }else outRgb=vec3(.021,.022,.024);
  }else if(style==75.){
    float gloss=.051+.143*smoothstep(.22,.96,refl.y);
    outRgb=mix(outRgb,vec3(.106,.092,.084),.53)+.057*edge+gloss*district(refl,3.8);
  }else if(style==76.){
    float chip=grain(23.,pos.xz*4.52,n).x;
    outRgb=vec3(.157,.102,.056)*(.97+chip*1.41);
  }
  #endif
  if((edgeCount>0||liftLight.y>.0)&&exterior<.9&&opacity>.99)outRgb=portalLight(outRgb,pos,n,dist);
  float haze=smoothstep(19.,161.,dist)*.57*(1.-studio);
  displayColor=vec4(mix(outRgb,vec3(.78,.82,.86),haze),opacity);
}`;Ee();Ae();Ee();Ae();function Eo(i,e,t,n,s){let r=i.length/3,a=new Uint8Array(r),o=new Float64Array(10),l=new Float64Array(10),c=new Float64Array(10),u=.05;for(let h=0;h<10;h++)u+=.124+h*.041,o[h]=(3.2+u*t)*7.5-.5,l[h]=(.35+u*n)*7.5-.5,c[h]=(3.2+u*s)*7.5-.5;for(let h=0;h<r;h++){let f=i[3*h]*7.5,d=i[3*h+1]*7.5,g=i[3*h+2]*7.5,b=0;for(let m=0;m<10;m++){let p=Math.min(46.999999,Math.max(0,f+o[m])),_=Math.min(46.999999,Math.max(0,d+l[m])),x=Math.min(46.999999,Math.max(0,g+c[m])),v=p|0,S=_|0,A=x|0,R=v+S*48+A*2304,P=p-v,w=_-S,M=x-A,C=(e[R]*(1-P)+e[R+1]*P)*(1-w)+(e[R+48]*(1-P)+e[R+49]*P)*w,U=(e[R+2304]*(1-P)+e[R+2305]*P)*(1-w)+(e[R+2352]*(1-P)+e[R+2353]*P)*w,k=C*(1-M)+U*M;b+=k*k*(.124+m*.041)}a[h]=Math.round(255*Math.exp(-8.1*b/65025))}return a}function Ju(i,e,t,n){let s=Math.cos(i),r=Math.sin(i),a=(-.585*s-.65*r)/e,o=.486/n,l=(-.585*r+.65*s)/t,c=Math.hypot(a,o,l);return[a/c,o/c,l/c]}Ee();Ae();function Zu(i,e,t,n){return i===-4.83&&e===1.36||i===-5.35&&e===-16.12||i===-14.8&&e===9.4||i===20.88&&e===-7.87||i===22.52&&e===10.02||i===16.15&&e===18.1?2:t?+(t==="island_tree_01"):+(n%3===0)}function $u(i,e,t,n,s,r,a,o){if(!o){let f=t/(n?5.026:4.556),d=.836+.141*Math.abs(Math.sin(i*.71+e));return[f*d,f*d,f]}if(n===2){let f=t/4.77;return i===-4.83?[1.5,1.58,2.035]:i===-5.35?[1.97,1.82,2.264]:i===-14.8?[1.64,1.51,2.067]:i===20.88?[1.7,1.88,2.26]:[f*.897,f*.913,f*1.214]}let l=t/(n?5.026:4.556),c=s||l,u=r||l,h=a||l;if(i===-5.1&&e===15.75)return[c*1.36,u*1.25,h*1.32];if(i===-2.8&&e===-19.25)return[c*1.38,u*1.4,h*1.42];if(Math.abs(i)<32&&Math.abs(e)<35){let f=1.04+.17*Math.abs(Math.sin(i*.98+e));return[c*f,u*f,h*(1.015+.19*Math.abs(Math.cos(i-.5*e)))]}return[c,u,h]}function Qu(i){for(let e=0;e<i.length;e+=12){let t=1.11+.155*Math.abs(Math.sin(e*.361));for(let n=e;n<e+3;n++){let s=.5*(i[n]+i[n+6]);for(let r=n;r<n+12;r+=3)i[r]=s+(i[r]-s)*t}}return i}var Nb=`
varying vec3 local;
varying vec3 worldPos;
varying vec2 tile;
varying vec3 N;
varying vec3 trunkN;
uniform float scale;
attribute vec2 attenuation;
varying float access;
varying vec2 canopy;
void main(){
  local=position;
  trunkN=normal;
  tile=uv;
  vec3 radial=position-vec3(.05,.70*scale,.18);
  worldPos=(modelMatrix*vec4(position,1.)).xyz;
  canopy=attenuation;
  #ifdef LEAF
    vec3 n=radial+vec3(.01);
  #else
    vec3 n=normal;
  #endif
  vec3 squaredScale=vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),
      dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz));
  N=normalize(mat3(modelMatrix)*(n/squaredScale));
  access=.4*position.y/scale+.6*clamp(length(radial)/2.05,0.,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);
}`,zb=`
uniform sampler2D tex;
uniform float scale;
varying vec3 local;
varying vec3 worldPos;
varying vec2 tile;
varying vec3 N;
varying vec3 trunkN;
varying float access;
varying vec2 canopy;
void main(){
  vec3 n=normalize(N);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  vec3 offset=cameraPosition-worldPos;
  float dist=length(offset);
  float lighting=max(0.,dot(n,sun));
  float shadow=mix(.75,1.,smoothstep(.2,4.5,worldPos.y));
  // The west side of the schoolyard is in the building's shadow.
  shadow*=1.-.4*smoothstep(14.5,16.9,worldPos.x)*(1.-smoothstep(8.,13.,worldPos.y))*
      smoothstep(-1.,7.,-worldPos.z)*(1.-smoothstep(14.,21.,-worldPos.z));
  bool broad=scale>4.65&&scale<4.88;
  float alpha=1.;
  vec3 color;
  #ifdef LEAF
    vec4 leaf=texture2D(tex,tile);
    float threshold=mix(broad?.304:.244,broad?.153:.095,smoothstep(3.,25.,dist));
    if(leaf.a<threshold*.46)discard;
    alpha=smoothstep(threshold*.46,threshold+.129,leaf.a);
    // Warm translucent rims against the sun and cool, much darker inner
    // leaves. Both vary across branches, not with the camera's azimuth.
    float beam=dot(sun,-normalize(offset));
    float through=pow(max(0.,beam),4.);
    float top=.32*access+.68*canopy.y;
    float surface=.5+.5*sin(dot(local,vec3(7.5,9.3,4.2)))*sin(dot(local,vec3(3.1,-13.,5.)));
    float shift=sin(dot(worldPos-local,vec3(.63,.203,-.47)));
    float diffuse=pow(canopy.x,broad?1.26:1.76)*(.29+.52*lighting+.37*surface);
    float y=dot(leaf.rgb,vec3(.25,.68,.07));
    vec3 spring=vec3(.631+.117*shift,.843,.354+.101*shift)*y;
    vec3 green=mix(spring,leaf.rgb,.38);
    if(broad)green=mix(green,vec3(y),.171)*vec3(1.,.911,.853);
    vec3 sky=vec3(.134,.173,.238)+vec3(.296,.339,.426)*top;
    vec3 key=vec3(1.286,1.046,.538)*diffuse;
    float back=through*(.22+.78*canopy.x);
    vec3 bounced=vec3(.65,.526,.236)*back;
    color=green*(sky+key+bounced);
    color+=vec3(.106,.134,.069)*diffuse*diffuse*surface+.012*top;
    color/=max(1.,.68+.535*color.g);
  #else
    // Non-uniform scale and twisted trunks need two independent bark
    // projections. Blend around the cylinder, including at a fork.
    float split=pow(abs(trunkN.x),4.);
    split/=max(.001,split+pow(abs(trunkN.z),4.));
    float size=scale>4.9?1.73:broad?1.64:1.55;
    float h=(local.y+dot(local.xz,vec2(.084,.041)))*size*(scale>4.9?.48:.93);
    vec2 u=vec2(local.x+.024*sin(local.y*3.),0.);
    vec2 w=vec2(local.z-.026*cos(local.y*3.4),0.);
    vec3 grain=mix(texture2D(tex,vec2(u.x*size,h)).rgb,
                   texture2D(tex,vec2(w.x*size,h+.43)).rgb,split);
    float base=.41+.55*smoothstep(-.02,.37,local.y);
    vec3 dry=grain*(scale>4.9?vec3(1.39,1.416,1.51):vec3(1.,.959,.977));
    if(broad){
      dry=(dry*1.27-.13)*vec3(.817,.833,.82);
      base*=.648+.302*smoothstep(-.02,.475,local.y);
    }
    color=max(vec3(.019),dry*1.11-.023)*base*(vec3(.479,.557,.649)+.16*canopy.y+
      vec3(1.24,1.11,.88)*canopy.x*lighting);
  #endif
  color*=shadow;
  color=mix(color,vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57);
  gl_FragColor=vec4(color,alpha);
}`,Ob=`
varying vec2 tile;
varying vec3 tint;
varying float dist;
void main(){
  vec3 center=instanceMatrix[3].xyz;
  vec3 diff=cameraPosition-center;
  vec3 right=normalize(vec3(diff.z,0.,-diff.x));
  vec3 point=center+right*position.x*instanceMatrix[0].x+vec3(0.,uv.y*instanceMatrix[1].y,0.);
  tile=uv;
  float crown=.17*smoothstep(.15,.83,uv.y);
  float balance=.62+crown+.185*smoothstep(.29,.96,uv.y-uv.x*.39);
  tint=instanceColor*balance;
  dist=length(diff);
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`,kb=`
uniform sampler2D tex;
varying vec2 tile;
varying vec3 tint;
varying float dist;
void main(){
  vec4 leaf=texture2D(tex,tile);
  if(leaf.a<.15) discard;
  float alpha=smoothstep(.15,.43,leaf.a);
  float height=smoothstep(.001,.139,tile.y);
  vec3 plant=max(vec3(.018),leaf.rgb*vec3(.983,.952,.802)-vec3(.057,.062,.032));
  plant*=.57+.43*height;
  vec3 col=mix(plant*tint,vec3(.728,.78,.85),smoothstep(19.,165.,dist)*.65);
  gl_FragColor=vec4(col,alpha);
}`;function ef(i,e,t){let n=new DataView(i.buffer,i.byteOffset+e.p),s=n.getUint32(0,!0),r=n.getUint32(4,!0);e.p+=8;let a=new ht,o=new Int16Array(i.buffer,i.byteOffset+e.p,s*3);if(a.setAttribute("position",new je(Float32Array.from(o,l=>l/6e3),3)),e.p+=6*s,t){Qu(a.attributes.position.array);let l=new Uint16Array(i.buffer,i.byteOffset+e.p,2*s);a.setAttribute("uv",new je(l,2,!0)),e.p+=4*s}return a.setIndex(new je(new Uint16Array(i.buffer,i.byteOffset+e.p,r),1)),e.p+=2*r,t||a.computeVertexNormals(),a.computeBoundingSphere(),a}async function Bb(i){let e=await Fi(i),t={p:0},n=ef(e,t,!1),s=ef(e,t,!0),r=e.subarray(t.p,t.p+48**3),a=t.p+48**3;if(a<e.length){if((e.length-a)%6)throw Error("Непълен модел на клоните.");let o=n.index.array,l=new Uint16Array(e.buffer,e.byteOffset+a,(e.length-a)/2),c=new Uint16Array(o.length+l.length);c.set(o),c.set(l,o.length),n.setIndex(new je(c,1)),n.userData.branches=o.length}if(r.length!==48**3)throw new Error("Непълен модел на короната.");return{geometryWood:n,geometryTop:s,density:r}}async function tf(i,e,t,n){let{signal:s,url:r,image:a}=n,o="tree-"+e,l=()=>a(r(o+".webp")),[c,u,h,f]=await Promise.all([n.compact?l():a(r(o+"-high.webp")).catch(R=>{if(s.aborted)throw R;return l()}),a(r(o+"-wood.webp")),Zn(r(o+".bin"),s,Bb),t]);if(s.aborted||!f.length){c.dispose(),u.dispose();return}u.wrapS=u.wrapT=Bn,c.anisotropy=2;let{geometryWood:d,geometryTop:g,density:b}=h;function m(R,P,w,M){let C=new ht;C.setIndex(R.index);for(let N in R.attributes)C.setAttribute(N,R.attributes[N]);C.boundingSphere=R.boundingSphere,C.boundingBox=R.boundingBox;let U=Eo(R.attributes.position.array,b,...w),k=new Uint8Array(U.length*2);for(let N=0;N<U.length;N++)k[2*N]=U[N],k[2*N+1]=P[N];return C.setAttribute("attenuation",new je(k,2,!0)),new Ye(C,M)}let p=Eo(d.attributes.position.array,b,0,1,0),_=Eo(g.attributes.position.array,b,0,1,0),x=(R,P)=>new at({uniforms:{tex:{value:R},scale:{value:e===2?4.77:e?5.007:4.533}},defines:P?{LEAF:1}:{},vertexShader:Nb,fragmentShader:zb,side:Ze,alphaToCoverage:P,toneMapped:!1}),v=x(u,!1),S=x(c,!0);d.computeBoundingBox(),g.computeBoundingBox(),i.userData.maps.push(c,u);let A=performance.now();for(let[,R,P,w,M,C,U,k,N,W]of f){let D=new Pt;D.position.set(R,w,-P),D.rotation.y=U??R+P;let[Y,V,Z]=$u(R,P,M,e,k,N,W,C);D.scale.set(Y,Z,V);let ie=Ju(D.rotation.y,D.scale.x,D.scale.z,D.scale.y);if(D.add(m(d,p,ie,v),m(g,_,ie,S)),d.userData.branches){let re=D.children[0].geometry,Re=d.userData.branches;re.setDrawRange(0,Re),D.userData.branchLevel=(Xe,et,Ve)=>{let j=(R-Xe)**2+(P-et)**2,J=(re.drawRange.start?14:16)*Math.max(1,Ve);j<J*J?re.setDrawRange(0,Re):re.setDrawRange(Re,re.index.count-Re)}}if(D.matrixAutoUpdate=!1,D.updateMatrix(),D.userData.bounds=d.boundingBox.clone().union(g.boundingBox).applyMatrix4(D.matrix),D.renderOrder=8,i.add(D),performance.now()-A>10){if(globalThis.scheduler?.yield?await globalThis.scheduler.yield():await new Promise(re=>setTimeout(re,0)),s.aborted)return;A=performance.now()}}}async function Vb(i,e,t,n){let{signal:s,url:r,image:a}=n,o=e===2,[l,c]=await Promise.all([a(r(o?"hedge.webp":"tree-"+e+"-distant.webp")),t]);if(s.aborted||!c.length){l.dispose();return}let u=new Wn(new vn(1,1),new at({uniforms:{tex:{value:l}},vertexShader:Ob,fragmentShader:kb,alphaToCoverage:!0,toneMapped:!1,side:Ze}),c.length);u.renderOrder=9,u.frustumCulled=!1;let h=new Ut;for(let f=0;f<c.length;f++){let[,d,g,b,m]=c[f],p=o?Math.max(.25,m)*1.44:m*(e?1.05:1.16),_=new Ge(.9,.925,.91).multiplyScalar(.74+.28*Math.abs(Math.sin(d*g)));h.position.set(d,b-(o?.025:p*.022),-g),h.scale.set(p*(o?1.32:1),p,1),h.updateMatrix(),u.setMatrixAt(f,h.matrix),u.setColorAt(f,_)}u.instanceMatrix.needsUpdate=!0,i.add(u),i.userData.maps.push(l)}function Gb(i=[]){let e=[[],[],[]],t=[[],[],[]];return i.forEach((n,s)=>{let[r,a,o,,,l]=n;if(!r){t[2].push(n);return}let c=Zu(a,o,l,s);c===2||Math.hypot(a-7.1,o-4.85)<(l?56:23.7)?e[c].push(n):t[c].push(n)}),{close:e,far:t}}async function nf(i,e,t){let n=new Pt;n.userData.maps=[],e.add(n);let s=Promise.resolve(i).then(Gb),r=o=>{t.signal.aborted||console.warn("Озеленяване",o.message)},a=[0,1,2].map(o=>{let l=s.then(({far:c})=>c[o]);if(o<2){let c=s.then(({close:h})=>h[o]),u=tf(n,o,c,t).then(()=>[],h=>(r(h),c));l=Promise.all([l,u]).then(([h,f])=>h.concat(f))}if(o===0){let c=s.then(({close:h})=>h[2]),u=tf(n,2,c,t).then(()=>[],h=>(r(h),c));l=Promise.all([l,u]).then(([h,f])=>h.concat(f))}return Vb(n,o,l,t).catch(r)});return await Promise.all(a),n}Ee();Ae();var Hb=`
attribute vec4 profile;
varying vec4 field;
varying vec3 world;
void main(){
  field=profile;
  world=position;
  vec3 ray=position-cameraPosition;
  float range=length(ray);
  float z=clamp(224.+3.4*log2(range/225.),223.,248.);
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray*(z/range),1.);
}`,Wb=`
varying vec4 field;
varying vec3 world;
void main(){
  float range=length(world-cameraPosition);
  vec3 haze=vec3(.785,.825,.858);
  vec3 col;
  if(field.z<0.){
    float slope=field.y;
    float az=atan(world.x,-world.z);
    float wood=.52+.19*sin(az*121.+world.y*.006)
      +.15*cos(az*93.+world.y*.195)+.12*sin(az*234.+world.y*.111);
    vec3 hill=mix(vec3(.215,.297,.249),vec3(.307,.386,.283),wood);
    hill*=.79+.33*smoothstep(-.2,.65,slope);
    float air=clamp(.24+.065*log2(range/160.),.26,.78);
    col=mix(hill,haze,air);
  }else{
    vec2 grid=vec2(field.x/3.3,field.y/3.02);
    vec2 size=fwidth(grid);
    vec2 p=abs(fract(grid)-.5);
    float glass=1.-smoothstep(.20,.33,max(p.x,p.y));
    glass=mix(glass,.34,smoothstep(.22,.82,max(size.x,size.y)));
    float base=.675+.17*field.z;
    vec3 render=vec3(.98,.939,.917)*base;
    vec3 pane=vec3(.20,.279,.325);
    col=mix(render,pane,glass*.85);
    col*=.67+.33*smoothstep(-1.,8.,field.y);
    col=mix(col,haze,clamp(.54+.255*range/1120.,.54,.84));
  }
  gl_FragColor=vec4(col,1.);
}`;function sf(i){let e=new Int16Array(i),t=0,n=e[t++],s=e[t++];if(n!==1024||s!==5)throw new Error("Непознат профил на релефа");let r=[],a=[],o=[];function l(f,d,g,b,m,p){r.push(f+7.1,g,-d-4.85,f+7.1,b,-d-4.85),a.push(m,g-b,p,1,m,0,p,0)}function c(f,d){o.push(f,f+1,d,d,f+1,d+1)}for(let f=0;f<s;f++){let d=r.length/3,g=t;for(let b=0;b<n;b++){let m=e[t++],p=e[t++]*.1,_=b*2*Math.PI/n,x=e[g+(b+n-1)%n*2+1]*.1,v=e[g+(b+1)%n*2+1]*.1,S=Math.atan2(v-x,4*Math.PI*m/n)*Math.cos(_+.9);l(m*Math.sin(_),m*Math.cos(_),p,p-m*.18,_,-1);let A=a.length;a[A-7]=a[A-3]=S,c(d+b*2,d+(b+1)%n*2)}}for(;t<e.length;){let f=e[t++],d=e[t++]*.1,g=e[t++];if(f<3||f*2>e.length-t)throw new Error("Непълен контур");let b=d+g*3.02+.26;for(let m=0;m<f;m++){let p=t+2*m,_=t+2*((m+1)%f),x=e[p]*.1,v=e[p+1]*.1,S=e[_]*.1,A=e[_+1]*.1,R=Math.hypot(S-x,A-v);if(R<.15)continue;let P=(A-v)/R,w=(x-S)/R;P*x+w*v>0&&(P=-P,w=-w);let M=Math.max(0,-P*.585-w*.65),C=r.length/3;l(x,v,b,d,0,M),l(S,A,b,d,R,M),c(C,C+2)}t+=2*f}let u=new ht;u.setAttribute("position",new je(new Float32Array(r),3)),u.setAttribute("profile",new je(new Float32Array(a),4)),u.setIndex(o);let h=new Ye(u,new at({vertexShader:Hb,fragmentShader:Wb,side:Ze,toneMapped:!1}));return h.frustumCulled=!1,h.renderOrder=9,h}Ee();Ae();function qb(){let i=[],e=[],t=[],n=4271,s=()=>(n=Math.imul(n,1664525)+1013904223>>>0)/4294967296,r=(c,u,h,f,d=0)=>(i.push(c.x,c.y,c.z),e.push(u,h,f,d),i.length/3-1),a=new L(0,1,0),o=Math.PI*2;for(let c=0;c<94;c++){let u=1-1.855*(c+.33)/94,h=Math.sqrt(1-u*u),f=2.399963*c+s()*.064,d=new L(Math.sin(f)*h,u,Math.cos(f)*h),g=d.clone().cross(a).normalize(),b=g.clone().cross(d),m=d.clone().multiplyScalar(.091+s()*.016),p=s()*o,_=.0175+s()*.006,x=(.84+s()*.15)*(.79+.2*u);for(let S=0;S<4;S++){let A=g.clone().applyAxisAngle(d,p+S*Math.PI/2+s()*.08),R=A.clone().cross(d),P=.14+s()*.33,w=_*(.87+.28*s()),M=(U,k,N)=>m.clone().addScaledVector(A,U*w).addScaledVector(R,k*w).addScaledVector(d,N*w),C=r(M(.61,0,P*.44),.6,0,x*1.04);for(let[U,k,N]of[[0,0,0],[.4,.34,.29],[.86,.52,.86],[1.16,.33,.98],[1.25,-.04,.94],[1.1,-.44,1],[.72,-.49,.89],[.28,-.29,.34]]){let W=U+s()*.06;r(M(W,k,P*N+s()*.079),W,k,x*(.73+.33*Math.min(W,1)+.09*k+s()*.065))}for(let U=0;U<8;U++)t.push(C,C+1+U,C+1+(U+1)%8)}let v=r(m.clone().addScaledVector(d,.0042),0,0,x,1);for(let S=0;S<5;S++){let A=m.clone().addScaledVector(g,.0035*Math.sin(o*S/5)).addScaledVector(b,.0035*Math.cos(o*S/5)).addScaledVector(d,.001);r(A,0,0,x*.84,1),t.push(v,v+1+S,v+1+(S+1)%5)}}for(let c=0;c<7;c++){let u=c*2.4,h=new L(Math.cos(u),0,Math.sin(u)),f=h.clone().cross(a),d=.102+s()*.08,g=new L(0,-.076-c*.0195,0),b=.76+s()*.31,m=i.length/3;for(let p=0;p<=11;p++){let _=p/11,x=.34*d*Math.pow(Math.sin(Math.PI*_**.77),.74);for(let v of[-1,0,1]){let S=g.clone().addScaledVector(h,_*d).addScaledVector(f,v*x*(p%2?1:.95));S.y+=.043*Math.sin(_*3.25)-.046*_*_+Math.abs(v)*.21*x,r(S,_,v,b*(.63+.32*_+.058*v),2)}if(p)for(let v=0;v<2;v++){let S=m+p*3+v;t.push(S,S+1,S-3,S-3,S+1,S-2)}}}let l=new ht;return l.setAttribute("position",new wt(i,3)),l.setAttribute("plant",new wt(e,4)),l.setIndex(t),l}function rf(i){let e=new at({side:Ze,toneMapped:!1,vertexShader:`
      attribute vec4 plant;
      varying vec4 blade;
      varying vec3 point;
      varying float sun;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        point=p.xyz;
        blade=plant;
        sun=.86+.14*clamp((p.y-.89)*2.5,0.,1.);
        sun*=.85+.17*clamp(.5+(p.x-instanceMatrix[3].x)*4.7,0.,1.);
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }`,fragmentShader:`
      varying vec4 blade;
      varying vec3 point;
      varying float sun;
      void main(){
        vec3 n=normalize(cross(dFdx(point),dFdy(point)));
        float softLight=.9+.1*dot(n,normalize(vec3(.8,.95,.45)));
        vec3 col;
        if(blade.w<.5){
          col=mix(vec3(.75,.79,.46),vec3(1.,.992,.957),smoothstep(.15,.83,blade.x));
          col*=1.08+.042*abs(blade.y);
        }else if(blade.w<1.5){
          col=vec3(.964,.829,.422);
        }else{
          float side=abs(blade.y);
          float angle=blade.x-side*.246;
          float width=clamp(fwidth(blade.y),.012,.22);
          float veins=1.-smoothstep(.002,width+.006,abs(fract(angle*7.)-.5));
          float centre=1.-smoothstep(.01,.027+width,side);
          col=mix(vec3(.111,.252,.078),vec3(.394,.498,.175),.56*side+.38*blade.x);
          col+=vec3(.083,.098,.041)*veins+vec3(.18,.167,.077)*centre;
          softLight+=.22*abs(n.y);
        }
        gl_FragColor=vec4(col*blade.z*sun*softLight,1.);
      }`}),t=new Pt,n=qb(),s=new Oe,r=new Map;for(let o of i){let l=Math.round(o[1]);r.has(l)||r.set(l,[]),r.get(l).push(o)}let a=0;for(let o of r.values()){let l=new Wn(n,e,o.length);o.forEach(([c,u,h],f)=>{let d=.9+.19*Math.sin(a*17.53)**2;s.makeRotationY(a++*2.4).scale(new L(d,1,d)).setPosition(c,h,-u),l.setMatrixAt(f,s)}),l.computeBoundingSphere(),l.computeBoundingBox(),l.renderOrder=7,t.add(l)}return t}Ee();Ae();var Ao=Ef(Af());var oc=i=>new Ge().setHex(i,mn);function lc(i){let e=[];for(let[n,s,r,a]of i)e.push(n,0,-r,s,0,-r,n,0,-a,n,0,-a,s,0,-r,s,0,-a);let t=new ht;return t.setAttribute("position",new je(new Float32Array(e),3)),t}function af(i){let e=new Pt,t=new ls;for(let[s,[r,a]]of i.entries())s?t.lineTo(r,a):t.moveTo(r,a);t.closePath();let n=new Ye(new tr(t),new Hn({transparent:!0,opacity:.18,color:oc(16761431),toneMapped:!1,depthWrite:!1}));n.rotation.x=-Math.PI/2,n.renderOrder=10,e.add(n);for(let[s,r]of[[.069,6554403],[.033,16764790]]){let a=i.map(([l,c],u)=>{let[h,f]=i[(u+1)%i.length];return[Math.min(l,h)-s,Math.max(l,h)+s,Math.min(c,f)-s,Math.max(c,f)+s]}),o=new Ye(lc(a),new Hn({color:oc(r),toneMapped:!1}));o.position.y=s<.05?.013:0,e.add(o)}return e}var To=class{constructor(e){let t=new Hn({color:oc(6901325),toneMapped:!1});this.upper=new Ye(lc(cn.residential),t),this.lower=new Ye(lc(cn.ground),t);let n=new Ye(new vn(230,230),new at({vertexShader:`
      varying vec2 floorPos;
      void main(){
        floorPos=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,fragmentShader:`
      varying vec2 floorPos;
      float block(vec2 p,vec2 span){
        vec2 d=abs(p)-span;
        return length(max(d,vec2(0.)))+min(max(d.x,d.y),0.);
      }
      void main(){
        vec2 p=floorPos;
        float contact=min(block(p-vec2(-1.61,.225),vec2(5.5,6.73)),block(p-vec2(0.,1.02),vec2(7.12,5.91)));
        float shadowDistance=min(block(p-vec2(2.1,2.7),vec2(8.10,7.98)),
                       block(p-vec2(3.1,5.0),vec2(6.32,6.56)));
        float shade=.48*exp(-max(0.,contact)*1.6)+.14*(1.-smoothstep(-2.,2.,shadowDistance));
        float vignette=smoothstep(7.,70.,length(p));
        vec3 paper=mix(vec3(.96,.935,.90),vec3(.69,.64,.625),vignette);
        gl_FragColor=vec4(paper*(1.-shade),1.);
      }`}));n.rotation.x=-Math.PI/2,n.position.set(7.1,.004,-4.85),this.base=n,this.lots=Ao.default.footprints.map(af),this.zones=Ao.default.ground.map(af),e.add(this.upper,this.lower,this.base,...this.lots,...this.zones),this.set({})}set({model:e,level:t,cut:n,selectedLot:s,selectedZone:r}){this.zones.forEach((a,o)=>{a.visible=!!e&&t===0&&r===o+1&&Math.abs(n-Dn[0]-cn.z)<.06,a.visible&&(a.position.y=n+.012,a.children[0].position.y=Ao.default.parcels[o].base+.025-a.position.y)}),this.lots.forEach((a,o)=>{a.visible=!!e&&t>0&&s===o+1&&Math.abs(n-Dn[t]-cn.z)<.06,a.visible&&(a.position.y=n+.012,a.children[0].position.y=Dn[t]+.045-a.position.y)}),this.base.visible=!!e,this.lower.visible=!!e&&t===0,this.upper.visible=!!e&&t>0,this.lower.position.y=this.upper.position.y=e?n+.002:0}};Ee();Ae();var Ct=224,di=2*Math.PI/Ct,cc=Array.from({length:Ct},(i,e)=>(e+.5)*di),Ss=cc.map(i=>[Math.sin(i),Math.cos(i)]),Xb=cc.map(i=>Math.sin(i-di*.5)),jb=cc.map(i=>Math.cos(i-di*.5)),Yb=Ss.map(([i])=>Math.min(1,Math.abs(i)+di*.5)),Kb=Ss.map(([,i])=>Math.min(1,Math.abs(i)+di*.5));function Jb(i,e,t,n){let s;do{s=!1;for(let r of cf){let a=2*i,o=2-a;r[a]>e||r[a+1]<e||r[o]>n+1e-5||r[o+1]<t-1e-5||(r[o]<t&&(t=r[o],s=!0),r[o+1]>n&&(n=r[o+1],s=!0))}}while(s);return[i,e,t,n]}var cf=cn.residential.flatMap($b),Zb=Object.entries(vc).map(([i,{pivot:e,center:t,width:n}])=>{let s=+(Math.abs(t[0]-e[0])>Math.abs(t[1]-e[1]));return[i,...Jb(s,t[s],t[1-s]-n*.5,t[1-s]+n*.5)]}),of=i=>i<0?i+Ct:i>=Ct?i-Ct:i,fi=(i,e)=>Math.atan2(i,e)/di,Ro=(i,e)=>i-e>Ct/2?i-Ct:i-e<-Ct/2?i+Ct:i;function lf(i){let e=new Map;function t(s,r,a,o,l){let c=[s,r,a].join("/");e.has(c)||e.set(c,{axis:s,pos:r,direction:a,edges:[]}),e.get(c).edges.push([o,l])}for(let[s,r,a,o]of i)t(0,s,-1,a,o),t(0,r,1,a,o),t(1,a,-1,s,r),t(1,o,1,s,r);let n=[];for(let{axis:s,pos:r,direction:a,edges:o}of e.values()){o.sort((u,h)=>u[0]-h[0]);let[l,c]=o[0];for(let[u,h]of o.slice(1))u<=c+1e-4?c=Math.max(c,h):(n.push([s,r,a,l,c]),l=u,c=h);n.push([s,r,a,l,c])}return n}function $b([i,e,t,n]){return e<=.351&&t<=7.53&&n>=8.13?[[i,e,t,7.53],[i,e,8.13,n]]:i>=13.849&&t<=4.2&&n>=4.8?[[i,e,t,4.2],[i,e,4.8,n]]:t>=9.949&&n<=10.301&&i<=8.53&&e>=9.13?[[i,8.53,t,n],[9.13,e,t,n]]:[[i,e,t,n]]}var Qb=[lf(cn.ground),lf(cf)],br=class{constructor(){this.depth=new Float32Array(Ct),this.facing=new Uint8Array(Ct),this.left=new Float64Array(Ct),this.right=new Float64Array(Ct),this.lDepth=new Float32Array(Ct),this.rDepth=new Float32Array(Ct),this.open=!0}edge(e,t,n,s){if(Math.abs(t)<.025)return;if(this.clip){let u=(e?this.ny:this.nx)*t-this.distance,h=e?this.nx:this.ny;if(Math.abs(h)<1e-5){if(u<=0)return}else{let f=-u/h;if(h>0?n=Math.max(n,f):s=Math.min(s,f),s<=n)return}}let r=e?fi(n,t):fi(t,n),a=Ro(e?fi(s,t):fi(t,s),r),o=Math.min(r,a),l=Math.max(r,a),c=e?jb:Xb;for(let u=Math.floor(o);u<l;u++){let h=of(u);if(!this.facing[h])continue;let f=Math.min(Math.abs(c[h]),Math.abs(c[(h+1)%Ct]));if(f<1e-4)continue;let d=Math.abs(t)/f+.08;if(o<=u&&l>=u+1){this.depth[h]=Math.min(this.depth[h],d);continue}o<=u&&l-u>this.left[h]&&(this.left[h]=l-u,this.lDepth[h]=d),l>=u+1&&o-u<this.right[h]&&(this.right[h]=o-u,this.rDepth[h]=d),this.left[h]>=this.right[h]&&(this.depth[h]=Math.min(this.depth[h],Math.max(this.lDepth[h],this.rDepth[h])))}}update(e,t,n,s=null,r=!1){let{pitch:a,yaw:o,lift:l,doors:c}=e,u=n.position.x,h=-n.position.z,f=Math.sin(o*Xt),d=Math.cos(o*Xt),g=0,b=0,m=-1.001;if(this.clip=!!s,s){let{normal:S,mesh:A,bounds:R}=s,P=this.nx=S.x,w=this.ny=-S.z,M=A.position.x,C=-A.position.z,U=P*(u-M)+w*(h-C),k=P*f+w*d;u-=2*U*P,h-=2*U*w,f-=2*k*P,d-=2*k*w,this.distance=U+.018;let N=Math.hypot(M-u,C-h);N>R.radius+.02&&(g=(M-u)/N,b=(C-h)/N,m=Math.cos(Math.asin((R.radius+.02)/N)+di))}this.x=u,this.y=h;let p=Math.tan(.5*n.fov*Xt),_=Math.cos(a*Xt)-Math.abs(Math.sin(a*Xt))*p,x=_<=0?Math.PI:Math.min(Math.PI,Math.atan2(n.aspect*p,_)+di),v=Math.cos(x);this.depth.fill(1/0),this.left.fill(0),this.right.fill(1);for(let S=0;S<Ct;S++)this.facing[S]=Ss[S][0]*f+Ss[S][1]*d>=v&&Ss[S][0]*g+Ss[S][1]*b>=m;for(let[S,A,R,P,w]of Qb[+!!t]){let M=S?h:u,C=S?u:h;(M-A)*R>.025&&this.edge(S,A-M,P-C,w-C)}if(t>0){if(r)for(let[S,A,R,P,w]of Zb){if(c?.["f"+t+"_"+S])continue;let M=R-(A?h:u);if(Math.abs(M)<.16)continue;let C=A?u:h;this.edge(A,M,P-C,w-C)}!c?.["u"+(t*2-1)]&&Math.abs(9.3-u)>.28&&this.edge(0,9.3-u,6.69-h,7.71-h),!c?.["u"+t*2]&&Math.abs(6.2-h)>.28&&this.edge(1,6.2-h,9.89-u,10.91-u)}(l?.level!==t||!l?.gap)&&this.edge(1,8.05-h,9.44-u,11.1-u),this.open=!1;for(let S=0;S<Ct;S++)if(this.facing[S]&&this.depth[S]===1/0){this.open=!0;break}return this.open}visible(e){let t=e.min.x-this.x,n=e.max.x-this.x,s=-e.max.z-this.y,r=-e.min.z-this.y,a=Math.max(0,t,-n),o=Math.max(0,s,-r),l=Math.hypot(a,o);if(l<.12)return!0;let c=fi(t,s),u=Ro(fi(t,r),c),h=Ro(fi(n,s),c),f=Ro(fi(n,r),c),d=Math.floor(Math.min(c,u,h,f)),g=Math.floor(Math.max(c,u,h,f));for(let b=d;b<=g;b++){let m=of(b);if(!this.facing[m])continue;let p=this.depth[m]+.08;if(p>=l&&p*Yb[m]>=a&&p*Kb[m]>=o)return!0}return!1}};function Co(i,e,t,n,s,r,a,o,l,c,u,h,f,d){let g=c-i;if(g>0?n<=c+.08:s>=c-.08)return!1;let b=g/((g>0?n:s)-i),m=g/((g>0?s:n)-i);return e+(r-e)*(e>r?b:m)>u&&e+(a-e)*(e<a?b:m)<h&&t+(o-t)*(t>o?b:m)>f&&t+(l-t)*(t<l?b:m)<d}function hf({x:i,y:e,z:t},n){let s=n.min.x,r=n.max.x,a=-n.max.z,o=-n.min.z,l=n.min.y,c=n.max.y;return!!(i>14.24&&r<0&&Co(i,e,t,s,r,a,o,l,c,14.06,.4,11.38,.5,3.4)||e<-.1&&a>.35&&Co(e,i,t,a,o,s,r,l,c,.14,.12,14.04,.94,3.35)||i<-.06&&s>14.23&&Co(i,e,t,s,r,a,o,l,c,.15,-1.2,5.33,.92,3.4)||e>11.87&&o<0&&Co(e,i,t,a,o,s,r,l,c,11.59,9.25,14.11,.45,3.38))}function uf({x:i,y:e,z:t},n,s){let r=n.min.y,a=n.max.y;if(t>r-.1&&t<a+.1)return!1;for(let o=1;o<=3;o++){let l=s[o]-.1;if(t<l?r<=l+.025:a>=l-.025)continue;let c=(l-t)/(r-t),u=(l-t)/(a-t),h=Math.max(c,u),f=Math.min(c,u),d=i+(n.min.x-i)*(n.min.x<i?h:f),g=i+(n.max.x-i)*(n.max.x>i?h:f);if(d<.03||g>14.17)continue;let b=e+(-n.min.z-e)*(-n.min.z>e?h:f);if(b>11.77)continue;let m=e+(-n.max.z-e)*(-n.max.z<e?h:f);if(!(m<(g<4.07?-2.07:g<10.95?-1.62:.03))&&!(g>9.42&&d<11.13&&m<9.98&&b>8.07)&&!(g>11.32&&d<13.88&&m<11.48&&b>(o===1?7.98:8.54)))return!0}return!1}var ev={APT3_LIVING:"a3_living",APT3_KITCHEN:"a3_living",APT3_BATH:"a3_bath",APT3_BED4:"a3_bed4",APT3_BED5:"a3_bed5",APT3_UTIL:"a3_util",APT4_LIVING:"a4_living",APT4_KITCHEN:"a4_living",APT4_BATH:"a4_bath",APT4_BED1:"a4_bed1",APT4_BED2:"a4_bed2"},Po=[];for(let[i,e,t,n,s,r,a]of xc){let o=Po.find(l=>l[0]===i&&l[1]===e&&l[2]===t&&l[3]<=s+.001&&l[4]>=n-.001);o?(o[3]=Math.min(o[3],n),o[4]=Math.max(o[4],s),o[5]=Math.min(o[5],r),o[6]=Math.max(o[6],a)):Po.push([i,e,t,n,s,r,a])}var ff={};for(let[i,e]of Object.entries(ev)){let t=Po.filter(([n,s,r,a,o])=>Mr[e].some(l=>{let c=2*n,u=2-c;return Math.abs(l[c+ +(s<0)]-r)<.435&&l[u]<o+.035&&l[u+1]>a-.035}));t.length&&(ff[i]={id:e==="a3_living"?"a3_kitchen":e,windows:t})}function df(i,e,t){let n=ff[i];return!n||t?.["f"+e+"_"+n.id]?Po:n.windows}function hc(i,e,t,n){let{z:s}=i,r=i.x+(i.offsetX||0),a=i.y+(i.offsetY||0),o=e.min.x,l=e.max.x,c=-e.max.z,u=-e.min.z,h=e.min.y-s-.018,f=e.max.y-s+.018;for(let[d,g,b,m,p,_,x]of n){let v=d?a:r,S=d?r:a,A=g*(b-v);if(A<-.05)continue;if(A<.05)return!0;let R=g*((d?c:o)-v),P=g*((d?u:l)-v),w=Math.max(A-.03,Math.min(R,P)-.018),M=Math.max(R,P)+.018;if(M<w)continue;let C=Math.min(A+.32,Math.max(w,A)),U=(m-S-.035)/(m-S>.035?A:C),k=(p-S+.035)/(p-S<-.035?A:C);if(U>k)continue;let N=(d?o:c)-S-.018,W=(d?l:u)-S+.018;if(U>0)M=Math.min(M,W/U);else if(U<0)w=Math.max(w,W/U);else if(W<0)continue;if(k>0)w=Math.max(w,N/k);else if(k<0)M=Math.min(M,N/k);else if(N>0)continue;if(!(w>M)&&!(f*A<(t+_-s-.035)*w)&&!(h*C>(t+x-s+.035)*M))return!0}return!1}var ln=i=>yr("models/"+i),Io=(i,e,t)=>new Oe().makeTranslation(i,t,-e),pf=([i,e,t])=>new L(i,t,-e),Ui=Ot.elevator,tv=(i,e)=>Zn(ln(i+".bin"),e,async t=>{let n=await Fi(t),s=new DataView(n.buffer,n.byteOffset).getUint32(0,!0),r=JSON.parse(new TextDecoder().decode(n.subarray(4,s+4)));if(r.schema!==2)throw Error("Непозната версия на модела.");if(r.groups.reduce((o,l)=>o+l.vb+l.ib,4+s)!==n.byteLength)throw Error("Непълен модел на сградата.");return{header:r,model:n,offset:4+s}});async function nv(i){let e=await Fi(i);if(e.length!==1536*1536)throw Error("Непълна карта на пода.");let t=new as(e,1536,1536,ps);return t.magFilter=Jt,t.minFilter=La,t.generateMipmaps=!0,t.needsUpdate=!0,t}function iv(i,e){let{model:t,header:n}=e,s=new Uint8Array(i.nv*20),r=i.nv<65535,a=r?new Uint16Array(i.ni):new Uint32Array(i.ni);Kn.decodeVertexBuffer(s,i.nv,20,t.subarray(e.offset,e.offset+i.vb)),e.offset+=i.vb,Kn.decodeIndexBuffer(new Uint8Array(a.buffer),i.ni,r?2:4,t.subarray(e.offset,e.offset+i.ib)),e.offset+=i.ib;let o=new ht,l=new Float32Array(i.nv*3),c=new Int16Array(s.buffer);for(let f=0;f<i.nv;f++)for(let d=0;d<3;d++){let g=c[f*10+d],b=Math.abs(g);l[f*3+d]=n.district?Math.sign(g)*(b<=21504?b/768:28+(b-21504)/62.56):g*n.radius/32766}o.setAttribute("position",new je(l,3));let u=new ai(s,20),h=new Uint16Array(i.nv*2);for(let f=0;f<i.nv;f++)h[f*2]=c[f*10+6],h[f*2+1]=c[f*10+7];return o.setAttribute("uv",new je(h,2,!0)),o.setAttribute("data",new bn(u,2,6,!1)),o.setAttribute("stone",new bn(u,4,8,!0)),o.setAttribute("shade",new bn(u,4,16,!0)),o.setIndex(new je(a,1)),o.computeBoundingBox(),o.computeBoundingSphere(),wu(o),o}function mf(i,e,t){let n=pf(i);return new Oe().makeTranslation(n.x,n.y,n.z).multiply(new Oe().makeRotationAxis(pf(e).normalize(),t*Xt)).multiply(new Oe().makeTranslation(-n.x,-n.y,-n.z))}function gf(i,e,t){return Uo(Fo((t-i)/(e-i),0,1))}function sv(i,e,t,n){let s=mf(t.pivot,t.axis,t.degrees*yc(n));if(!t.handle){i.transform(e,t.node,s);return}let r=t.handle,a=gf(0,.16,n)*(1-gf(.28,.53,n));i.transform(e,t.node,s,Math.abs(r.degrees)*a*Xt),i.transform(e,r.node,s.clone().multiply(mf(r.pivot,r.axis,r.degrees*a)))}var bf=new xe,vf=class{constructor(e,t,n,s=!1,r=new AbortController){let a=document.createElement("canvas"),o={alpha:!1,powerPreference:s?"default":"high-performance",antialias:!s,stencil:!1},l=a.getContext("webgl2",o);if(!l&&!s&&(s=!0,o.antialias=!1,o.powerPreference="default",l=a.getContext("webgl2",o)),!l||!Kn.supported)throw Error("WebGL 2");this.renderer=new yo({...o,canvas:a,context:l}),this.renderer.outputColorSpace=mn,this.renderer.debug.onShaderError=(h,f,d,g)=>{throw console.warn("3D",h.getProgramInfoLog(f)||h.getShaderInfoLog(g)||h.getShaderInfoLog(d)),new Error("WebGL shader")},this.scene=new Hs,this.studio={value:0},this.clipHeight={value:300},this.section=new To(this.scene),this.coverage=new br,this.screen=new Rn,this.vp=new Oe,this.reflected=new br,this.doorLight=new _c,this.materials=new Set,this.camera=new _t(71,1,.059,250),this.camera.rotation.order="YXZ",this.ray=new rr,this.control=r,this.canvas=a,a.style.cssText="display:block;width:100%;height:100%",a.setAttribute("aria-hidden","true"),this.host=e,this.redraw=t,this.parts=new Map,this.cabinHeight={value:Ot.levels[0]},this.roomMaps={value:null},this.localMaps={value:0},this.pending=new Map,this.moving=new Map,this.doors={},this.queue=[],this.home="bds";let c=navigator.deviceMemory||4;this.compact=s||c<4||matchMedia("(pointer:coarse)").matches||l.getParameter(l.MAX_TEXTURE_SIZE)<4096,this.mirrors=new Mo(this.scene,this.compact),this.scale=1,this.motionScale=1,this.slowFrames=0,this.fastFrames=0,this.dpr=Math.min(Math.max(devicePixelRatio||1,c>=4?1.5:1),s?1.2:c<4?1.35:2),this.resize();let u=this.image=h=>bc(h,async f=>{let d=await new sr().loadAsync(f);return d.image?.decode&&await d.image.decode(),d.minFilter=La,d},()=>!this.dead);this.worldSky=this.atlas("day","-mobile").then(h=>{if(this.dead){h.dispose();return}h.wrapS=Bn;let f=new Ye(new nr(1,44,22),new at({uniforms:{sky:{value:h},studio:this.studio},vertexShader:Xu,fragmentShader:ju,side:It,depthWrite:!1,toneMapped:!1}));return f.frustumCulled=!1,f.renderOrder=10,this.scene.add(f),this.sky=h,h}),this.worldSky.catch(()=>{}),this.exteriorMap=this.atlas("reflection").then(h=>{if(this.dead){h.dispose();return}return h.wrapS=Bn,this.reflection=h}).catch(()=>this.worldSky),this.detailReady=this.atlas("detail","-mobile").then(h=>{if(this.dead){h.dispose();return}return h.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy()),this.detail=h}),this.detailReady.catch(()=>{}),this.finishReady=u(ln("finish.webp")).then(h=>{if(this.dead){h.dispose();return}return h.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy()),this.finish=h}).catch(()=>null),this.daylight={streetMap:{value:null},sunMap:{value:null},rootMap:{value:null},bounceMap:{value:null},hasRoots:{value:0},hasStreet:{value:0},hasSun:{value:0},hasBounce:{value:0}},this.groundReady=this.atlas("ground","-mobile").then(h=>{if(this.dead){h.dispose();return}return this.ground=h}).catch(()=>null),a.addEventListener("webglcontextlost",h=>{h.preventDefault(),this.dead||n()},{signal:this.control.signal}),e.appendChild(a)}resize(){let e=this.width=Math.max(1,this.host.clientWidth),t=this.height=Math.max(1,this.host.clientHeight),n=this.scale*Math.min(this.dpr,Math.sqrt((this.compact?172e4:295e4)/(e*t))),s=Math.max(1,Math.round(e*n)),r=Math.max(1,Math.round(t*n)),a=this.renderer.domElement;(a.width!==s||a.height!==r)&&this.renderer.setSize(s,r,!1),this.camera.aspect=e/t,this.camera.updateProjectionMatrix()}adapt(e,t){t&&e>0?(e>41?(this.slowFrames+=e>98?2:1,this.fastFrames=0):e<24&&(this.fastFrames++,this.slowFrames=Math.max(0,this.slowFrames-1)),this.slowFrames>=5&&(this.motionScale=Math.max(.56,this.motionScale-.15),this.slowFrames=0),this.fastFrames>=85&&(this.motionScale=Math.min(1,this.motionScale+.15),this.fastFrames=0)):t||(this.fastFrames=this.slowFrames=0);let n=t?this.motionScale:1;n!==this.scale&&(this.scale=n,this.resize())}tally(){let e=this.renderer.info;return{draws:e.render.calls,triangles:e.render.triangles,textures:e.memory.textures,meshes:e.memory.geometries,programs:e.programs.length}}async load(e){if(this.parts.has(e))return;if(this.pending.has(e))return this.pending.get(e);let t=this.import(e).finally(()=>this.pending.delete(e));return this.pending.set(e,t),t}async atlas(e,t="-2k"){let n=this.image;if(this.compact)try{return await n(ln(e+t+".webp"))}catch(s){if(this.dead)throw s}return n(ln(e+".webp"))}async outdoorMaps(){let e=async(a,o,l,c)=>{let u=await this.atlas(a,"-mobile").catch(()=>null);if(u){if(this.dead){u.dispose();return}u.anisotropy=Math.min(c,this.renderer.capabilities.getMaxAnisotropy()),o.value=u,l.value=1}},{streetMap:t,sunMap:n,hasStreet:s,hasSun:r}=this.daylight;await Promise.all([e("street",t,s,this.compact?3:6),e("sunlight",n,r,2),e("bounce",this.daylight.bounceMap,this.daylight.hasBounce,1),this.atlas("roots","-mobile").then(a=>{this.dead?a.dispose():(this.daylight.rootMap.value=a,this.daylight.hasRoots.value=1)}).catch(()=>null),this.atlas("fronts","-mobile").then(a=>{this.dead?a.dispose():this.shopMap=a}).catch(()=>null)])}async import(e){let t=this.image,n=e==="bds"||e==="interior",s=new Pt,r=tv(e,this.control.signal),a=e==="site"?nf(r.then(N=>N.header.garden),s,{url:ln,image:t,signal:this.control.signal,compact:this.compact}):null,[o,l,c,u,h,f,d,g,b,m,p,_,x,v,S,A,R,P]=await Promise.all([r,this.atlas(e),this.worldSky,this.detailReady,this.exteriorMap,this.groundReady,n?t(ln("rooms-"+e+".webp")).catch(()=>null):null,e==="site"?Zn(ln("horizon.bin"),this.control.signal).catch(()=>null):null,this.finishReady,e==="interior"?t(ln("prints.webp")).catch(()=>null):null,e==="interior"?r.then(N=>N.header.textiles?t(ln("textiles.webp")).catch(()=>null):null):null,e==="interior"?Zn(ln("footprints.bin"),this.control.signal,nv).catch(()=>null):null,e==="site"?gr("parking",this.control.signal):null,e==="site"?gr("fronts",this.control.signal):null,e==="site"?gr("verges",this.control.signal):null,e==="interior"?gr("geranium",this.control.signal):null,e==="interior"?t(ln("geranium.webp")).catch(()=>null):null,e==="interior"?t(ln("petals.webp")).catch(()=>null):null,e==="site"?this.sunReady??(this.sunReady=this.outdoorMaps()):null,Kn.ready]);if(this.dead){P?.dispose(),R?.dispose(),l.dispose(),d?.dispose(),m?.dispose(),p?.dispose(),_?.dispose();return}if(R&&(this.blossomShade=R),P&&(this.petals=P),o.header.stems?.length&&(this.blossoms=rf(o.header.stems),s.add(this.blossoms)),g)try{s.add(sf(g))}catch(N){console.warn("Релеф",N.message)}let w=[];for(let N of n?[1,2,3]:[0]){let W=new Pt;W.position.y=n?Ot.levels[N]-Ot.levels[2]:0,s.add(W),w.push({level:N,group:W})}let M=new Map,C=[];l.anisotropy=Math.min(6,this.renderer.capabilities.getMaxAnisotropy());let U=performance.now();for(let N of o.header.groups){let W=iv(N,o);e==="interior"&&this.mirrors.add(W,N);let D=N.glass||N.layer==="garden"||/LIVING|BED|LIGHT|KITCHEN|BATH/.test(N.layer)?Ze:pn,Y=N.layer==="vehicle"?"vehicle":N.glass?"glazing":D,V=!N.node&&M.get(Y)||new xn({glslVersion:_n,defines:N.glass?{GLAZING:1}:{},uniforms:{...this.doorLight.uniforms,...this.daylight,planterMap:{value:R||u},hasPlanters:{value:A?.length&&R&&P?1:0},roomMaps:this.roomMaps,localMaps:this.localMaps,cabinHeight:this.cabinHeight,printMap:{value:m||u},hasPrints:{value:m?1:0},textileMap:{value:p||u},hasTextiles:{value:p?1:0},finishMap:{value:b||u},hasFinish:{value:b?1:0},groundLight:{value:_||f||c},hasGround:{value:_?2:e==="site"&&f?1:0},environment:{value:h},studio:this.studio,core:{value:e==="core"?1:0},clipHeight:this.clipHeight,lightmap:{value:l},sky:{value:c},detail:{value:u},isPressed:{value:0},leverAngle:{value:0},exterior:{value:e==="site"?1:e==="shell"?.7:0},toneMappingExposure:{value:e==="core"?1.28:e==="site"||e==="shell"?1.3:1.4}},toneMapped:!1,vertexShader:Yu,fragmentShader:Y==="vehicle"?Fu:Ku,side:D,transparent:N.glass,depthWrite:!N.glass});N.node||M.set(Y,V),N.glass&&(V.forceSinglePass=!0),e!=="site"&&(this.materials.add(V),this.cutaway&&(V.defines.CUTAWAY=1));for(let{level:Z,group:ie}of w){let re=new Ye(W,V);if(re.userData={...N,part:e,level:Z},re.userData.bounds=W.boundingBox.clone().translate(ie.position),re.name=N.node||N.layer,N.glass||(re.renderOrder=e==="site"?6:N.node?1:0),ie.add(re),C.push(re),N.node){re.matrixAutoUpdate=!1;let Re=Z+"_"+N.node;this.moving.has(Re)||this.moving.set(Re,[]),this.moving.get(Re).push(re)}}if(performance.now()-U>14){if(await new Promise(Z=>requestAnimationFrame(Z)),this.dead){l.dispose(),d?.dispose(),m?.dispose(),p?.dispose(),_?.dispose();return}U=performance.now()}}S?.length?this.verges=Bu(S,s,this.daylight,f):e==="site"&&(this.daylight.hasRoots.value=0);let k=s.children.length;v?.length&&this.shopMap&&Ou(v,s,h,this.daylight,this.shopMap),x?.length&&M.has("vehicle")&&(zu(x,s,h,this.daylight),M.get("vehicle").visible=!1),e==="site"&&(this.details=s.children.slice(k).map(N=>(N.updateMatrix(),N.geometry.computeBoundingBox(),N.userData.bounds=N.geometry.boundingBox.clone().applyMatrix4(N.matrix),N))),A?.length&&R&&P&&(this.planters=ku(A,s,this.daylight,P)),e==="interior"&&(this.terrace=C.some(N=>N.userData.layer==="terrace")),this.parts.set(e,{root:s,surfaces:C,map:l,probes:d,prints:m,textiles:p,contacts:_}),this.scene.add(s),s.visible=!n||e===this.home,!(a&&(this.vegetation=await a,this.dead))&&(this.sync(!0),this.redraw())}async prepare(e,t){if(this.dead)return;this.pose(e);let n=this.renderer.compile(this.scene,this.camera),s=new Set;for(let o of n)for(let l of Object.values(o.uniforms||{})){let c=l.value;c?.isTexture&&!c.isRenderTargetTexture&&(c.image?.complete||c.isDataTexture)&&s.add(c)}let r=performance.now(),a=0;for(let o of s){if(this.dead)return;this.renderer.initTexture(o),t(++a/Math.max(1,s.size)),performance.now()-r>10&&(await new Promise(l=>requestAnimationFrame(l)),r=performance.now())}}setMode(e){this.home=e?"interior":"bds";let t=this.parts.get(this.home)?.probes;this.roomMaps.value=t||this.sky,this.localMaps.value=+!!t;for(let n of["interior","bds"]){let s=this.parts.get(n);s&&(s.root.visible=this.home===n)}}transform(e,t,n,s){for(let r of this.moving.get(e+"_"+t)||[])r.matrix.copy(n),s!==void 0&&e===0&&(r.material.uniforms.leverAngle.value=s),r.userData.bounds.copy(r.geometry.boundingBox).applyMatrix4(n).translate(r.parent.position),r.matrixWorldNeedsUpdate=!0}show(e,t,n){for(let s of this.moving.get("0_"+e)||[])s.visible=t,n!=null&&(s.material.uniforms.isPressed.value=Number(n))}sync(e=!1){let t=this.state;this.doorLight.begin();let n=(d,g,b=0)=>{let m=t?.doors?.[d]||0;m&&(!b||this.home==="interior")&&this.doorLight.add(t,d,g,m,b),(e||this.doors[d]!==m)&&(sv(this,b,g,m),this.doors[d]=m)};n("entry",Ot.entry);for(let[d,g]of Object.entries(Ot.units))n("u"+d,g);for(let[d,g]of Object.entries(Ot.balconies))n(d,g);for(let d=1;d<=3;d++)for(let[g,b]of Object.entries(Ot.interior))n("f"+d+"_"+g,b,d);this.doorLight.update(t||{});let s=t?.lift?.height??Ot.levels[0],r=s-Ot.levels[0],a=t?.lift?.level??0,o=Uo(t?.lift?.gap||0),l=t?.lift?.target,c=t?.lift?.display??a,u=[r,o,a,l,c].join("_");if(!e&&this.lastLift===u)return;this.lastLift=u;let h=Io(0,0,r);this.cabinHeight.value=s,this.transform(0,Ui.node,h);for(let d of Ui.cabin)this.transform(0,d.node,Io(d.distance*o,0,r));Ui.landings.forEach((d,g)=>d.forEach(b=>this.transform(0,b.node,Io(g===a?b.distance*o:0,0,0))));let f=(Ot.levels[l]||0)>s;for(let[d,g]of[[Ui.displays,!1],[Ui.arrows,!0]])d.forEach((b,m)=>b.forEach((p,_)=>{m===4&&this.transform(0,p,h);let x=g?l!=null&&_===(f?0:1):_===c;this.show(p,x)}));Ui.buttons.forEach((d,g)=>{let b=l===g;this.transform(0,d,Io(b?.003:0,0,r)),this.show(d,!0,b)}),Ui.calls.forEach((d,g)=>this.show(d,!0,l===g||a===g&&o>.5))}pose(e){this.state=e,this.sync();let{x:t,y:n,z:s,yaw:r,pitch:a,zoom:o}=e,l=this.camera,c=2*Math.atan(e.model?e.lens:Fo(.955/Math.sqrt(l.aspect),.55,1.19)/(o||1))/Xt;this.studio.value=+!!e.model,this.clipHeight.value=e.model?e.cut:300,this.section.set(e);let u=!!e.model&&e.cut<30;if(this.cutaway!==u){if(this.cutaway!==void 0||u)for(let g of this.materials)u?g.defines.CUTAWAY=1:delete g.defines.CUTAWAY,g.needsUpdate=!0;this.cutaway=u}let h=Math.tan(c*Xt*.5),f=Math.sqrt(1+(1+l.aspect*l.aspect)*h*h),d=e.model?.21:Math.min(.059,(s>3.45&&t>0&&t<14.2?.094:.112)/f);(l.fov!==c||l.near!==d)&&(l.fov=c,l.near=d,l.updateProjectionMatrix()),l.position.set(t+(e.offsetX||0),s,-n-(e.offsetY||0)),l.rotation.set(a*Xt,-r*Xt,0,"YXZ"),l.updateMatrixWorld(),this.mirrors.select(l,e,this.home==="interior"),this.visibility(e),this.scene.updateMatrixWorld()}visibility(e){let{x:t,y:n,z:s,model:r,cut:a,lift:o,doors:l}=e,c=!r&&t>9.44&&t<10.81&&n>8.2&&n<9.82&&o?.gap<.003,u=s>3.5&&(n<(t<4.1?-.46:t<7.75?-1.57:.04)||t>8.23&&t<11.15&&n>10.21),h=!r&&(t<0||t>14.2||n<-1.65||n>11.8||u),f=!r&&t>=9.5&&n>=6.35&&t<13.9&&n<11.64,d=s<3.6?0:s<6.5?1:s<9.4?2:3,g=f&&!l?.["u"+(d*2-1)]&&!l?.["u"+d*2],b=this.parts.get("site"),m=this.parts.get("shell"),_=!r&&!h&&!c&&t>=.02&&t<14.18&&n>=.02&&n<11.76&&!(t>=11.28&&n>7.9),x=_&&this.mirrors.mesh.visible;_&&this.coverage.update(e,d,this.camera,null,this.home==="interior"),x&&this.reflected.update(e,d,this.camera,this.mirrors,this.home==="interior");let v=D=>this.coverage.visible(D)||x&&this.reflected.visible(D),S=this.screen.setFromProjectionMatrix(this.vp.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse)),A=D=>x&&this.mirrors.cone.intersectsBox(D),R=D=>S.intersectsBox(D)||A(D),P=D=>A(D)||S.intersectsBox(D)&&(r||!uf(e,D,Ot.levels)),w=D=>P(D)&&(!_||v(D))&&(!h||!hf(e,D)),M=D=>P(D)&&(!_||v(D)),C=null,U=0,k=D=>P(D)&&this.coverage.visible(D)&&(!C||hc(e,D,U,C));if(b&&(b.root.visible=!r&&!c&&(!_||this.coverage.open||x&&this.reflected.open),b.root.visible)){for(let D of b.surfaces)D.visible=w(D.geometry.boundingBox),D.visible&&dr(D,w);for(let D of this.details||[])D.visible=w(D.userData.bounds);for(let D of this.verges||[])D.visible=w(D.boundingBox);for(let D of this.blossoms?.children||[])D.visible=w(D.boundingBox);for(let D of this.vegetation?.children||[]){let Y=D.userData.bounds;D.visible=!Y||w(Y),D.visible&&D.userData.branchLevel?.(t,n,e.zoom||1)}}if(m){m.root.visible=!c;let D=this.home==="interior"&&this.terrace;for(let Y of m.surfaces){let{bounds:V,layer:Z,node:ie}=Y.userData;Y.visible=(!D||Z!=="bareTiles")&&M(V),Y.visible&&!ie&&dr(Y,r?null:M)}}let N=this.parts.get(this.home);if(N){if(N.root.visible=!c,this.home==="interior")for(let D of this.planters||[])D.visible=!r&&w(D.userData.bounds);h&&this.coverage.update(e,d||1,this.camera);for(let D of N.surfaces){let{level:Y,layer:V,node:Z}=D.userData,ie=!0;if(C=null,r&&Ot.levels[Y]-.018>a&&(ie=!1),V!=="layout"&&V!=="terrace"&&!Z)r?ie=ie&&e.level===Y:h?(ie=this.coverage.visible(D.geometry.boundingBox),ie&&s<3.35&&!/BALCONY|TERRACE|LOGGIA/.test(V)&&(U=Ot.levels[Y],C=df(V,Y,l),ie=hc(e,D.userData.bounds,U,C))):ie=Y===d&&!g&&(!_||v(D.geometry.boundingBox));else if(!Z&&!r&&V==="layout"&&(_||h)&&this.home==="interior"){let re=D.geometry.boundingBox;(re.max.z<-10.3||re.min.z>.46)&&(ie=h?this.coverage.visible(re):v(re))}else Z&&!r&&!h&&(ie=Y===d);D.visible=ie&&(Z?R(D.userData.bounds):P(D.userData.bounds)),D.visible&&!Z&&dr(D,r?null:h&&V!=="layout"&&V!=="terrace"?k:M)}}let W=this.parts.get("core");if(W)for(let D of W.surfaces){let{layer:Y,node:V}=D.userData;if(V){/display|up$|down$/i.test(V)||(D.visible=(!c||V.startsWith("CORE_CABIN"))&&P(D.userData.bounds));continue}D.visible=M(D.userData.bounds)&&(c?Y==="CORE_CABIN":h&&t<0?Y==="structure"||Y==="CORE_G":!0),D.visible&&dr(D,r?null:M)}}project(e,t,n){let s=new L(e,n,-t).project(this.camera);return s.z>1||s.z<-1?null:[(1+s.x)*.5*this.width,(1-s.y)*.5*this.height,s.z]}raycast(e,t,n="solid"){bf.set(2*e/this.width-1,1-2*t/this.height),this.ray.setFromCamera(bf,this.camera),this.ray.far=this.state.model?this.camera.far:58;let s=[];for(let o of this.parts.values())if(o.root.visible)for(let l of o.surfaces)!l.visible||l.userData.glass&&n==="solid"&&!l.userData.node||Su(l,this.ray,s);s.sort((o,l)=>o.distance-l.distance);let r=this.state.model?s.filter(o=>o.point.y<=this.clipHeight.value):s,a=this.ray.ray.direction;return{vector:[a.x,-a.z,a.y],hits:r.slice(0,14).map(({object:o,point:l,distance:c,face:u})=>{let h=u.normal.clone().transformDirection(o.matrixWorld);return{...o.userData,p:[l.x,-l.z,l.y],norm:[h.x,-h.z,h.y],distance:c}})}}draw(e){this.pose(e),this.renderer.render(this.scene,this.camera)}dispose(){if(this.dead)return;this.dead=!0,this.control.abort();let e=new Set;function t(n){n&&!e.has(n)&&(e.add(n),n.dispose())}this.scene.traverse(n=>{for(let s of n.userData?.maps||[])t(s);t(n.geometry),t(n.material?.map),t(n.material),n.isInstancedMesh&&n.dispose()});for(let n of this.parts.values())n.map.dispose(),n.probes?.dispose(),n.prints?.dispose(),n.textiles?.dispose(),n.contacts?.dispose();this.detail?.dispose(),this.finish?.dispose(),this.mirrors.dispose(),this.reflection?.dispose(),this.ground?.dispose(),this.daylight.streetMap.value?.dispose(),this.daylight.sunMap.value?.dispose(),this.daylight.rootMap.value?.dispose(),this.daylight.bounceMap.value?.dispose(),this.shopMap?.dispose(),this.blossomShade?.dispose(),this.petals?.dispose(),this.sky?.dispose(),this.renderer.dispose(),this.renderer.getContext().isContextLost()||this.renderer.forceContextLoss(),this.canvas.remove()}};export{vf as World};
