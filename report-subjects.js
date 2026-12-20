'use strict';
/* Report output choices only. No writes to scores, settings or existing snapshots. */
let reportSubjectWorkspace=null, reportSubjectKeys=null, reportIncludeTotal=true, reportSubjectOpen=false;

function syncReportSubjectWorkspace(){
 if(reportSubjectWorkspace===activeWorkspace)return;
 reportSubjectWorkspace=activeWorkspace;
 reportSubjectKeys=null;
 reportIncludeTotal=true;
 reportSubjectOpen=false;
}

function reportSubjectOptions(ids=reportExamIds()){
 const elementary=isElementaryGrade(activeWorkspace.split(':')[1]);
 const exams=state.exams.filter(exam=>ids.has(exam.id));
 if(!exams.length)return {subjects:[],totals:[]};
 const fields=elementary?ELEMENTARY_FIELDS:middleDisplayFields(exams.map(exam=>({exam})));
 const subjectKeys=['ja','ma','en','sc','so'];
 // Elementary exams are not all the same size. Show only their available subjects.
 const scores=elementary?state.scores.filter(score=>ids.has(score.examId)):null;
 const subjects=fields.filter(([key])=>subjectKeys.includes(key)&&(!scores||scores.some(score=>hasReportSubjectScore(score,key))));
 const totals=fields.filter(([key])=>!subjectKeys.includes(key)&&(!scores||scores.some(score=>hasReportSubjectScore(score,key))));
 return {subjects,totals};
}

function hasReportSubjectScore(score,key){
 return [score?.[key],score?.points?.[key]].some(v=>v!=null&&v!==''&&Number.isFinite(Number(v)));
}

function reportSubjectCustom(){
 syncReportSubjectWorkspace();
 return reportSubjectKeys!==null||!reportIncludeTotal;
}

function reportSubjectFields(ids){
 syncReportSubjectWorkspace();
 const {subjects,totals}=reportSubjectOptions(ids);
 return [...(reportIncludeTotal?totals:[]),...subjects.filter(([key])=>!reportSubjectKeys||reportSubjectKeys.has(key))];
}

function reportSubjectsEmpty(){
 return reportSubjectCustom()&&reportSubjectFields().length===0;
}

function reportSubjectSignature(){
 return reportSubjectCustom()?reportSubjectFields().map(([key])=>key):null;
}

function reportSubjectNameSuffix(){
 if(!reportSubjectCustom())return '';
 const {totals}=reportSubjectOptions(),totalKeys=new Set(totals.map(([key])=>key));
 const fields=reportSubjectFields();
 return [...fields.filter(([k])=>!totalKeys.has(k)).map(([,label])=>label),...(fields.some(([k])=>totalKeys.has(k))?['総合付き']:[])].join('・').replace(/^総合付き$/,'総合のみ');
}

function reportSubjectPicker(){
 syncReportSubjectWorkspace();
 const {subjects,totals}=reportSubjectOptions();
 if(!reportExamIds().size)return '';
 const selected=subjects.filter(([k])=>!reportSubjectKeys||reportSubjectKeys.has(k));
 const label=!reportSubjectKeys?'すべて':selected.map(([,name])=>name).join('・')||'選択なし';
 return `<details class="report-subjects" id="reportSubjects" ${reportSubjectOpen?'open':''}>
  <summary><strong>掲載科目</strong> <span>${label}${reportIncludeTotal?'':'（総合なし）'}</span></summary>
  <div class="report-subject-choices">
   <button type="button" class="btn small" id="reportSubjectsAll">全科目を選択</button>
   <button type="button" class="btn small" id="reportSubjectsNone">科目の選択を解除</button>
   <div role="group" aria-label="掲載科目">${subjects.map(([key,name])=>`<label><input type="checkbox" id="reportSubject-${key}" data-report-subject="${key}" ${!reportSubjectKeys||reportSubjectKeys.has(key)?'checked':''}> ${name}</label>`).join('')||'<span class="muted">選択できる科目がありません。</span>'}</div>
   <label><input type="checkbox" id="reportIncludeTotal" ${reportIncludeTotal?'checked':''} ${totals.length?'':'disabled'}> 総合偏差値・総合得点を載せる</label>
   <p class="muted tiny">総合は模試の登録値です。選んだ科目では再計算しません。</p>
  </div>
 </details>${reportSubjectsEmpty()?'<p class="error" role="status">掲載科目か総合偏差値を選択してください。</p>':''}`;
}

function bindReportSubjects(){
 const details=$('#reportSubjects');
 if(!details)return;
 details.ontoggle=()=>{if(details.isConnected)reportSubjectOpen=details.open;};
 const change=(control,apply)=>{
  apply();reportSubjectOpen=details.open;reportIndex=0;render();document.getElementById(control.id)?.focus();
 };
 $('#reportSubjectsAll').onclick=e=>change(e.currentTarget,()=>{reportSubjectKeys=null;});
 $('#reportSubjectsNone').onclick=e=>change(e.currentTarget,()=>{reportSubjectKeys=new Set();});
 $('#reportIncludeTotal').onchange=e=>change(e.currentTarget,()=>{reportIncludeTotal=e.target.checked;});
 $$('[data-report-subject]').forEach(box=>box.onchange=()=>change(box,()=>{
  const {subjects}=reportSubjectOptions();
  const keys=reportSubjectKeys??new Set(subjects.map(([key])=>key));
  if(box.checked)keys.add(box.dataset.reportSubject);else keys.delete(box.dataset.reportSubject);
  reportSubjectKeys=subjects.every(([key])=>keys.has(key))?null:keys;
 }));
}

function comparableReportRange(ids,fields){
 let low=30,high=80;
 for(const score of state.scores){
  if(!ids.has(score.examId))continue;
  for(const [key] of fields){
   if(score[key]==null||score[key]===''||!Number.isFinite(Number(score[key])))continue;
   low=Math.min(low,Number(score[key]));high=Math.max(high,Number(score[key]));
  }
 }
 return [Math.floor(low/10)*10,Math.ceil(high/10)*10];
}

function selectedSubjectsPaper(student,pairedTable){
 const ids=reportExamIds(),rows=scoresOf(student.id,ids),elementary=isElementaryGrade(student.grade);
 const fields=reportSubjectFields(ids),{totals}=reportSubjectOptions(ids),totalKeys=new Set(totals.map(([key])=>key));
 const subjects=fields.filter(([key])=>!totalKeys.has(key)),aggregate=fields.filter(([key])=>totalKeys.has(key));
 const panels=[subjects,aggregate].filter(group=>group.length);
 const wide=panels.length===1,range=comparableReportRange(ids,fields);
 const chart=(group,title)=>`<div class="chart-box"><h3>${title}</h3>${svgChart(rows,group,undefined,{wide,range})}</div>`;
 const period=rows.length?`${rows[0].exam.date} ～ ${rows.at(-1).exam.date}`:'—';
 const kpiFields=aggregate.length?aggregate:subjects;
 let kpi='';
 if(kpiFields.length===1){
  const [[key,label]]=kpiFields;
  const i=rows.findLastIndex(r=>r.score?.[key]!=null);
  const r=rows[i],latest=r?.score?.[key];
  const prev=r?rows.slice(0,i).findLast(x=>reportExamTitleOf(x.exam)===reportExamTitleOf(r.exam))?.score?.[key]:null;
  kpi=`<div class="paper-kpi"><span>最新の${label}偏差値<br><strong>${fmt(latest)}</strong></span><span>前回差<br><strong>${delta(latest!=null&&prev!=null?latest-prev:null)}</strong></span></div>`;
 }
 return `<article class="report-paper"><div class="paper-head"><div><h2>模試個人成績表</h2><p>氏名：${escapeHTML(student.name)}　｜　学年：${escapeHTML(student.grade||'—')}　｜　対象期間：${escapeHTML(period)}</p></div>${kpi}</div>
  <div class="chart-pair${wide?' report-chart-wide':''}">${subjects.length?chart(subjects,subjects.length===1?subjects[0][1]+'の偏差値の推移':'教科別偏差値の推移'):''}${aggregate.length?chart(aggregate,'総合偏差値の推移'):''}</div>
  <div><strong style="font-size:11px;display:block;margin-bottom:5px">成績一覧（偏差値・得点）</strong>${pairedTable(rows,elementary,'paper-table','date',fields)}</div>
  ${state.settings.commentMode?`<div class="paper-comment"><strong>講師コメント</strong><div style="margin-top:3px">${escapeHTML(state.comments[student.id]||'')}</div></div>`:''}
  <div class="footer-note">※ 異なる種類の模試の偏差値は単純比較できません。${aggregate.length?' 総合は模試の登録値です。':''}</div></article>`;
}

const renderBeforeReportSubjects=render;
render=function(){
 const result=renderBeforeReportSubjects();
 if(route==='report')bindReportSubjects();
 return result;
};
