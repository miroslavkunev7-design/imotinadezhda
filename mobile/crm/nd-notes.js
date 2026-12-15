/* Let the sheet scroll, never put a second scrollbar inside a note. */
(function(w){
  'use strict';
  if(w.NDNotes)return;
  const native=w.CSS?.supports('field-sizing','content');
  const current=new WeakMap();
  function note(t) {
    return t.matches('textarea') && !t.closest('#ted-draft') &&
      /notes?|comment|бележ|коментар|забележ|допълнителн[аи] (?:условия|информация)/i.test(
        [t.id,t.name,t.placeholder,t.getAttribute('aria-label'),t.labels?.[0]?.textContent].join(' '));
  }
  function fit(t){
    if(!t?.isConnected||!t.clientWidth)return;
    const owner=t.closest('.mscroll')||t.closest('[role=dialog]');
    if(!native){
      const scroll=owner?.scrollTop;
      t.style.setProperty('height','auto','important');
      const border=t.offsetHeight-t.clientHeight;
      t.style.setProperty('height',Math.ceil(t.scrollHeight+border+1)+'px','important');
      if(owner&&owner.scrollTop!==scroll)owner.scrollTop=scroll;
    }
  }
  const observer=w.ResizeObserver&&new ResizeObserver(entries=>{
    for(const entry of entries){
      const t=entry.target;
      const previous=current.get(t);
      const width=entry.contentRect.width;
      const height=entry.contentRect.height;
      if(!native&&previous?.width!==width)fit(t);
      if(height&&height!==previous?.height)t.dispatchEvent(new CustomEvent('nd-note-resize',{bubbles:true}));
      current.set(t,{width,height});
    }
  });
  function attach(t){
    if(!note(t)||t.hasAttribute('data-nd-grow'))return;
    t.setAttribute('data-nd-grow','');
    t.rows=2;
    observer?.observe(t);
    fit(t);
  }
  function scan(root) {
    if(root.nodeType!==1&&root!==document)return;
    if(root.matches?.('textarea'))attach(root);
    for(const t of root.querySelectorAll('textarea'))attach(t);
  }
  function discard(root){
    if(root.nodeType!==1||root.isConnected)return;
    const forget=t=>{observer?.unobserve(t);t.removeAttribute('data-nd-grow');current.delete(t)};
    if(root.matches('textarea[data-nd-grow]'))forget(root);
    for(const t of root.querySelectorAll('textarea[data-nd-grow]'))forget(t);
  }
  if(!native){
    for(const type of ['input','change','focusin'])document.addEventListener(type,e=>{
      if(e.target.matches('textarea[data-nd-grow]'))fit(e.target);
    });
    if(!observer)w.addEventListener('resize',()=>document.querySelectorAll('textarea[data-nd-grow]').forEach(fit));
    document.fonts?.ready.then(()=>document.querySelectorAll('textarea[data-nd-grow]').forEach(fit));
  }
  const watch=new MutationObserver(changes=>{
    for(const change of changes){
      for(const node of change.removedNodes)discard(node);
      for(const node of change.addedNodes)scan(node);
    }
  });
  watch.observe(document.body,{childList:true,subtree:true});
  scan(document);
  w.NDNotes={scan,fit};
})(window);
