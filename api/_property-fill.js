"use strict";
// Replace only detected phone bands. Remove the underlying pixels entirely:
// unlike conventional blur this cannot be reversed to reconstruct the text.
// Interpolate neighbouring colour, with progressively softer detail towards
// the centre. Do not copy objects from elsewhere in the room.
// White lettering can cover furniture and leaves. When the complete line
// was read from the isolated white mask, keep the visible gaps between
// strokes. Expand the mask over JPEG fringes, then fill it from its boundary.
function whiteText(data,W,H,{x,y,r,b}){
  const w=r-x,h=b-y;
  if(h<18||w*h>1600000)return false;
  // On smooth walls and fabrics a vertical interpolation retains continuous
  // shadows and folds without the shape of the letters.
  let brightness=0,variance=0;
  for(let i=0;i<w;i++){
    const j=(Math.max(0,y-1)*W+x+i)*3;
    const value=(data[j]+2*data[j+1]+data[j+2])/4;
    brightness+=value;variance+=value*value;
  }
  if(variance/w-(brightness/w)**2<1050)return false;
  const mask=new Uint8Array(w*h),queue=new Int32Array(w*h);
  const pad=Math.min(8,Math.max(3,Math.round(h*.05)));
  let head=0,end=0;
  for(let i=0;i<mask.length;i++){
    const t=((y+Math.floor(i/w))*W+x+i%w)*3;
    if(Math.min(data[t],data[t+1],data[t+2])>218){
      queue[end++]=i;mask[i]=1;
    }
  }
  if(end<w*h*.03||end>w*h*.5)return false;
  const put=i=>{if(!mask[i]){mask[i]=1;queue[end++]=i;}};
  for(let p=0;p<pad;p++){
    const stop=end;
    while(head<stop){
      const i=queue[head++],col=i%w;
      for(let j=i-w;j<=i+w;j+=w){
        if(j<0||j>=mask.length)continue;
        if(col)put(j-1);put(j);if(col+1<w)put(j+1);
      }
    }
  }
  if(end>w*h*.8)return false;
  // Layers are generated before repainting so the shape of the letters
  // cannot be retained in the colour samples used for inpainting.
  head=0;end=0;
  for(let i=0;i<mask.length;i++)if(mask[i]){
    if((i<w?y>0:!mask[i-w])||(i>=mask.length-w?b<H:!mask[i+w])||(i%w===0?x>0:!mask[i-1])||(i%w===w-1?r<W:!mask[i+1])){
      mask[i]=2;queue[end++]=i;
    }
  }
  while(head<end){
    const stop=end;
    for(let n=head;n<stop;n++){
      const i=queue[n],u=x+i%w,v=y+Math.floor(i/w);
      let R=0,G=0,B=0,total=0;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
        const a=u+dx,c=v+dy;
        if(a<0||a>=W||c<0||c>=H||(!dx&&!dy))continue;
        if(a>=x&&a<r&&c>=y&&c<b){
          const k=(c-y)*w+a-x;
          if(mask[k]){
            if(mask[k]===1&&Math.abs(dx)+Math.abs(dy)===1){mask[k]=2;queue[end++]=k;}
            continue;
          }
        }
        const t=(c*W+a)*3,weight=1/(dx*dx+dy*dy);
        R+=data[t]*weight;G+=data[t+1]*weight;B+=data[t+2]*weight;total+=weight;
      }
      if(!total)return false;
      const pos=(v*W+u)*3;
      data[pos]=Math.round(R/total);data[pos+1]=Math.round(G/total);data[pos+2]=Math.round(B/total);
    }
    while(head<stop)mask[queue[head++]]=0;
  }
  return true;
}

function erase(data,width,height,regions){
  const boxes=[];
  for(const area of regions){
    let {left:x,top:y,width:w,height:h}=area;
    let r=x+w,b=y+h,white=area.white;
    for(let i=boxes.length-1;i>=0;i--){
      const other=boxes[i];
      if(r<=other.x||b<=other.y||x>=other.r||y>=other.b)continue;
      x=Math.min(x,other.x);y=Math.min(y,other.y);
      r=Math.max(r,other.r);b=Math.max(b,other.b);
      white=white||other.white;boxes.splice(i,1);
    }
    if(x<0||y<0||r>width||b>height||r<=x||b<=y||y===0&&b===height||
       (r-x)*(b-y)>width*height*.22)throw Error("photo_ocr_uncertain");
    boxes.push({x,y,r,b,white});
  }
  for(const {x,y,r,b,white} of boxes){
    if(white&&whiteText(data,width,height,{x,y,r,b}))continue;
    const w=r-x,h=b-y;
    const top=y?y-1:b,bottom=b<height?b:top;
    const line=src=>{
      const sums=new Int32Array((w+1)*3);
      for(let j=0;j<w*3;j++)sums[j+3]=sums[j]+data[src+j];
      return sums;
    };
    const a=line((width*top+x)*3),z=line((width*bottom+x)*3);
    for(let i=y;i<b;i++){
      const t=(i-y+1)/(h+1),f=t*t*(3-2*t);
      const rad=Math.round(Math.min(w*.05,h*.03)*4*t*(1-t));
      for(let j=x;j<r;j++){
        const start=Math.max(0,j-x-rad),end=Math.min(w,j-x+rad+1);
        for(let c=0;c<3;c++){
          const l=start*3+c,n=end*3+c;
          data[(width*i+j)*3+c]=Math.round(((a[n]-a[l])*(1-f)+(z[n]-z[l])*f)/(end-start));
        }
      }
    }
  }
  return data;
}
module.exports={erase};
