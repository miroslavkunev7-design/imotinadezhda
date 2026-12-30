// Some CRM panels are inserted on demand with their own, sometimes nested,
// CSS zoom. Check just the tapped field, without scanning or watching the DOM.
(() => {
  const touch = matchMedia('(any-pointer: coarse)');
  const editor = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  const skip = /^(hidden|checkbox|radio|button|submit|reset|file|image|range|color)$/;

  function zoomOf(field) {
    if (field.currentCSSZoom > 0) return field.currentCSSZoom;
    let zoom = 1;
    for (let node = field; node; node = node.parentElement) {
      zoom *= parseFloat(getComputedStyle(node).zoom) || 1;
    }
    return zoom;
  }

  function prepare(target) {
    if (!touch.matches || !(target instanceof Element)) return;
    const field = target.closest(editor) || target.closest('label')?.control;
    if (!field?.matches(editor) || field.disabled || field.readOnly || skip.test(field.type)) return;
    const size = parseFloat(getComputedStyle(field).fontSize);
    const zoom = Math.min(1, zoomOf(field));
    if (size * zoom < 16) {
      const px = Math.ceil(161 / zoom) / 10;
      field.style.setProperty('font-size', px + 'px', 'important');
      // Even a short transition: all can leave the old size in effect at focus.
      for (const animation of field.getAnimations()) {
        if (animation.transitionProperty === 'font-size') animation.finish();
      }
    }
  }

  // Pointer events precede Safari's focus handling. Also cover keyboard
  // navigation and editors opened and focused programmatically.
  document.addEventListener('pointerdown', e => prepare(e.target), { capture: true, passive: true });
  document.addEventListener('focus', e => prepare(e.target), true);
})();
