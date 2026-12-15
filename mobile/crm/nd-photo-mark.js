/* Еднакво разположение за снимките от CRM и сървърната обработка. */
(function () {
  'use strict';
  function place(width,height,logoWidth,logoHeight,pixels) {
    const aspect=logoWidth / logoHeight;
    const w=Math.min(width,Math.max(1,Math.round(.42 * Math.min(width,height*aspect))));
    const h=Math.min(height,Math.max(1,Math.round(w/aspect)));
    const pad=Math.min(Math.round(Math.min(Math.max(width,height)*.022,Math.min(width,height)*.035)),Math.floor((width-w)/2),Math.floor((height-h)/2));
    const dx=Math.max(1,Math.round(w/72)), dy=Math.max(1,Math.round(h/40));
    // Мярка за детайлност в реалната площ на знака. Не разпознава обекти.
    function score(x,y) {
      const data=pixels(x,y,w,h), stride=4*data.width;
      const light=i=>.299*data.data[i]+.587*data.data[i+1]+.114*data.data[i+2];
      let total=0;
      for(let j=0;j<h-dy;j+=dy) for(let i=0;i<w-dx;i+=dx) {
        const offset=data.start+j*stride+4*i, l=light(offset);
        total+=Math.abs(l-light(offset+dx*4))+Math.abs(l-light(offset+dy*stride));
      }
      return total;
    }
    const right=width-w-pad, bottom=height-h-pad;
    const candidates=[[right,bottom,'right'],[pad,bottom,'left'],[pad,pad,'top-left'],[right,pad,'top-right']];
    let best;
    for(const [x,y,corner] of candidates) {
      const value=score(x,y);
      // Предпочитаме долните ъгли. Горе само при значително по-малко детайли.
      if(!best || value < best.value * (y===pad && best.y===bottom ? .55 : 1)) best={x,y,corner,value};
      if(!value) break;
    }
    return {x:best.x,y:best.y,corner:best.corner,w,h,opacity:.45};
  }
  if(typeof module==='object' && module.exports) module.exports=place;
  else window.NDPhotoMark=place;
})();
