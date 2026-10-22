(() => {
  const original=Element.prototype.attachShadow;
  Element.prototype.attachShadow=function(options){return original.call(this,{...options,mode:'open'});};
})();
