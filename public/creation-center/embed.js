// Let the workspace own scrolling; keep modal dialogs in its visible viewport.
(() => {
 const frame = window.frameElement;
 if (!frame) return;
 const host = window.parent;
 const main = document.querySelector('main');
 document.documentElement.classList.add('workspace-embedded');
 function positionDialogs() {
  const rect = frame.getBoundingClientRect();
  const height = Math.max(240, host.innerHeight - 40);
  document.documentElement.style.setProperty('--host-viewport-height', host.innerHeight + 'px');
  document.querySelectorAll('dialog[open]').forEach(dialog => {
   dialog.style.maxHeight = height + 'px';
   dialog.style.top = Math.max(0, -rect.top) + 20 + 'px';
   dialog.style.bottom = 'auto';
   dialog.style.marginTop = '0';
  });
 }
 function resize() {
  if (!main.getBoundingClientRect().width) return;
  const height = Math.ceil(main.getBoundingClientRect().height);
  if (height > 0 && frame.style.height !== height + 'px') frame.style.height = height + 'px';
  positionDialogs();
 }
 new ResizeObserver(resize).observe(main);
 document.querySelectorAll('dialog').forEach(dialog => new MutationObserver(positionDialogs).observe(dialog, {attributes:true,attributeFilter:['open']}));
 host.addEventListener('scroll', positionDialogs, {passive:true,capture:true});
 host.addEventListener('resize', resize);
 resize();
})();
