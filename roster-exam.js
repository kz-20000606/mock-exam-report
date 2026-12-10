'use strict';
// Comparison choices are local to the roster screen and never write exam records.
const rosterExamByWorkspace=new Map();
const ROSTER_AVERAGE='average';

function rosterExamView(){
  const ordered=exams();
  const preferred=rosterExamByWorkspace.get(activeWorkspace);
  const savedTarget=ordered.find(e=>e.id===preferred?.examId);
  const savedSeriesTarget=preferred?.average?ordered.findLast(e=>reportExamTitleOf(e)===preferred.series):null;
  const target=savedTarget||savedSeriesTarget||ordered.at(-1);
  const series=target?reportExamTitleOf(target):'';
  const rounds=ordered.filter(e=>reportExamTitleOf(e)===series);
  const average=Boolean((savedTarget||savedSeriesTarget)&&preferred?.average);
  const roundIds=new Set(rounds.map(exam=>exam.id));
  const previous=average?null:rounds[rounds.findIndex(e=>e.id===target?.id)-1];
  const examIds=new Set(ordered.map(exam=>exam.id));
  const elementary=isKnownElementary(activeWorkspace.split(':')[1]);
  const scores=new Map(), prior=new Map(), totals=new Map();
  const sizeCounts=new Map(), seriesScores=new Map();
  for(const row of state.scores){
    if(row.examId===target?.id)scores.set(row.studentId,row);
    if(average&&roundIds.has(row.examId)){
      if(!seriesScores.has(row.studentId))seriesScores.set(row.studentId,new Map());
      seriesScores.get(row.studentId).set(row.examId,row);
    }
    if(row.examId===previous?.id)prior.set(row.studentId,row);
    if(examIds.has(row.examId)){
      if(!totals.has(row.studentId))totals.set(row.studentId,new Set());
      totals.get(row.studentId).add(row.examId);
    }
  }
  if(elementary){
    const groups=average?Array.from(seriesScores.values(),group=>group.values()):[scores.values()];
    for(const group of groups){
      for(const row of group){
        const size=rosterElementarySize(row);
        if(size>=2&&rosterScore(row,'total')!==null)sizeCounts.set(size,(sizeCounts.get(size)||0)+1);
      }
    }
  }
  const sizes=[...sizeCounts.keys()].sort((a,b)=>a-b);
  const defaultSize=[...sizes].sort((a,b)=>sizeCounts.get(b)-sizeCounts.get(a)||b-a)[0];
  const size=elementary?(target?.id===preferred?.examId&&sizes.includes(preferred?.size)?preferred.size:defaultSize)
    :target?middleExamSize(target):null;
  const key=!elementary&&size===3?'three':'total';
  function comparable(row){
    if(elementary&&rosterElementarySize(row)!==size)return null;
    return rosterScore(row,key);
  }
  function summaryFor(stu){
    const count=totals.get(stu.id)?.size||0;
    if(average){
      const records=seriesScores.get(stu.id);
      let sum=0, included=0;
      for(const row of records?.values()||[]){
        const value=comparable(row);
        if(value!==null){sum+=value;included++;}
      }
      const status=included?'':!records?'未受験':elementary&&size&&Array.from(records.values()).some(row=>rosterScore(row,key)!==null)?'教科数が異なる':'総合偏差値なし';
      return {last:included?sum/included:null,count,included,status};
    }
    const score=scores.get(stu.id);
    const last=comparable(score),priorScore=comparable(prior.get(stu.id));
    const status=!target?'':!score?'未受験':last!==null?'':elementary&&size&&rosterScore(score,key)!==null?'教科数が異なる':'総合偏差値なし';
    return {last,difference:last!==null&&priorScore!==null?last-priorScore:null,count,status};
  }
  return {target,previous,series,average,ordered,rounds,elementary,size,sizes,summaryFor};
}

function rosterScore(row,key){
  const value=row?.[key];
  if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return null;
  return Number.isFinite(Number(value))?Number(value):null;
}
function rosterElementarySize(row){
  return ['ja','ma','sc','so'].filter(key=>rosterScore(row,key)!==null).length;
}

function rosterRoundLabel(exam){
  const {round}=reportExamLabel(exam);
  const date=exam.date?'（'+exam.date+'）':'';
  return (round===null?'回数未設定':'第'+round+'回')+date;
}
function rosterExamMarkup(view){
  const choices=reportExamChoices(),option=(value,label,selected)=>
    '<option value="'+escapeHTML(String(value))+'" '+(selected?'selected':'')+'>'+escapeHTML(label)+'</option>';
  return '<div class="controls roster-exam-controls" aria-label="一覧に表示する模試">'+
    '<label class="student-inline-filter">模試名<select class="field" id="studentExamSeries" '+(choices.length?'':'disabled')+'>'+
    (choices.map(([key,label])=>option(key,label,key===view.series)).join('')||option('','模試が未登録',true))+'</select></label>'+
    '<label class="student-inline-filter">実施回<select class="field" id="studentExamRound" '+(view.rounds.length?'':'disabled')+'>'+
    (view.rounds.length?option(ROSTER_AVERAGE,'全回の平均',view.average)+[...view.rounds].reverse().map(exam=>option(exam.id,rosterRoundLabel(exam),!view.average&&exam.id===view.target?.id)).join(''):option('','—',true))+'</select></label>'+
    (view.sizes.length>1?'<label class="student-inline-filter">教科数<select class="field" id="studentExamSize">'+
      view.sizes.map(n=>option(n,n+'教科',n===view.size)).join('')+'</select></label>':'')+'</div>'+
    (view.average?'<p class="muted tiny">選択した模試の、総合偏差値がある回だけを平均します。欠席・未記録の回は含めません。</p>':'');
}

function bindRosterExam(){
  const bind=(id,choose)=>{
    const el=document.getElementById(id);
    if(!el)return;
    el.onchange=()=>{
      const choice=choose(el.value);
      if(!choice?.examId)return;
      rosterExamByWorkspace.set(activeWorkspace,choice);
      render();
      document.getElementById(id)?.focus();
    };
  };
  bind('studentExamSeries',key=>({examId:exams().findLast(exam=>reportExamTitleOf(exam)===key)?.id,average:rosterExamView().average,series:key}));
  bind('studentExamRound',examId=>{
    const view=rosterExamView();
    return examId===ROSTER_AVERAGE?{examId:view.target?.id,average:true,size:view.size,series:view.series}:{examId};
  });
  bind('studentExamSize',size=>{
    const view=rosterExamView();
    return {examId:view.target?.id,average:view.average,size:Number(size),series:view.series};
  });
}
