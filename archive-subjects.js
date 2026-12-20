'use strict';
/* Filter a detached copy of the saved paper. Never use live scores or modify archives. */
const archivedSubjectLabels=new Map([
 ['国語','ja'],['数学','ma'],['算数','ma'],['英語','en'],['理科','sc'],['社会','so'],
 ['総合','aggregate'],['総合偏差値','aggregate'],['2教科','aggregate'],['3教科','aggregate'],
 ['4教科','aggregate'],['5教科','aggregate'],['2教科総合','aggregate'],['3教科総合','aggregate'],
 ['4教科総合','aggregate'],['5教科総合','aggregate']
]);
function archivedSubjectKey(label){
 return archivedSubjectLabels.get(label.normalize('NFKC').replace(/\s/g,''))||'';
}
function archiveSubjectModel(host){
 const template=document.createElement('template');
 template.innerHTML=host;
 const paper=template.content.querySelector('.report-paper');
 const table=paper?.querySelector('.paper-table');
 const header=table?.tHead?.rows[0];
 const groups=header?[...header.cells]:[];
 const columns=new Map(),choices=new Map();
 const primaryStart=2; // 実施日 and 模試 precede the score columns in saved reports.
 let position=0;
 for(const [index,cell] of groups.entries()){
  const name=cell.textContent.trim(),key=archivedSubjectKey(name);
  if(index>=primaryStart){
   if(key)choices.set(key,key==='aggregate'?'総合':name);
   for(let k=0;k<cell.colSpan;k++)columns.set(position+k,key);
  }
  position+=cell.colSpan;
 }
 return {template,paper,table,groups,columns,choices};
}
function trimArchivedTable(model,key){
 const {table,groups,columns}=model;
 const span=groups.slice(0,2).reduce((n,cell)=>n+cell.colSpan,0);
 if(!table||span!==2)return false;
 const headRows=[...table.tHead.rows],bodyRows=[...table.tBodies].flatMap(b=>[...b.rows]);
 if(headRows.length>2||groups.slice(2).some(cell=>!archivedSubjectKey(cell.textContent.trim()))||
    bodyRows.some(row=>row.cells.length!==columns.size+span||[...row.cells].some(c=>c.colSpan!==1))||
    (headRows.length===2&&headRows[1].cells.length!==columns.size))return false;
 groups.slice(2).forEach(cell=>{if(archivedSubjectKey(cell.textContent.trim())!==key)cell.remove();});
 if(headRows[1])[...headRows[1].cells].forEach((cell,i)=>{if(columns.get(i+span)!==key)cell.remove();});
 bodyRows.forEach(row=>[...row.cells].forEach((cell,i)=>{if(i>=span&&columns.get(i)!==key)cell.remove();}));
 const cols=[...table.querySelectorAll('colgroup > col')];
 if(cols.length===columns.size+span){
  const kept=cols.slice(span).filter((col,i)=>columns.get(i+span)===key);
  cols.slice(span).forEach(col=>{if(!kept.includes(col))col.remove();});
  kept.forEach(col=>{col.style.width=(61/kept.length)+'%';});
 }
 return true;
}
function trimArchivedCharts(paper,key,label){
 const charts=[...paper.querySelectorAll('.chart-pair .chart-box')];
 let shown=0;
 for(const chart of charts){
  const svg=chart.querySelector('svg');
  // Saved SVGs label series at the end, after a sample line and a sample dot.
  // Match the legend inside this snapshot, not today's colors or underlying scores.
  const legends=[];
  if(svg)for(const text of svg.querySelectorAll('text')){
   const dot=text.previousElementSibling,line=dot?.previousElementSibling;
   if(dot?.localName!=='circle'||line?.localName!=='line')continue;
   const color=line.getAttribute('stroke');
   if(!color||dot.getAttribute('fill')!==color)continue;
   legends.push({text,dot,line,color,key:archivedSubjectKey(text.textContent)});
  }
  const keep=legends.filter(item=>item.key===key),drop=legends.filter(item=>item.key!==key);
  if(!keep.length||drop.some(item=>keep.some(shown=>shown.color===item.color))){
   chart.remove();continue;
  }
  const colors=new Set(keep.map(item=>item.color));
  // Coordinates, axes and gaps stay exactly as saved. Unknown colored series are not shown.
  svg.querySelectorAll('polyline,circle').forEach(node=>{
   if(!colors.has(node.getAttribute(node.localName==='polyline'?'stroke':'fill')))node.remove();
  });
  drop.forEach(({text,dot,line})=>{text.remove();dot.remove();line.remove();});
  svg.querySelectorAll('text[paint-order]').forEach(node=>{if(!colors.has(node.getAttribute('fill')))node.remove();});
  const heading=chart.querySelector('h3');
  if(heading)heading.textContent=label+'の偏差値の推移';
  shown++;
 }
 if(shown===1)paper.querySelector('.chart-pair')?.classList.add('report-chart-wide');
 if(!shown){
  const pair=paper.querySelector('.chart-pair');
  if(pair){
   const note=document.createElement('p');
   note.className='muted tiny';
   note.textContent='この項目の推移グラフは保存されていません。';
   pair.replaceWith(note);
  }
 }
}
function archivedSubjectPreview(model,key){
 if(!key)return model.template.innerHTML;
 if(!model.choices.has(key)||!trimArchivedTable(model,key))return '<div class="empty">この成績表で選んだ項目は表示できません。「すべて表示」で保存時の内容を確認できます。</div>';
 model.paper.querySelector('.paper-kpi')?.remove();
 trimArchivedCharts(model.paper,key,model.choices.get(key));
 return model.template.innerHTML;
}
