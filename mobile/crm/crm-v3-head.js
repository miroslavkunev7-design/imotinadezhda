/* Вариант 3 – хедът и стъклото се преливат заедно (всички страници).
   1) зад долната част на хеда се връща предишното топло преливане (праскова), както беше преди;
   2) големият стъклен прозорец се застъпва леко нагоре върху хеда (до 70px), без да мести съдържанието
      и без да закрива заглавието и подзаглавието на страницата. */
(function () {
  if (window.__ndV3Head) return; window.__ndV3Head = 1;
  var MAXLIFT = 70, GAP = 14, SEL = '#canvas > .oflow, #canvas > .bflow, #canvas > .iflow, #canvas > .kflow, #canvas > .flow, #canvas > .v3-glass';
  function offTop(el, cv) { var y = 0; while (el && el !== cv) { y += el.offsetTop; el = el.offsetParent; } return y; }
  /* Use the same design coordinates as crm-nachalo. The host still owns zoom,
     safe area, scroll and available width. */
  // Take the home ribbon's width from the whole viewport, including the navigation rail.
  var $root=document.documentElement;
  var phone=/(iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile|mobile safari)/i.test(navigator.userAgent);
  function put(el,k,v){
    if(el.style.getPropertyValue(k)!==v) el.style.setProperty(k,v);
  }
  // The home document always scrolls vertically. Nested CRM panels and city
  // overlays scroll internally. Account for the native gutter on non-overlay OSes.
  var measuredGutter, gutterDpr;
  function homeWidth(width) {
    if (!document.body) return width;
    if (measuredGutter == null || gutterDpr !== window.devicePixelRatio) {
      var host = document.createElement('div');
      host.style.cssText='position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;contain:strict;width:80px;height:80px';
      var ruler = document.createElement('div');
      ruler.style.cssText='width:80px;height:80px;overflow:scroll;scrollbar-width:auto';
      (host.attachShadow ? host.attachShadow({mode:'closed'}) : host).appendChild(ruler);
      document.body.appendChild(host);
      measuredGutter = ruler.offsetWidth - ruler.clientWidth;
      gutterDpr = window.devicePixelRatio;
      host.remove();
    }
    return Math.min(width, innerWidth - measuredGutter);
  }
  function homeBand(top,zoom){
    var w=$root.clientWidth || innerWidth, r=top.getBoundingClientRect();
    var scale=phone||matchMedia('(max-width:640px)').matches ? 1 :
      matchMedia('(max-width:1000px)').matches ? .80 : matchMedia('(min-aspect-ratio:19/10)').matches ? .34 : .43;
    var h=phone ? w*219/865 : .252315*homeWidth(w)*scale;
    var bw=w/zoom,bh=h/zoom;
    put(top,'--nh-w',bw+'px');put(top,'--nh-h',bh+'px');
    put(top,'--nh-x',-Math.max(0,r.left)/zoom+'px');
    put(top,'--nh-ratio',String(h/(w*218/864)));
    put(top,'--nh-unit',(1/zoom)+'px');
    put(top,'--nh-type',((w<=640||phone? .028*w : w<=1000?.026*w : Math.max(17,Math.min(.0162*w,.034*innerHeight)))/zoom)+'px');
    put($root,'--nh-edge',h+'px');
    return bh;
  }
  // Existing CRM pages use zoomed design canvases, some with a second scaled grid.
  var groups='.cgrid,.fcards,.plist,.irw,#bgrid,#olist,#nc-main,#g-deals .ndsec,.ndq-l,#k-up,.nc-pgrid,.nc-cards,.nc-plist,#nd-f-body .ct-related,#g-contracts';
  var queued=0;
  function sizeCards(){
    queued=0;
    var all=document.querySelectorAll('#canvas,'+groups), read=[];
    for(var i=0;i<all.length;i++){
      var el=all[i],w=el.offsetWidth;
      if(!w)continue;
      var rendered=el.getBoundingClientRect().width;
      if(rendered>1) read.push([el,(w/rendered).toFixed(5)+'px']);
    }
    read.forEach(function(a){put(a[0],'--cq',a[1])});
  }
  function measure(){if(!queued)queued=requestAnimationFrame(sizeCards)}
  function watchCards(cv){
    if(!cv)return;
    measure();
    new MutationObserver(function(entries){
      if(entries.some(function(e){return e.type==='childList'&&e.addedNodes.length||e.type==='attributes'&&e.target.matches(groups)}))measure();
    }).observe(cv,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
    if(window.ResizeObserver)new ResizeObserver(measure).observe(cv);
  }
  function alignHeader(cv, top) {
    var desk = document.documentElement.classList.contains('desk');
    var width = cv.clientWidth || 1024;
    var zoom = cv.getBoundingClientRect().width / width || 1;
    var contracts = document.body.classList.contains('nd-agreements');
    if (contracts) {
      zoom=desk ? Math.min(width/2072,innerHeight/1173) : width/1024;
      top.style.setProperty('zoom',zoom,'important');
      width/=zoom;
    }
    var band=homeBand(top,zoom);
    var room = innerHeight / zoom;
    var extra = Math.max(0,room - 1736);
    var bump = Math.min(extra*.45,140) + Math.min(120,Math.max(0,extra-140-7*82));
    var h = desk ? 400+Math.min(Math.max(0,room-1173)*.5,160) : 380+bump;
    var titleY=band+Math.max(10,6/zoom);
    var ph = desk ? h*1.55 : 490;
    var title = top.querySelector('.hero-title'), sub=top.querySelector('.hero-sub');
    if (!title || !sub) return;
    if (!top.querySelector('.hero-line')) {
      var line = document.createElement('span');
      line.className='abs hero-line'; line.setAttribute('aria-hidden','true'); top.appendChild(line);
    }
    function px(name,value){cv.style.setProperty('--crm-'+name,value+'px')}
    px('image-w',desk?ph*1.777:790);px('image-h',desk?ph*1.777*(490/790):490);px('image-y',desk?30-.16*ph:76);
    px('title-y',titleY);
    var sy=titleY+Math.max(64,title.offsetHeight+4);
    px('sub-y',sy);
    var lineY=sy+Math.max(desk?81:65,sub.offsetHeight+4);
    px('line-y',lineY);
    var height=lineY+(desk?42:25);
    px('height',height);px('start',contracts ? height*zoom : height-(desk?26:0));
    cv.style.setProperty('--hh',height+'px');
    if (contracts) cv.style.setProperty('--ag-h',(height*zoom)+'px');
  }
  function run() {
    var cv = document.getElementById('canvas'), top = document.querySelector('#canvas > .top, #top');
    if (!cv || !top) return;
    if(document.body.classList.contains('crm-collection')){alignHeader(cv,top);return}
    if(document.body.classList.contains('nd-dashboard')){
      var zoom=top.getBoundingClientRect().width/top.offsetWidth||1;
      var band=homeBand(top,zoom);
      var ty=band+Math.max(10,6/zoom);
      put(top,'--nh-title',ty+'px');put(top,'--nh-sub',(ty+63)+'px');
      put(top,'--nh-line',(ty+(document.documentElement.classList.contains('desk')?143:129))+'px');
    }
    var hh = top.offsetTop + top.offsetHeight;
    if (hh < 50) return;
    cv.style.setProperty('--hh', hh + 'px');
    /* най-ниската точка на текста в хеда (заглавие, подзаглавие, линия, иконка) */
    var tb = 0;
    [].forEach.call(top.querySelectorAll('.hero-title,.hero-sub,.hero-line,[data-hero],.o-ic,h1,h2'), function (e) {
      if (!e.offsetHeight) return; var b = offTop(e, cv) + e.offsetHeight; if (b > tb) tb = b;
    });
    var g = cv.querySelector(SEL); if (!g) return;
    if (g.__ndPT == null) {
      var cs = getComputedStyle(g);
      g.__ndPT = parseFloat(cs.paddingTop) || 0; g.__ndMT = parseFloat(cs.marginTop) || 0; if (!g.classList.contains('v3-glass')) g.classList.add('v3-lift');
    }
    var gTop = offTop(g, cv) - (g.__ndLiftNow || 0);   /* горният ръб на стъклото без застъпването */
    var lift = Math.max(0, Math.min(MAXLIFT, gTop - (tb ? tb + GAP : 0)));
    if (!tb) lift = Math.min(MAXLIFT, Math.max(0, gTop - (hh - MAXLIFT)));
    if (g.__ndLiftNow === lift) return;
    g.__ndLiftNow = lift;
    if (g.classList.contains('v3-glass')) { g.style.marginTop = -lift + 'px'; g.style.paddingTop = lift + 'px'; g.style.boxSizing = 'content-box'; }
    else { g.style.marginTop = (g.__ndMT - lift) + 'px'; g.style.paddingTop = (g.__ndPT + lift) + 'px'; }
  }
  function boot() {
    run();
    watchCards(document.getElementById('canvas'));
    if (document.fonts) document.fonts.ready.then(run);
    setTimeout(run, 300); setTimeout(run, 1200); setTimeout(run, 2500);
    var top = document.querySelector('#canvas > .top, #top');
    if (top && window.ResizeObserver) new ResizeObserver(function () { run(); }).observe(top);
    addEventListener('resize', function () {requestAnimationFrame(run); setTimeout(function(){run();measure()},80); });
    addEventListener('pageshow',function(){run();measure()});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
