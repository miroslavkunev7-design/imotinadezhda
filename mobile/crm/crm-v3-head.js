/* Една шапка за всички основни страници. Размерите са в координатите
   на всяка страница, за да останат еднакви и при различен zoom на #canvas. */
(function () {
  if (window.__ndV3Head) return; window.__ndV3Head = 1;
  var $root=document.documentElement;
  function put(el,k,v){
    if(el.style.getPropertyValue(k)!==v) el.style.setProperty(k,v);
  }
  function alignHeader(cv, top) {
    var r=cv.getBoundingClientRect();
    if (!r.width) return;
    // clientWidth е закръглено и не включва лентата за превъртане.
    // Използваме действителния мащаб и за дробни ширини на разделен екран.
    var zoom=cv.currentCSSZoom || parseFloat(cv.style.zoom) || r.width/cv.offsetWidth;
    if (!(zoom>0 && isFinite(zoom))) return;
    var w=$root.clientWidth || innerWidth;
    var h=w*(w<600 ? .419 : .145); /* компютър: по-ниска шапка (беше 394/2200) */
    if(matchMedia('(max-height:520px) and (orientation:landscape)').matches)
      h=Math.max(72,Math.min(innerHeight*.23,115));
    var localH=h/zoom;
    put(top,'--nh-w',w/zoom+'px');
    put(top,'--nh-x',-r.left/zoom+'px');
    put(top,'--nh-unit',1/zoom+'px');
    put($root,'--nh-edge',h+'px');
    put(cv,'--crm-height',localH+'px');
    put(cv,'--crm-start',localH+'px');
    put(cv,'--hh',localH+'px');
    // Началото подрежда плочките с абсолютни позиции на телефон и таблет.
    // Местим ги заедно със стъкления панел до долния ръб на новата шапка.
    if(document.body.classList.contains('nd-dashboard') && !$root.classList.contains('desk')){
      var first=cv.querySelector('.tile[data-row="1"]'), rows=cv.querySelectorAll('.panel[data-row]');
      if(first && rows.length) {
        var shift=localH+26-first.offsetTop, last=rows[rows.length-1];
        put(cv,'--nh-shift',shift+'px');
        // Резервираме само действителната височина след преместването.
        put(cv.parentElement,'--nh-end',(last.offsetTop+last.offsetHeight+shift+26)*zoom+'px');
      }
    }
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
  }

  function boot() {
    if ($root.classList.contains('mini')) return;
    var cv=document.getElementById('canvas'), top=document.querySelector('#canvas > .top');
    if(!cv || !top) return;
    var title=top.querySelector('.hero-title'), sub=top.querySelector('.hero-sub');
    if(title && sub){
      var caption=document.createElement('div');
      caption.className='nh-caption';
      caption.append(title,sub);
      top.appendChild(caption);
    }
    var pending=0;
    function run(){alignHeader(cv,top);measure()}
    function settle(){
      if(pending)return;
      pending=requestAnimationFrame(function(){pending=0;run()});
    }
    run();
    watchCards(cv);
    // При завъртане и Split View страницата и страничното меню могат
    // да променят мащаба и отстъпа след resize, без нов размер на платното.
    if (window.ResizeObserver) {
      var sizes=new ResizeObserver(settle);
      sizes.observe(cv);
      sizes.observe(cv.parentElement);
    }
    if (window.MutationObserver) {
      var geometry=new MutationObserver(settle);
      geometry.observe(cv,{attributes:true,attributeFilter:['style','class']});
      geometry.observe($root,{attributes:true,attributeFilter:['class']});
    }
    addEventListener('resize',run);
    addEventListener('orientationchange',settle);
    if(window.visualViewport)window.visualViewport.addEventListener('resize',settle);
    addEventListener('pageshow',run);
    addEventListener('load',run);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
