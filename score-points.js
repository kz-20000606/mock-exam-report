'use strict';
/* Raw scores from the same Excel column groups as deviation scores.
 * Saved under score.points; deviation score keys and graphs are unchanged. */
(() => {
 const POINTS_FIELDS_MIDDLE=SUBJECTS;
 function pointValue(value){
   if(value===null||value===undefined||String(value).trim()==='')return null;
   const n=Number(String(value).replace(/,/g,''));
   return Number.isFinite(n)?n:null;
 }
 function pointColumn(mapping,key,rows,headerRow){
   const col=mapping?.[key];
   if(!Number.isInteger(col)||col<2)return -1;
   for(const lineIndex of [headerRow,headerRow+1,headerRow-1]){
     const header=rows[lineIndex]||[];
     if(CLEAN(header[col]).includes('偏差値')&&/^(得点|点数)$/.test(CLEAN(header[col-2])))return col-2;
   }
   return -1; // Do not infer a score from an unlabeled adjacent column.
 }
 function collectPoints(row,mapping,rows,headerRow,keys){
   const values={};
   for(const key of keys){
     const col=pointColumn(mapping,key,rows,headerRow);
     values[key]=col<0?null:pointValue(row[col]);
   }
   return values;
 }
 function attachRawPoints(people,rows,mapping,headerRow,elementary){
   const keys=elementary?['ja','ma','sc','so','two','three','threeFour','totalRaw']:[...POINTS_FIELDS_MIDDLE.map(x=>x[0]),...(Object.hasOwn(mapping,'three')?['three']:[])];
   for(const person of people){
     const row=rows[person.excelRow-1]||[];
     const values=collectPoints(row,mapping,rows,headerRow,keys);
     if(elementary){
       const count=['ja','ma','sc','so'].filter(k=>person.scores[k]!=null).length;
       values.total=count===4?values.totalRaw:count===3?values.threeFour:count===2?values.two:null;
     }
     person.scores.points=values;
   }
   return people;
 }

 // Temporary score overlay for newly generated reports from old deviation-only imports.
 // Nothing is written to localStorage or existing archived snapshots.
 const temporaryPointsByExamStudent=new Map();
 const originalScoresOf=scoresOf;
 scoresOf=function(studentId,filterIds=null){
   return originalScoresOf(studentId,filterIds).map(entry=>{
     const points=temporaryPointsByExamStudent.get(entry.exam.id+'|'+studentId);
     return points?{...entry,score:{...entry.score,points:{...(entry.score?.points||{}),...points}}}:entry;
   });
 };
 function scoreMatches(original,imported){
   const keys=['ja','ma','en','sc','so','total','two','three'];
   const shared=keys.filter(k=>original?.[k]!=null&&imported?.[k]!=null);
   return shared.length>0&&shared.every(k=>Math.abs(Number(original[k])-Number(imported[k]))<=0.15);
 }
 function findMatchingExam(meta,requestedSize){
   const grade=validGrade(meta.grade);
   const candidates=state.exams.filter(e=>e.date===meta.date&&validGrade(e.grade)===grade&&
     (requestedSize===null||middleExamSize(e)===requestedSize));
   const named=candidates.filter(e=>norm(e.name)===norm(meta.name));
   if(named.length===1)return named[0];
   const byRound=candidates.filter(e=>meta.round!=null&&Number(e.round)===Number(meta.round));
   if(byRound.length===1)return byRound[0];
   if(candidates.length===1)return candidates[0];
   throw Error('登録済みの模試を一意に特定できません：'+meta.name+'（'+meta.date+'）');
 }
 async function temporaryPointsFromFiles(files){
   if(!files.length)return;
   try{
     const staged=new Map();
     let imported=0;
     for(const file of files){
       const sheet=await readXlsx(file);
       const meta=parseMeta(sheet.rows,file.name);
       const info=guessMapping(sheet.rows,sheet.maxCols);
       const elementary=isElementaryGrade(meta.grade);
       const size=elementary?null:middleDraftSize({meta,mapping:info.mapping})||
         (['ja','ma','en'].every(k=>info.mapping[k]>=0)&&info.mapping.three>=0?3:null);
       if(!elementary&&!size)throw Error(file.name+'：教科数を確認できません。「模試データ」から教科数を指定してください。');
       const mapping=elementary?info.mapping:middleImportMapping(info.mapping,size);
       const people=previewRows(sheet.rows,mapping,info.headerRow);
       if(!people.length)throw Error(file.name+'：生徒の成績を読み取れませんでした。');
       const exam=findMatchingExam(meta,size);
       const studentNames=new Map();
       for(const student of state.students){
         const key=norm(student.name);
         if(!studentNames.has(key))studentNames.set(key,[]);
         studentNames.get(key).push(student);
       }
       const importedNames=new Set();
       for(const person of people){
         const keyName=norm(person.name);
         if(importedNames.has(keyName))throw Error('Excel内に同姓同名の生徒がいます：'+person.name);
         importedNames.add(keyName);
         const matches=studentNames.get(keyName)||[];
         if(matches.length!==1)throw Error('生徒を一意に特定できません：'+person.name);
         const student=matches[0];
         const existing=state.scores.find(s=>s.studentId===student.id&&s.examId===exam.id);
         if(!existing||!scoreMatches(existing,person.scores))
           throw Error('登録済みの偏差値と一致しません：'+person.name);
         const points=Object.fromEntries(Object.entries(person.scores.points||{}).filter(([,value])=>value!=null));
         if(!Object.keys(points).length)throw Error('Excelから点数を読み取れません：'+person.name+'。得点列を確認してください。');
         staged.set(exam.id+'|'+student.id,points);
         imported++;
       }
     }
     if(!staged.size)throw Error('点数のある成績が見つかりませんでした。');
     for(const [key,value] of staged)temporaryPointsByExamStudent.set(key,value);
     render();
     toast(imported+'件の点数を今回の成績表に読み込みました。元の登録データと保存済みセットは変更していません。');
   }catch(e){toast('点数を読み込めませんでした：'+e.message,'error');}
 }
 function temporaryPointsPicker(){
   let input=document.getElementById('temporaryPointsExcelInput');
   if(!input){
     input=document.createElement('input');
     input.id='temporaryPointsExcelInput';input.type='file';
     input.accept='.xlsx';input.multiple=true;input.hidden=true;
     document.body.appendChild(input);
     input.addEventListener('change',async()=>{
       const files=Array.from(input.files||[]);
       input.value='';
       await temporaryPointsFromFiles(files);
     });
   }
   input.click();
 }
 const oldPreviewRows=previewRows;
 previewRows=function(rows,mapping,headerRow){
   const people=oldPreviewRows(rows,mapping,headerRow);
   const isElementary=Object.prototype.hasOwnProperty.call(mapping||{},'totalRaw');
   return attachRawPoints(people,rows,mapping,headerRow,isElementary);
 };
 function formatPoint(value){
   if(value==null||!Number.isFinite(Number(value)))return '—';
   const n=Number(value);
   return Number.isInteger(n)?String(n):String(Math.round(n*10)/10);
 }
 function pairedTable(rows,elementary,cls,order='date',included=null){
   const choices=elementary?ELEMENTARY_FIELDS:middleDisplayFields(rows);
   const fields=included??(elementary?choices.filter(([k])=>rows.some(r=>r.score?.[k]!=null||r.score?.points?.[k]!=null)):choices);
   const main=order==='name'?[['name','模試'],['date','実施日']]:[['date','実施日'],['name','模試']];
   const columnCount=fields.length*2;
   const [fixedFirst,fixedSecond]=order==='name'?[26,13]:[9,30],remaining=61;
   const unit=remaining/Math.max(1,columnCount);
   const cols='<colgroup><col style="width:'+fixedFirst+'%"><col style="width:'+fixedSecond+'%">'+fields.map(()=>'<col style="width:'+unit+'%"><col style="width:'+unit+'%">').join('')+'</colgroup>';
   const headers='<thead><tr>'+main.map(([,label])=>'<th class="score-fixed-heading" rowspan="2">'+label+'</th>').join('')+
      fields.map(([,label])=>'<th class="score-subject-heading" colspan="2">'+escapeHTML(label)+'</th>').join('')+
      '</tr><tr>'+fields.map(()=>'<th class="score-points-heading">点数</th><th class="score-deviation-heading">偏差値</th>').join('')+'</tr></thead>';
   const body='<tbody>'+rows.map(r=>'<tr>'+
      main.map(([k])=>'<td class="score-meta-cell">'+escapeHTML(k==='date'?r.exam.date:r.exam.name)+'</td>').join('')+
      fields.map(([k])=>'<td class="score-points-value">'+(r.score?.points?.[k]!=null?formatPoint(r.score.points[k]):'—')+'</td>'+
        '<td class="score-deviation-value">'+(r.score?.[k]!=null?fmt(r.score[k]):'—')+'</td>').join('')+'</tr>').join('')+'</tbody>';
   return '<table class="'+cls+' score-dual-table">'+cols+headers+body+'</table>';
 }
 // Reflow also works for previously saved snapshot HTML at print time.
 // The archived HTML itself is never modified.
 function normalizePrintedTable(html){
   const template=document.createElement('template');
   template.innerHTML=html;
   template.content.querySelectorAll('table.score-dual-table').forEach(table=>{
     const headings=[...table.querySelectorAll('thead tr:nth-child(2) th')];
     const subjects=Math.floor(headings.length/2);
     if(!subjects)return;
     // Old saved snapshots use 偏差値→点数; swap each cell in a pair
     // without changing its text or CSS class. This is print-time only.
     if(headings[0]?.classList.contains('score-deviation-heading')){
       const second=table.querySelector('thead tr:nth-child(2)');
       for(let i=0;i<headings.length;i+=2){
         if(headings[i+1])second.insertBefore(headings[i+1],headings[i]);
       }
       for(const row of table.querySelectorAll('tbody tr')){
         const cells=[...row.querySelectorAll('td')];
         for(let i=2;i+1<cells.length;i+=2){
           if(cells[i].classList.contains('score-deviation-value')&&
              cells[i+1].classList.contains('score-points-value')){
             row.insertBefore(cells[i+1],cells[i]);
           }
         }
       }
     }
     const existing=table.querySelector('colgroup');
     if(existing)existing.remove();
     const group=document.createElement('colgroup');
     const sizes=[9,30,...Array(subjects*2).fill(61/(subjects*2))];
     for(const percent of sizes){
       const col=document.createElement('col');
       col.style.width=percent+'%';
       group.appendChild(col);
     }
     table.insertBefore(group,table.firstChild);
   });
   return template.innerHTML;
 }
 window.normalizeReportScoreColumns=normalizePrintedTable;
 // Show the same points-first order when opening an archived individual report.
 const precedingFolderPersonPreview=folderPersonPreview;
 folderPersonPreview=function(folder,paper){
   return precedingFolderPersonPreview(folder,{...paper,html:normalizePrintedTable(paper.html)});
 };
 const precedingPrintPaperHTML=printPaperHTML;
 printPaperHTML=function(papers,name){
   return precedingPrintPaperHTML(papers.map(normalizePrintedTable),name);
 };
 function replaceTable(html,cls,table){
   const find=new RegExp('<table class="'+cls+'[^\"]*">[\\s\\S]*?<\\/table>');
   return html.replace(find,()=>table);
 }
 function updateHeading(html){
   return html.replace('偏差値一覧','成績一覧（偏差値・得点）');
 }
 const oldPaperMarkup=paperMarkup;
 paperMarkup=function(student){
   if(reportSubjectCustom())return selectedSubjectsPaper(student,pairedTable);
   const html=oldPaperMarkup(student);
   const rows=scoresOf(student.id,reportExamIds());
   return updateHeading(replaceTable(html,'paper-table',pairedTable(rows,isElementaryGrade(student.grade),'paper-table')));
 };
 // Read-only detail preferences. Keep the series while navigating within one grade/year.
 const detailSeriesChoices=new Map();
 const detailAxisLabel=({exam})=>{
   const {round}=reportExamLabel(exam);
   return round===null?(exam.date?.slice(5).replace('-','/')||'回数なし'):'第'+round+'回';
 };
 function studentDetailFilter(stu){
   const choices=reportExamChoices();
   const rows=scoresOf(stu.id);
   const bySeries=new Map();
   for(const row of rows){
     const key=reportExamTitleOf(row.exam);
     if(!bySeries.has(key))bySeries.set(key,[]);
     bySeries.get(key).push(row);
   }
   let selectedSeries=detailSeriesChoices.get(activeWorkspace);
   if(selectedSeries===undefined||(selectedSeries!==''&&!bySeries.has(selectedSeries))){
     const latest=rows.findLast(r=>r.score);
     selectedSeries=latest?reportExamTitleOf(latest.exam):'';
     if(latest)detailSeriesChoices.set(activeWorkspace,selectedSeries);
     else detailSeriesChoices.delete(activeWorkspace);
   }
   return {choices,bySeries,selectedSeries};
 }
 function studentDetailTable(rows,elementary){
   return '<div class="table-wrap">'+pairedTable(rows,elementary,'data-table','name')+'</div>';
 }
 studentExamDetailMarkup=function(stu){
   const {choices,bySeries,selectedSeries}=studentDetailFilter(stu);
   const options=choices.map(([key,name])=>'<option value="'+escapeHTML(key)+'" '+(selectedSeries===key?'selected':'')+'>'+escapeHTML(name)+'</option>').join('');
   const selectedName=choices.find(([key])=>key===selectedSeries)?.[1]||'すべての模試';
   const elementary=isElementaryGrade(stu.grade);
   const rows=bySeries.get(selectedSeries)||[];
   const hasScores=rows.some(row=>row.score);
   const sum=hasScores?totalSummary(rows):null;
   const summaryMarkup=`<div class="summary-grid detail-exam-summary"><div class="metric"><span class="caption">生徒名</span><strong>${escapeHTML(stu.name)}</strong></div>${
     sum?`<div class="metric"><span class="caption">最新総合偏差値${!elementary&&sum.label?'（'+sum.label+'）':''}</span><strong>${fmt(sum.last)}</strong></div><div class="metric"><span class="caption">前回差（同じ模試）</span><strong>${delta(sum.difference)}</strong></div>`:''
   }</div>`;
   const picker=`<div class="detail-exam-picker"><label for="detailExamSeries">模試名</label><select class="field" id="detailExamSeries" title="${escapeHTML(selectedName)}" ${choices.length?'':'disabled'}><option value="">すべての模試</option>${options}</select>${
     !selectedSeries&&choices.length?'<p class="muted tiny">模試ごとに成績を表示しています。推移グラフを見るには模試名を選んでください。</p>':''
   }</div>`;
   if(!selectedSeries){
     const groups=choices.filter(([key])=>bySeries.get(key)?.some(row=>row.score));
     const groupsHtml=groups.map(([key,name])=>`<div class="detail-exam-group"><h3>${escapeHTML(name)}</h3>${studentDetailTable(bySeries.get(key),elementary)}</div>`).join('');
     return picker+summaryMarkup+section('成績一覧（偏差値・得点）',groupsHtml||'<div class="empty">登録されている成績がありません。</div>');
   }
   if(!hasScores)return picker+summaryMarkup+section('成績一覧（偏差値・得点）','<div class="empty" role="status">この生徒には、選んだ模試の成績がありません。</div>');
   const chart=elementary?elementaryChartFromRows:middleChartFromRows;
   return picker+summaryMarkup+
     section('偏差値の推移','<div class="chart-pair">'+chart(rows,'subjects',detailAxisLabel)+chart(rows,'total',detailAxisLabel)+'</div>')+
     section('成績一覧（偏差値・得点）',studentDetailTable(rows,elementary));
 };
 // Non-destructive raw-score backfill for files previously imported without points.
 // Require a unique exam match and consistent student deviation scores.
 const oldCommitBatchImport=commitBatchImport;
 commitBatchImport=function(){
   const drafts=batchDrafts.filter(d=>d.selected);
   if(!drafts.length)return oldCommitBatchImport();
   const plans=[],unmatched=[];
   for(const d of drafts){
     if(d.problem)return oldCommitBatchImport();
     const grade=validGrade(d.meta.grade),id=wk(yearOfDate(d.meta.date),grade);
     const raw=localStorage.getItem(storageKey(id));
     if(!raw){unmatched.push(d);continue;}
     let bundle;
     try{bundle=JSON.parse(raw);}catch(e){toast('既存データを読み込めません。','error');return;}
     if(!Array.isArray(bundle?.exams)||!Array.isArray(bundle?.scores)||!Array.isArray(bundle?.students)){
       toast('既存の成績データが不正です。','error');return;
     }
     const requestedSize=isElementaryGrade(grade)?null:middleDraftSize(d);
     let candidates=bundle.exams.filter(e=>e.date===d.meta.date&&validGrade(e.grade)===grade&&
       (requestedSize===null||middleExamSize(e)===requestedSize));
     const exact=candidates.filter(e=>norm(e.name)===norm(d.meta.name));
     if(exact.length===1)candidates=exact;
     else if(d.meta.round!=null){
       const byRound=candidates.filter(e=>Number(e.round)===Number(d.meta.round));
       if(byRound.length===1)candidates=byRound;
     }
     if(candidates.length>1){
       toast('同じ実施日の模試が複数あります。模試名と回数を確認してください：'+d.file.name,'error');return;
     }
     if(!candidates.length){unmatched.push(d);continue;}
     plans.push({d,id,bundle,exam:candidates[0]});
   }
   if(!plans.length)return oldCommitBatchImport();
   if(unmatched.length){
     toast('新規模試と得点補完のファイルは、分けて登録してください。','error');return;
   }
   let count=0,added=0;
   const staged=new Map(),updatedFiles=new Set();
   try{
     for(const plan of plans){
       let b=staged.get(plan.id);
       if(!b){
         b=plan.bundle;
         staged.set(plan.id,b);
       }
       const exam=b.exams.find(e=>e.id===plan.exam.id);
       if(!exam)throw Error('照合先の模試を特定できません。');
       const scoreByStudent=new Map(b.scores.filter(x=>x.examId===exam.id).map(x=>[x.studentId,x]));
       let matched=0;
       for(const p of plan.d.people){
         const students=b.students.filter(x=>norm(x.name)===norm(p.name));
         if(students.length!==1)throw Error('生徒の氏名を一意に照合できません：'+p.name);
         const target=scoreByStudent.get(students[0].id);
         if(!target)throw Error('登録済みの偏差値がありません：'+p.name);
         // Protect against a wrong workbook or an accidentally identical exam date.
         const shared=['ja','ma','en','sc','so','total','two','three'].filter(k=>target[k]!=null&&p.scores[k]!=null);
         if(shared.some(k=>Math.abs(Number(target[k])-Number(p.scores[k]))>0.15))
           throw Error('偏差値が一致しないため更新を中止しました：'+p.name);
         if(!shared.length)throw Error('偏差値の照合ができません：'+p.name);
         const points=p.scores.points||{};
         const values=Object.entries(points).filter(([k,v])=>v!=null);
         if(!values.length)continue;
         target.points={...(target.points||{}),...Object.fromEntries(values)};
         matched++;
       }
       if(!matched)throw Error('得点を補完できる生徒がいません：'+plan.d.file.name);
       count+=matched;added++;
       updatedFiles.add(plan.d.file.name);
     }
     if(!confirm('登録済み模試'+added+'件・'+count+'名分の得点だけを補完します。\n既存の偏差値・模試名・生徒ID・コメントは変更しません。続行しますか？'))return;
     const original=new Map([...staged.keys()].map(id=>[id,localStorage.getItem(storageKey(id))]));
     const oldMeta=localStorage.getItem(WORKSPACES_META_KEY);
     try{
       for(const [id,bundle] of staged)safeWriteWorkspace(id,bundle);
     }catch(e){
       for(const [id,old] of original)try{if(old==null)localStorage.removeItem(storageKey(id));else localStorage.setItem(storageKey(id),old);}catch(_){}
       if(oldMeta!==null)try{localStorage.setItem(WORKSPACES_META_KEY,oldMeta)}catch(_){}
       throw Error('得点の保存に失敗しました。バックアップを確認してください。');
     }
     load();batchDrafts=[];selected.clear();goto('exams');
     toast('登録済み模試'+added+'件・'+count+'名分に得点を補完しました。');
   }catch(e){toast('得点の補完を中止しました：'+e.message,'error');}
 };


 // Existing workspaces imported before points were supported contain deviations only.
 // Show a deliberate, non-destructive action rather than pretending missing points are zero.
 function missingPointRecords(studentIds){
   const ids=new Set(studentIds);
   const filtered=state.scores.filter(s=>ids.has(s.studentId));
   return filtered.filter(s=>SUBJECTS.some(([k])=>s[k]!=null)||(typeof ELEMENTARY_FIELDS!=='undefined'&&ELEMENTARY_FIELDS.some(([k])=>s[k]!=null)))
     .filter(s=>!temporaryPointsByExamStudent.has(s.examId+'|'+s.studentId))
     .filter(s=>!s.points||!Object.values(s.points).some(v=>v!=null)).length;
 }
 function addPointsRecoveryHint(){
   if(route!=='detail'&&route!=='report')return;
   if(document.getElementById('missingPointsHint'))return;
   let students=[];
   if(route==='detail'){
     if(currentStudent)students=[currentStudent];
   }else{
     students=reportSelection().map(s=>s.id);
   }
   const missing=missingPointRecords(students);
   if(!missing)return;
   const view=document.getElementById('appView');
   if(!view)return;
   const box=document.createElement('div');
   box.id='missingPointsHint';box.className='missing-points-hint';
   const intro=document.createElement('div');
   intro.textContent='点数が未登録の成績が'+missing+'件あります。元のExcelを選ぶと、新しく作成する成績表に点数を読み込めます。過去の成績表や登録済みデータは変更しません。';
   const btn=document.createElement('button');
   btn.className='btn small';btn.type='button';btn.textContent='今回の成績表にExcelの点数を読み込む';
   btn.addEventListener('click',temporaryPointsPicker);
   box.append(intro,btn);
   const before=view.querySelector('.report-layout,.summary-grid');
   if(before)before.insertAdjacentElement('beforebegin',box);
   else view.prepend(box);
 }
 const beforePointNoticeRender=render;
 render=function(){
   const result=beforePointNoticeRender();
   const picker=route==='detail'?$('#detailExamSeries'):null;
   if(picker)picker.onchange=()=>{
     detailSeriesChoices.set(activeWorkspace,picker.value);
     render();
     $('#detailExamSeries')?.focus();
   };
   addPointsRecoveryHint();
   return result;
 };

})();
