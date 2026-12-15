/* The project loads no WebGL bundles or panorama tiles until a visitor enters. */
(function(){
  'use strict';
  var host, frame, last, pendingPlan=false;
  var keys=['scene','mode','tour','yaw','pitch','zoom','lite','orbit','cut','x','y','zone','step','offset','lift','open'];
  function requested(){
    return new URLSearchParams(location.search).get('tour')==='360';
  }
  function cleanUrl(){
    var url=new URL(location.href);
    keys.forEach(function(k){url.searchParams.delete(k);});
    return url;
  }
  function target(opts,fromUrl){
    var url=cleanUrl();
    url.searchParams.set('tour','360');
    url.searchParams.set('u',opts.unit);
    if(opts.furnished)url.searchParams.set('mode','furnished');
    if(opts.orbit)url.searchParams.set('orbit','1');
    if(opts.orbit&&Number.isInteger(opts.cut)){
      url.searchParams.set('cut',opts.cut);
      if(opts.cut===0&&opts.zone)url.searchParams.set('zone',opts.zone);
      url.searchParams.set('pitch','-73');
      url.searchParams.set('yaw','-20');
    }
    if(opts.scene)url.searchParams.set('scene',opts.scene);
    if(fromUrl){
      var src=new URLSearchParams(location.search);
      keys.forEach(function(k){if(src.has(k))url.searchParams.set(k,src.get(k));});
    }
    return url;
  }
  function dispose(){
    if(!host)return;
    var old=host, config=last, plan=pendingPlan;
    host=null;pendingPlan=false;
    if(frame&&frame.contentWindow)frame.contentWindow.postMessage({type:'nd-tour-dispose'},location.origin);
    if(old.open&&old.close)old.close();
    old.remove();frame=null;
    document.documentElement.classList.remove('nd-in-walk');
    config.onClose(plan);
    if(!plan){
      var btn=document.querySelector('[data-act="'+(config.orbit?'orbit':'walk')+'"]');
      if(btn)btn.focus({preventScroll:true});
    }
  }
  function leave(plan){
    if(!host)return;
    pendingPlan=plan===true;
    if(history.state&&history.state.ndWalk){
      history.back();
    }else{
      history.replaceState(null,'',cleanUrl());
      dispose();
    }
  }
  function open(config,fromUrl){
    if(host)return;
    last=config;
    var url=target(config,fromUrl);
    if(!fromUrl)history.pushState({ndWalk:true},'',url);
    var framed=new URL('/mobile/tour/shumen/index.html?v=c936c4f5dda1',location.origin);
    ['u'].concat(keys).forEach(function(k){
      if(url.searchParams.has(k))framed.searchParams.set(k,url.searchParams.get(k));
    });
    framed.searchParams.set('embedded','1');
    host=document.createElement('dialog');
    host.className='nd-tour-shell';
    host.setAttribute('aria-label','Виртуална разходка в жилищната сграда');
    host.innerHTML='<button type="button" class="nd-walk-stop">Назад към сградата</button>';
    host.querySelector('button').onclick=function(){leave(false);};
    host.addEventListener('cancel',function(e){e.preventDefault();leave(false);});
    frame=document.createElement('iframe');
    frame.title='Шумен · Виртуална разходка 360°';
    var grants=['fullscreen','clipboard-write','web-share'];
    var supported=document.featurePolicy&&document.featurePolicy.features&&document.featurePolicy.features();
    frame.setAttribute('allow',grants.filter(function(name){return !supported||supported.includes(name);}).join('; '));
    if(!supported)frame.allowFullscreen=true;
    frame.src=framed.href;
    host.appendChild(frame);
    document.body.appendChild(host);
    document.documentElement.classList.add('nd-in-walk');
    if(typeof host.showModal==='function')host.showModal();
    else host.setAttribute('open','');
    frame.focus();
  }
  addEventListener('message',function(e){
    if(!host || e.origin!==location.origin || e.source!==frame.contentWindow || !e.data)return;
    var d=e.data;
    if(d.type==='nd-tour-ready'){
      if(last.onReady)last.onReady();
      host.querySelector('button').hidden=true;
      frame.focus();
    }
    if(d.type!=='nd-tour-state'&&d.type!=='nd-tour-close')return;
    if(Number.isInteger(d.unit)&&d.unit>=1&&d.unit<=6)last.onChange(d.unit,d.furnished===true,d.scene,d.cut,d.zone);
    if(d.type==='nd-tour-close')leave(d.plan===true);
  });
  addEventListener('popstate',function(){
    if(!requested())dispose();
    else if(last&&!host)open(last,true);
  });
  window.NDWalk={open:open,requested:requested};
  window.NDTourEnabled=true;
})();
