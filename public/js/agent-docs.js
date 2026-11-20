(() => {
  'use strict';
  const root=document.getElementById('about-view');
  const pages=[...root.querySelectorAll('.docs-page')];
  const links=[...root.querySelectorAll('[data-doc-link]')];
  const content=document.getElementById('docs-content');
  let active;
  function open(){
    const id=location.hash.slice(1).split('~')[0];
    const page=pages.find(p=>p.id===id)||pages[0];
    pages.forEach(p=>p.hidden=p!==page);
    links.forEach(a=>{if(a.dataset.docLink===page.id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    const toc=document.getElementById('docs-toc-links');toc.replaceChildren();
    page.querySelectorAll('h2').forEach((h,i)=>{
      h.id ||= `${page.id}-heading-${i}`;
      const a=document.createElement('a');a.href=`#${page.id}~${h.id}`;a.textContent=h.textContent;toc.append(a);
    });
    const pager=root.querySelector('.docs-pagination');pager.replaceChildren();
    const index=pages.indexOf(page);
    for(const [offset,label] of [[-1,'上一篇'],[1,'下一篇']]){
      const target=pages[index+offset];const node=document.createElement(target?'a':'span');
      if(target){node.href=`#${target.id}`;const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=target.dataset.docTitle;node.append(small,strong);}
      pager.append(node);
    }
    const anchor=location.hash.split('~')[1];
    if(anchor){const heading=document.getElementById(anchor);if(heading&&page.contains(heading)){const details=heading.closest('details');if(details)details.open=true;heading.scrollIntoView({block:'start'});}}
    else if(active&&active!==page){content.scrollIntoView({block:'start'});page.querySelector('h1').focus({preventScroll:true});}
    active=page;
  }
  const search=document.getElementById('docs-search');
  search.addEventListener('input',()=>{
    const query=search.value.trim().toLocaleLowerCase();let count=0;
    links.forEach(a=>{const page=pages.find(p=>p.id===a.dataset.docLink);const match=!query||page.textContent.toLocaleLowerCase().includes(query);a.hidden=!match;if(match)count++;});
    root.querySelectorAll('.docs-nav-group').forEach(group=>group.hidden=![...group.querySelectorAll('a')].some(a=>!a.hidden));
    document.getElementById('docs-search-status').textContent=query?(count?`找到 ${count} 篇文档，请从目录选择。`:'没有匹配内容，试试其他关键词。'):'';
  });
  window.agentDocs={open};
})();
