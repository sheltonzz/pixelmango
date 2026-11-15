(() => {
 const root = document.documentElement;
 const system = matchMedia('(prefers-color-scheme: dark)');
 function sync() {
  let theme;
  try {
   if (window.parent !== window) theme = window.parent.document.documentElement.dataset.theme;
   if (!theme) {
    const preference = localStorage.getItem('pixel-mango-theme');
    theme = ['light','dark'].includes(preference) ? preference : system.matches ? 'dark' : 'light';
   }
  } catch { theme = system.matches ? 'dark' : 'light'; }
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
 }
 sync();
 try {
  if (window.parent !== window) new MutationObserver(sync).observe(window.parent.document.documentElement, {attributes:true,attributeFilter:['data-theme']});
 } catch {}
 system.addEventListener('change', sync);
 window.addEventListener('storage', sync);
})();
