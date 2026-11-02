const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="task-decisions"></div><div id="task-timeline" style="height:200px;overflow:auto"></div><button id="timeline-more" hidden>有新进展</button>');
    await page.addScriptTag({path:path.resolve('public/js/agent-records.js')});
    await page.addScriptTag({path:path.resolve('public/js/agent-timeline.js')});
    const result = await page.evaluate(() => {
      window.agentExpertLabels={badge:()=>''};
      const render = window.createAgentTimeline({experts:[{id:'chief',name:'总编'}],esc:s=>String(s??''),avatar:()=>'<span>O</span>',readable:JSON.stringify});
      const task = {id:'test',status:'running',steps:{write:{expert:'chief',label:'写作',tool:'文本模型',status:'running',cost:1,startedAt:'2026-09-10T01:00:00Z'}},events:[{id:'start',expert:'chief',message:'写作',stepKey:'write',at:'2026-09-10T01:00:00Z'}]};
      render(task);
      const root=document.getElementById('task-timeline'), card=root.querySelector('[data-entry="step-write"]');
      task.steps.write.status='done';task.steps.write.result={summary:'完成'};task.steps.write.durationMs=2400;
      task.events.push({id:'end',expert:'chief',message:'写作 · 已完成',stepKey:'write',at:'2026-09-10T01:00:03Z'});
      render(task);
      const sameCard=card===root.querySelector('[data-entry="step-write"]');
      const dedup=root.querySelectorAll('[data-entry]').length===1;
      card.querySelector('details').open=true;
      for(let i=0;i<25;i++)task.events.push({id:`event${i}`,expert:'chief',message:`交接 ${i}`,at:`2026-09-10T02:00:${String(i).padStart(2,'0')}Z`});
      render(task);
      const followed=root.scrollHeight-root.clientHeight-root.scrollTop<5;
      root.scrollTop=0;
      task.events.push({id:'new',expert:'chief',message:'新的进展',at:'2026-09-10T03:00:00Z'});
      render(task);
      const stayed=root.scrollTop===0&&!document.getElementById('timeline-more').hidden;
      const expanded=card.querySelector('details').open;
      document.getElementById('timeline-more').click();
      const jumped=root.scrollHeight-root.clientHeight-root.scrollTop<5&&document.getElementById('timeline-more').hidden;
      task.status='failed';task.steps.write.status='failed';task.steps.write.error='模拟失败';render(task);
      const retry=!!card.querySelector('[data-action="resume"]')&&card.textContent.includes('积分已退回');
      return {sameCard,dedup,followed,stayed,expanded,jumped,retry};
    });
    for(const [name,value] of Object.entries(result))assert.equal(value,true,name);
    console.log('PASS: same-card completion, chronological dedup, scroll follow, new-progress notice, expanded result persistence, retry/refund.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
