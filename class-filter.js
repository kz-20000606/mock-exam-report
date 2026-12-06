'use strict';
/* Class info is optional on a score record. Existing scores and storage keys are not migrated. */
const classFilters=new Map();
const activeClassFilter=()=>classFilters.get(activeWorkspace)||'';
const analysisClassFilters=new Map(), archiveClassFilters=new Map();
const analysisClassChoice=()=>analysisClassFilters.get(activeWorkspace)||'';
const archiveClassChoice=()=>archiveClassFilters.get(activeWorkspace)||'';
const matchesClass=(choice,label)=>!choice||(choice==='?'?!label:choice==='='+label);
function bindWorkspaceClassChoice(id,choices,onchange){
  const el=document.getElementById(id);
  if(!el)return;
  el.onchange=()=>{
    choices.set(activeWorkspace,el.value);
    onchange();
    document.getElementById(id)?.focus();
  };
}
function archiveClassPapers(folder,labels){
  if(!folder)return [];
  // Match original student IDs only, in the same year/grade. Never guess by name.
  const choice=archiveClassChoice();
  if(!choice)return folder.papers;
  labels??=latestStudentClasses();
  return folder.papers.filter(p=>matchesClass(choice,folder.workspace===activeWorkspace?labels.get(p.studentId):undefined));
}
function archiveClassMarkup(id,papers){
  const labels=latestStudentClasses();
  return renderClassSelect(id,archiveClassChoice(),papers.map(p=>labels.get(p.studentId)),'クラス（直近）');
}
function cleanClassLabel(value){
  if(typeof value!=='string'&&typeof value!=='number')return '';
  const label=String(value).normalize('NFKC').trim().replace(/\s+/g,' ');
  return label.length<=40&&!/^(?:[-–—―]+|未設定|不明|未確認|クラス|学級|Class)$/i.test(label)?label:'';
}
function classColumn(sheet,headerRow,mapping){
  const used=new Set(Object.values(mapping).filter(i=>i>=0));
  const matches=new Set();
  for(const r of [headerRow-1,headerRow,headerRow+1]){
    (sheet.rows[r]||[]).forEach((v,i)=>{
      const key=String(v??'').normalize('NFKC').replace(/\s/g,'');
      if(!used.has(i)&&/^(?:所属(?:クラス|学級)(?:名|コード)?|クラス(?:名|コード)?|学級(?:名)?|組(?:名)?|Class)$/i.test(key))matches.add(i);
    });
  }
  return matches.size===1?[...matches][0]:-1;
}
const checkDraftWithoutClass=validateBatchDraft;
validateBatchDraft=function(d){
  if(d.error)return d.error;
  if(d.mapping.classColumn===undefined)d.mapping.classColumn=classColumn(d.sheet,d.headerRow,d.mapping);
  const error=checkDraftWithoutClass(d);
  if(error)return error;
  const column=d.mapping.classColumn;
  if(column>=0&&(column>=d.sheet.maxCols||Object.entries(d.mapping).some(([key,index])=>
    key!=='classColumn'&&index===column&&(key==='name'||fieldsForDraft(d).some(([field])=>field===key)))))
    return 'クラスは氏名・偏差値と異なる列を指定してください。';
  for(const person of d.people)person.classLabel=column>=0?cleanClassLabel(d.sheet.rows[person.excelRow-1]?.[column]):'';
  return '';
};
function latestStudentClasses(){
  const dates=new Map(state.exams.map(e=>[e.id,e.date]));
  const latest=new Map();
  for(const score of state.scores){
    const label=cleanClassLabel(score.classLabel),date=dates.get(score.examId);
    if(!label||!/^\d{4}-\d{2}-\d{2}$/.test(date||''))continue;
    const entry=latest.get(score.studentId);
    if(!entry||date>entry.date)latest.set(score.studentId,{date,labels:new Set([label])});
    else if(date===entry.date)entry.labels.add(label);
  }
  return new Map([...latest].flatMap(([id,{labels}])=>labels.size===1?[[id,[...labels][0]]]:[]));
}
function classFilterMarkup(id,labels=latestStudentClasses()){
  return renderClassSelect(id,activeClassFilter(),state.students.map(s=>labels.get(s.id)));
}
function renderClassSelect(id,current,values,title='クラス'){
  const classes=[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja',{numeric:true}));
  return `<label class="student-inline-filter class-filter">${title}<select class="field" id="${id}">
    <option value="">すべて</option>
    ${classes.map(label=>`<option value="${escapeHTML('='+label)}" ${current==='='+label?'selected':''}>${escapeHTML(label)}</option>`).join('')}
    ${current.startsWith('=')&&!classes.includes(current.slice(1))?`<option value="${escapeHTML(current)}" selected>${escapeHTML(current.slice(1))}（該当なし）</option>`:''}
    ${current==='?'||values.some(label=>!label)?`<option value="?" ${current==='?'?'selected':''}>未確認</option>`:''}
  </select></label>`;
}
function classEligibleStudents(labels=latestStudentClasses()){
  const choice=activeClassFilter();
  return state.students.filter(s=>matchesClass(choice,labels.get(s.id)));
}
function visibleStudentRoster(labels=latestStudentClasses()){
  return classEligibleStudents(labels).filter(s=>norm(s.name).includes(norm(searchText)));
}
function bindClassFilters(){
  for(const id of ['studentClassFilter','reportClassFilter']){
    const el=$('#'+id);
    if(!el)continue;
    el.onchange=()=>{
      classFilters.set(activeWorkspace,el.value);
      selected.clear();
      reportIndex=0;
      render();
      $('#'+id)?.focus();
    };
  }
}
function classSupplementTarget(d,bundle,grade){
  const name=norm(d.meta.name),size=isKnownElementary(grade)?null:middleDraftSize(d);
  const found=bundle.exams.filter(e=>e.date===d.meta.date&&norm(e.name)===name&&
    (size===null||middleExamSize(e)===size));
  if(found.length!==1)throw Error('実施日・模試名・教科数が一致する登録済み模試を1件に絞れません。「詳細」で確認してください。');
  return found[0];
}
function classScoresMatch(existing,incoming){
  const common=['ja','ma','en','sc','so','total','two','three','threeFour','totalRaw'].filter(k=>existing[k]!=null&&incoming[k]!=null);
  return common.some(k=>['ja','ma','en','sc','so'].includes(k))&&common.every(k=>
    Number.isFinite(Number(existing[k]))&&Number.isFinite(Number(incoming[k]))&&Math.abs(Number(existing[k])-Number(incoming[k]))<=0.15);
}
function supplementStudentClasses(){
  const drafts=batchDrafts.filter(d=>d.selected);
  if(!drafts.length)return;
  const staged=new Map(),examsUpdated=new Set(),changedWorkspaces=new Set();
  let count=0;
  try{
    for(const d of drafts){
      try{
        const problem=validateBatchDraft(d);
        if(problem)throw Error(problem);
        const people=d.people.filter(p=>p.classLabel);
        if(!people.length)throw Error('クラスが読み取れません。「読み込む列」でクラスを指定してください。');
        const grade=validGrade(d.meta.grade);
        if(grade==='未分類')throw Error('学年を指定してください。');
        const id=wk(yearOfDate(d.meta.date),grade);
        if(!staged.has(id))staged.set(id,readWorkspace(id));
        const {data}=staged.get(id);
        const target=classSupplementTarget(d,data,grade);
        for(const person of people){
          const students=data.students.filter(s=>norm(s.name)===norm(person.name));
          if(students.length!==1)throw Error('氏名を一意に照合できません。');
          const rows=data.scores.filter(s=>s.studentId===students[0].id&&s.examId===target.id);
          if(rows.length!==1||!classScoresMatch(rows[0],person.scores))throw Error('既存の偏差値と照合できません。元のExcelか確認してください。');
          const record=rows[0],existing=cleanClassLabel(record.classLabel);
          if(existing&&existing!==person.classLabel)throw Error('登録済みのクラスと異なる値があるため、上書きせず中止しました。');
          if(!existing){record.classLabel=person.classLabel;count++;examsUpdated.add(id+'|'+target.id);changedWorkspaces.add(id);}
        }
      }catch(e){throw Error(d.file.name+'：'+e.message);}
    }
    if(!count)return toast('クラスは補完済みです。データは変更していません。');
    if(!confirm(examsUpdated.size+'回の模試・'+count+'件のクラスだけを補完します。点数・偏差値・保存済み成績表は変更しません。続行しますか？'))return;
    for(const [id,entry] of staged){
      if(localStorage.getItem(storageKey(id))!==entry.raw)throw Error('確認中に保存データが変更されたため、中止しました。もう一度お試しください。');
    }
    const oldMeta=localStorage.getItem(WORKSPACES_META_KEY),written=[];
    try{
      for(const id of changedWorkspaces){
        safeWriteWorkspace(id,staged.get(id).data);
        written.push(id);
      }
    }catch(e){
      let rolledBack=true;
      for(const id of written){
        try{localStorage.setItem(storageKey(id),staged.get(id).raw)}catch(_){rolledBack=false}
      }
      try{
        if(oldMeta===null)localStorage.removeItem(WORKSPACES_META_KEY);
        else localStorage.setItem(WORKSPACES_META_KEY,oldMeta);
      }catch(_){rolledBack=false}
      throw Error(rolledBack?'保存できなかったためクラス補完を取り消しました。':'保存に失敗し、完全には戻せませんでした。操作を止めてバックアップを確認してください。');
    }
    load();
    batchDrafts=[];
    goto('exams');
    toast(count+'件のクラスを補完しました。');
  }catch(e){toast(e.message,'error');}
}
