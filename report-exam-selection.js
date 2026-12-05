'use strict';
/* Report-only selection. No settings or records are persisted. */
let reportExamExcludedIds=new Set(),reportExamWorkspace=null;
let reportExamTitle='',reportExamFrom='',reportExamTo='',reportExamManual=false,reportExamDetailOpen=false;
function resetReportExamWorkspace(){
  if(reportExamWorkspace===activeWorkspace)return;
  reportExamWorkspace=activeWorkspace;
  reportExamExcludedIds.clear();
  reportExamTitle=reportExamFrom=reportExamTo='';
  reportExamManual=reportExamDetailOpen=false;
}
function reportExamLabel(exam){
  const label=String(exam.name||'模試').normalize('NFKC').trim();
  const inName=label.match(/第\s*(\d+)\s*回/);
  const explicit=Number(exam.round);
  const round=Number.isSafeInteger(explicit)&&explicit>0?explicit:Number(inName?.[1]);
  return {
    name:label.replace(/第\s*\d+\s*回/g,'').replace(/[\s()・_\-]+$/g,'').trim().replace(/\s+/g,' ')||'模試',
    round:Number.isSafeInteger(round)&&round>0?round:null
  };
}
function reportExamTitleOf(exam){
  return JSON.stringify([reportExamLabel(exam).name,isKnownElementary(exam.grade||activeWorkspace.split(':')[1])?null:middleExamSize(exam)]);
}
function reportExamChoices(){
  const groups=new Map();
  for(const exam of exams()){
    const key=reportExamTitleOf(exam);
    if(!groups.has(key)){
      const [name,count]=JSON.parse(key);
      groups.set(key,name+(count?'（'+count+'教科）':''));
    }
  }
  return [...groups.entries()].sort((a,b)=>a[1].localeCompare(b[1],'ja'));
}
function reportExamRounds(){
  if(!reportExamTitle)return [];
  const rounds=exams().filter(e=>reportExamTitleOf(e)===reportExamTitle).map(e=>reportExamLabel(e).round);
  return [...new Set(rounds.filter(n=>n!==null))].sort((a,b)=>a-b);
}
function reportExamIds(){
  resetReportExamWorkspace();
  return new Set(exams().filter(e=>{
    if(reportExamManual)return !reportExamExcludedIds.has(e.id);
    if(!reportExamTitle)return true;
    if(reportExamTitleOf(e)!==reportExamTitle)return false;
    if(!reportExamFrom&&!reportExamTo)return true;
    const {round}=reportExamLabel(e);
    return round!==null&&(!reportExamFrom||round>=Number(reportExamFrom))&&(!reportExamTo||round<=Number(reportExamTo));
  }).map(e=>e.id));
}
function reportExamFilterMarkup(){
  const list=exams(),included=reportExamIds(),rounds=reportExamRounds();
  const roundOptions=which=>'<option value="">指定なし</option>'+rounds.map(n=>'<option value="'+n+'" '+(String(n)===which?'selected':'')+'>第'+n+'回</option>').join('');
  const choices=reportExamChoices();
  const currentTitle=choices.find(([key])=>key===reportExamTitle)?.[1]||'すべての模試';
  const roundHint=!reportExamTitle?'模試名を選ぶと回数を絞れます。':!rounds.length?'回数の指定がない模試です。':!reportExamFrom&&!reportExamTo?'回数を指定しなければ全回を掲載します。':'';
  const titleOptions=choices.map(([key,label])=>'<option value="'+escapeHTML(key)+'" '+(key===reportExamTitle?'selected':'')+'>'+escapeHTML(label)+'</option>').join('');
  const options=list.map(e=>'<label class="report-exam-option"><input type="checkbox" class="report-exam-check" data-exam-id="'+escapeHTML(e.id)+'" '+(included.has(e.id)?'checked':'')+'><span>'+escapeHTML(e.name)+examFormatSuffix(e)+' <small>('+escapeHTML(e.date)+')</small></span></label>').join('');
  return `<div class="report-exam-filter">
    <div class="report-exam-heading">
      <strong>成績表に掲載する模試</strong>
      <span class="report-exam-count" role="status">${included.size} / ${list.length}回</span>
    </div>
    <div class="report-exam-picker">
      <label for="reportExamTitle">模試名</label>
      <select class="field" id="reportExamTitle" title="${escapeHTML(currentTitle)}"><option value="">すべての模試</option>${titleOptions}</select>
      <div class="report-exam-range">
        <label for="reportExamFrom">開始回</label>
        <label for="reportExamTo">終了回</label>
        <select class="field" id="reportExamFrom" ${rounds.length?'':'disabled'}>${roundOptions(reportExamFrom)}</select>
        <select class="field" id="reportExamTo" ${rounds.length?'':'disabled'}>${roundOptions(reportExamTo)}</select>
      </div>
      ${roundHint&&!reportExamManual?'<p class="muted tiny">'+roundHint+'</p>':''}
      ${reportExamManual?'<div class="controls"><span class="muted tiny">個別に選択中</span><button type="button" class="btn small" id="applyReportExamRange">模試名・回数で選び直す</button></div>':''}
    </div>
    <details id="reportExamDetails" ${reportExamDetailOpen?'open':''}>
      <summary>回ごとに確認・調整</summary>
      <div class="controls"><button type="button" class="btn small" id="renameReportExamSeries">模試名を一括修正</button><button type="button" class="btn small" id="reportExamsAll">すべて選択</button><button type="button" class="btn small" id="reportExamsNone">選択解除</button></div>
      <div class="report-exam-options">${options||'<span class="muted tiny">登録済みの模試がありません。</span>'}</div>
    </details>
    ${!included.size?'<p class="error" role="status">模試を1つ以上選択してください。成績表の保存・PDF出力はできません。</p>':''}
  </div>`;
}
function updateReportExamChoice(control){
  reportExamDetailOpen=$('#reportExamDetails')?.open??false;
  reportIndex=0;
  render();
  if(control.id){
    ($('#'+control.id)||$('#reportExamTitle'))?.focus();
  }else{
    $$('.report-exam-check').find(box=>box.dataset.examId===control.dataset.examId)?.focus();
  }
}
const reportExamPreviousRender=render;
render=function(){
  const result=reportExamPreviousRender();
  if(route!=='report')return result;
  const details=$('#reportExamDetails');
  if(details)details.ontoggle=()=>{if(details.isConnected)reportExamDetailOpen=details.open;};
  const title=$('#reportExamTitle'),from=$('#reportExamFrom'),to=$('#reportExamTo'),apply=$('#applyReportExamRange');
  if(title)title.onchange=()=>{
    reportExamTitle=title.value;
    reportExamFrom=reportExamTo='';
    reportExamManual=false;
    updateReportExamChoice(title);
  };
  for(const [control,isFrom] of [[from,true],[to,false]]){
    if(!control)continue;
    control.onchange=()=>{
      if(isFrom)reportExamFrom=control.value;else reportExamTo=control.value;
      if(reportExamFrom&&reportExamTo&&Number(reportExamFrom)>Number(reportExamTo)){
        if(isFrom)reportExamTo=reportExamFrom;else reportExamFrom=reportExamTo;
      }
      reportExamManual=false;
      updateReportExamChoice(control);
    };
  }
  if(apply)apply.onclick=()=>{reportExamManual=false;updateReportExamChoice(apply);};
  $$('.report-exam-check').forEach(el=>el.addEventListener('change',()=>{
    if(!reportExamManual){
      const included=reportExamIds();
      reportExamExcludedIds=new Set(state.exams.filter(e=>!included.has(e.id)).map(e=>e.id));
      reportExamManual=true;
    }
    if(el.checked)reportExamExcludedIds.delete(el.dataset.examId);
    else reportExamExcludedIds.add(el.dataset.examId);
    reportExamDetailOpen=details.open;
    updateReportExamChoice(el);
  }));
  const rename=$('#renameReportExamSeries');
  if(rename)rename.addEventListener('click',()=>{
    const ids=$$('.report-exam-check').filter(el=>el.checked).map(el=>el.dataset.examId);
    if(!ids.length)return toast('名前を変更する模試を選択してください。','error');
    const input=prompt(ids.length+'件の模試に共通する正式名称を入力してください。回数はそれぞれ維持します。','');
    if(input===null)return;
    if(!input.trim())return toast('模試名を入力してください。','error');
    if(!confirm(ids.length+'件の模試名を変更します。偏差値は変更されません。続行しますか？'))return;
    if(typeof window.renameImportedExamSeries==='function'){
      const before=new Map(state.exams.filter(e=>ids.includes(e.id)).map(e=>[e.id,e.name]));
      window.renameImportedExamSeries(ids,input);
      const renamed=state.exams.filter(e=>before.has(e.id));
      if(!renamed.some(e=>before.get(e.id)!==e.name))return;
      const [key]=new Set(renamed.map(reportExamTitleOf));
      if(renamed.every(e=>reportExamTitleOf(e)===key))reportExamTitle=key;
      reportExamFrom=reportExamTo='';
      reportExamManual=true;
      reportExamExcludedIds=new Set(state.exams.filter(e=>!before.has(e.id)).map(e=>e.id));
      updateReportExamChoice(rename);
    }else toast('名前変更機能が読み込まれていません。再起動してください。','error');
  });
  const all=$('#reportExamsAll'),none=$('#reportExamsNone');
  if(all)all.addEventListener('click',()=>{reportExamTitle=reportExamFrom=reportExamTo='';reportExamManual=false;reportExamDetailOpen=details.open;updateReportExamChoice(all);});
  if(none)none.addEventListener('click',()=>{reportExamManual=true;reportExamDetailOpen=details.open;reportExamExcludedIds=new Set(state.exams.map(e=>e.id));updateReportExamChoice(none);});
  if(!reportExamIds().size){
    const print=$('#printButton');if(print)print.disabled=true;
    const save=[...$$('#appView button')].find(b=>b.textContent.includes('成績表セットをアプリ内に保存'));
    if(save)save.disabled=true;
  }
  return result;
};
