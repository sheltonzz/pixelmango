// Put the lightbox in the workspace so the embedded gallery cannot clip it.
(() => {
 let host = document;
 try { host = window.parent.document; } catch {}
 let dialog, image, zoom;
 window.openCreationImage = (src, title) => {
  if (!dialog) {
   const style = host.createElement('style');
   style.textContent = '.creation-lightbox{padding:0;border:1px solid #596159;border-radius:12px;background:#141714;color:#eef0e9;width:94vw;max-width:1600px;max-height:94dvh;overflow:hidden}.creation-lightbox::backdrop{background:#000c}.creation-lightbox header{display:flex;gap:12px;align-items:center;padding:10px 16px;height:auto;border-bottom:1px solid #394239}.creation-lightbox strong{flex:1;font:500 14px "Segoe UI","Microsoft YaHei UI",sans-serif}.creation-lightbox button{min-width:44px;min-height:44px;padding:8px 12px;border:1px solid #596159;border-radius:6px;background:#252b25;color:#eef0e9;cursor:pointer;font:14px "Segoe UI","Microsoft YaHei UI",sans-serif}.creation-lightbox button:focus-visible{outline:2px solid #fac438;outline-offset:2px}.creation-lightbox-stage{height:calc(90dvh - 70px);overflow:auto;display:grid;place-items:center}.creation-lightbox-stage img{display:block;max-width:100%;max-height:100%;object-fit:contain;cursor:zoom-in}.creation-lightbox[data-zoom="true"] .creation-lightbox-stage{display:block}.creation-lightbox[data-zoom="true"] img{max-width:none;max-height:none;margin:auto;cursor:zoom-out}';
   host.head.append(style);
   dialog = host.createElement('dialog');
   dialog.className = 'creation-lightbox';
   dialog.setAttribute('aria-label','作品大图预览');
   dialog.innerHTML = '<header><strong></strong><button type="button" data-zoom>原图大小</button><button type="button" data-close aria-label="关闭大图">×</button></header><div class="creation-lightbox-stage"><img alt=""></div>';
   host.body.append(dialog);
   image = dialog.querySelector('img');
   zoom = dialog.querySelector('[data-zoom]');
   const toggle = () => {
    const expanded = dialog.dataset.zoom !== 'true';
    dialog.dataset.zoom = String(expanded);
    zoom.textContent = expanded ? '适应窗口' : '原图大小';
    zoom.setAttribute('aria-pressed', String(expanded));
   };
   zoom.onclick = toggle;
   image.onclick = toggle;
   dialog.querySelector('[data-close]').onclick = () => dialog.close();
   dialog.onclick = event => {
    if (event.target === dialog || event.target.classList.contains('creation-lightbox-stage')) dialog.close();
   };
  }
  dialog.querySelector('strong').textContent = title;
  image.src = src;
  image.alt = title;
  dialog.dataset.zoom = 'false';
  zoom.textContent = '原图大小';
  zoom.setAttribute('aria-pressed','false');
  dialog.showModal();
 };
})();
