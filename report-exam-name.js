'use strict';
/* The preview DOM is enhanced only after rendering. Stored report HTML and
   the independent print/PDF output are never changed. */
(() => {
  const view=document.getElementById('appView');
  const previewTables='.report-paper table.paper-table';
  if(!view)return;
  const dialog=document.createElement('dialog');
  dialog.className='exam-name-dialog';
  dialog.setAttribute('aria-labelledby','examNameDialogHeading');
  dialog.innerHTML='<form method="dialog"><h2 id="examNameDialogHeading">模試名</h2><p id="examNameDialogValue"></p><button type="submit" class="btn" autofocus>閉じる</button></form>';
  document.body.appendChild(dialog);
  const value=dialog.querySelector('#examNameDialogValue');
  dialog.addEventListener('close',()=>{value.textContent='';});
  dialog.addEventListener('keydown',event=>event.stopPropagation());

  let frame=0;
  function refresh(){
    frame=0;
    for(const table of view.querySelectorAll(previewTables)){
      const headings=Array.from(table.tHead?.rows[0]?.cells??[]);
      // Older snapshots may use a different column order.
      const index=headings.findIndex(cell=>/^(模試|模試名)$/.test(cell.textContent.trim()));
      if(index<0)continue;
      for(const body of table.tBodies)for(const row of body.rows){
        const cell=row.cells[index];
        if(!cell)continue;
        let node=cell.querySelector(':scope > .paper-exam-name');
        if(!node){
          const name=cell.textContent.trim();
          if(!name)continue;
          cell.classList.add('paper-exam-name-cell');
          node=document.createElement('span');
          node.className='paper-exam-name';
          node.textContent=name;
          cell.replaceChildren(node);
        }
        if(!node.clientWidth)continue;
        const isButton=node.tagName==='BUTTON';
        const clipped=node.scrollWidth>node.clientWidth+1;
        if(isButton===clipped)continue;
        const replacement=document.createElement(clipped?'button':'span');
        replacement.className=node.className;
        replacement.textContent=node.textContent;
        if(clipped){
          replacement.type='button';
          replacement.title='クリックすると模試名の全文を表示';
          replacement.setAttribute('aria-label','模試名の全文を表示：'+node.textContent);
        }
        node.replaceWith(replacement);
      }
    }
  }
  function schedule(){
    if(!frame)frame=requestAnimationFrame(refresh);
  }
  new MutationObserver(schedule).observe(view,{childList:true,subtree:true});
  new ResizeObserver(schedule).observe(view);
  document.fonts?.ready.then(schedule);
  view.addEventListener('click',event=>{
    const trigger=event.target.closest('button.paper-exam-name');
    if(!trigger||dialog.open)return;
    value.textContent=trigger.textContent;
    dialog.showModal();
  });
  schedule();
})();
