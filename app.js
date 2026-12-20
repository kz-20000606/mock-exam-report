'use strict';
/* No third-party scripts or network requests. All work stays inside this browser. */
const KEY='mock-exam-report-v1';
const SUBJECTS=[['total','5教科総合'],['ja','国語'],['ma','数学'],['en','英語'],['sc','理科'],['so','社会']];
const MIDDLE_THREE_FIELDS=[['three','3教科総合'],...SUBJECTS.filter(([key])=>['ja','ma','en'].includes(key))];
const middleExamSize=exam=>exam?.subjectCount===3?3:5;
const examFormatSuffix=exam=>middleExamSize(exam)===3?'（3教科）':'';
const middleDraftSize=d=>d.meta.subjectCount===3||d.meta.subjectCount===5?d.meta.subjectCount:
 (['sc','so'].some(key=>d.mapping?.[key]>=0)?5:null);
const middleDraftFields=d=>middleDraftSize(d)===3?MIDDLE_THREE_FIELDS:SUBJECTS;
const middleImportMapping=(mapping,size)=>Object.fromEntries(['name',...(size===3?MIDDLE_THREE_FIELDS:SUBJECTS).map(([key])=>key)].filter(key=>Object.hasOwn(mapping,key)).map(key=>[key,mapping[key]]));
const isKnownElementary=grade=>/^小[1-6]$/.test(String(grade||'').normalize('NFKC'));
function middleDisplayFields(rows){
 const scored=rows.filter(row=>row.score),present=scored.length?scored:rows;
 if(!present.some(row=>middleExamSize(row.exam)===3))return SUBJECTS;
 if(!present.some(row=>middleExamSize(row.exam)===5))return MIDDLE_THREE_FIELDS;
 return [SUBJECTS[0],MIDDLE_THREE_FIELDS[0],...SUBJECTS.slice(1)];
}
function totalSummary(rows){
 const hasThree=rows.some(row=>row.score&&middleExamSize(row.exam)===3);
 if(!hasThree){
   const valid=rows.filter(row=>row.score?.total!=null),last=valid.at(-1)?.score.total??null,previous=valid.at(-2)?.score.total??null;
   return {last,difference:last!=null&&previous!=null?last-previous:null,label:''};
 }
 const lastRow=rows.findLast(row=>row.score);
 const size=middleExamSize(lastRow?.exam),key=size===3?'three':'total';
 const last=lastRow?.score?.[key]??null;
 const previous=rows.slice(0,rows.indexOf(lastRow)).findLast(row=>row.score&&middleExamSize(row.exam)===size)?.score?.[key]??null;
 return {last,difference:last!=null&&previous!=null?last-previous:null,label:size+'教科'};
}
const COLORS={three:'#815caa',ja:'#d66c50',ma:'#2878b5',en:'#32936c',sc:'#9364b3',so:'#d6a02e',total:'#245a90'};
const state={students:[],exams:[],scores:[],comments:{},settings:{commentMode:false}};
let route='home',selected=new Set(),currentStudent=null,pendingFiles=[],pendingIndex=0,importDraft=null,reportIndex=0,searchText='',gradeFilter='all',sortBy='name';
const $=q=>document.querySelector(q), $$=q=>Array.from(document.querySelectorAll(q));
function escapeHTML(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function norm(s){return String(s??'').normalize('NFKC').replace(/[\s\u3000]+/g,'').toLowerCase();}
function num(x){if(x===null||x===undefined||String(x).trim()==='')return null;const n=Number(String(x).replace(/,/g,''));return Number.isFinite(n)?n:null;}
function fmt(n){return n==null?'—':Number(n).toFixed(1);}
function delta(n){return n==null?'—':(n>0?'+':'')+fmt(n);}
function makeId(){return crypto.randomUUID?crypto.randomUUID():'id'+Date.now().toString(36)+Math.random().toString(36).slice(2);}
function toast(message,type='notice'){const box=$('#alerts');box.innerHTML=`<div class="${type}" role="status">${escapeHTML(message)}</div>`;}
function save(){try{localStorage.setItem(KEY,JSON.stringify(state));return true}catch(e){toast('保存に失敗しました。設定画面からバックアップを取得し、空き容量を確認してください。','error');return false}}
function load(){try{const d=JSON.parse(localStorage.getItem(KEY)||'null');if(d && Array.isArray(d.students)&&Array.isArray(d.exams)&&Array.isArray(d.scores)){Object.assign(state,d);state.comments||={};state.settings||={commentMode:false};}}catch(e){toast('保存データを読み込めませんでした。バックアップから復元できます。','error')}}
function examSort(a,b){return (a.date||'').localeCompare(b.date||'')||a.name.localeCompare(b.name)}
function exams(){return [...state.exams].sort(examSort)}
function grades(){return [...new Set(state.students.map(s=>s.grade).filter(Boolean))].sort()}
function scoresOf(id,filterIds=null){const byId=new Map(state.scores.filter(s=>s.studentId===id).map(s=>[s.examId,s]));return exams().filter(e=>filterIds===null||filterIds.has(e.id)).map(e=>({exam:e,score:byId.get(e.id)||null}));}
function summary(stu){const rows=scoresOf(stu.id);return {...totalSummary(rows),count:rows.filter(x=>x.score!==null).length};}
function header(title,sub=''){ $('#viewTitle').textContent=title;$('#viewSub').textContent=sub;$$('.sidebar nav button').forEach(x=>x.classList.toggle('active',x.dataset.route===route));$('#currentYear').textContent=new Date().getFullYear()+'年度';}
function section(title,content,right=''){return `<section class="section"><div class="section-head"><h2>${title}</h2>${right}</div><div class="section-body">${content}</div></section>`}
function render(){const view=$('#appView');header(({home:'ホーム',students:'生徒一覧',exams:'模試データ',report:'成績表作成',settings:'設定・バックアップ',guide:'使い方',detail:'個人成績'})[route]||'ホーム',({home:'登録状況と主な操作',students:'検索・選択・成績確認',exams:'Excelの取り込みと登録済み模試',report:'A4横・1名1ページの一括PDF出力',settings:'ローカル保存とデータ管理',guide:'取り込み・成績表作成・分析のガイド',detail:'模試ごとの偏差値推移と成績'})[route]);view.innerHTML=({home:renderHome,students:renderStudents,exams:renderExams,report:renderReport,settings:renderSettings,guide:renderInAppGuide,detail:renderDetail})[route]();attachHandlers();}
function goto(r){route=r;$('#alerts').innerHTML='';render();window.scrollTo(0,0)}
function renderHome(){return `<div class="summary-grid"><div class="metric"><span class="caption">登録生徒数</span><strong>${state.students.length}<small>名</small></strong></div><div class="metric"><span class="caption">登録模試数</span><strong>${state.exams.length}<small>回</small></strong></div><div class="metric"><span class="caption">最新の模試</span><strong>${state.exams.length?escapeHTML(exams().at(-1).date.replaceAll('-','/')):'—'}</strong></div></div><div class="action-grid"><button class="action-box" data-action="import"><span><strong>模試データを取り込む</strong><small>Excelから新しい模試を登録する</small></span><b>→</b></button><button class="action-box" data-go="report"><span><strong>成績表を作成する</strong><small>生徒を選択してPDF用に印刷する</small></span><b>→</b></button></div>${section('登録済みの模試',state.exams.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>模試名</th><th>実施日</th><th>学年</th><th class="numeric">登録人数</th></tr></thead><tbody>${[...exams()].reverse().slice(0,12).map(e=>`<tr><td>${escapeHTML(e.name)+examFormatSuffix(e)}</td><td>${escapeHTML(e.date)}</td><td>${escapeHTML(e.grade||'—')}</td><td class="numeric">${state.scores.filter(s=>s.examId===e.id).length}名</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty"><h3>まだ模試が登録されていません</h3><p>最初にExcel形式の成績総覧を読み込んでください。</p><button class="btn primary" data-action="import">Excelファイルを選択</button></div>`)}`;}
function renderStudents(){const [currentYear,currentGrade]=activeWorkspace.split(':');const years=[...new Set([Number(currentYear),...workspaceIds().map(id=>Number(id.split(':')[0]))])].filter(Number.isFinite).sort((a,b)=>b-a);const classLabels=latestStudentClasses(),comparison=rosterExamView();let students=visibleStudentRoster(classLabels);const results=new Map(students.map(s=>[s.id,comparison.summaryFor(s)]));students.sort((a,b)=>{if(sortBy==='score'||sortBy==='score-desc'||sortBy==='score-asc'){const av=results.get(a.id).last,bv=results.get(b.id).last;if(av==null&&bv==null)return a.name.localeCompare(b.name,'ja');if(av==null)return 1;if(bv==null)return -1;return (sortBy==='score-asc'?av-bv:bv-av)||a.name.localeCompare(b.name,'ja')}return a.name.localeCompare(b.name,'ja')});return `<div class="section"><div class="section-head"><h2>登録生徒 ${state.students.length}名</h2><button class="btn primary" data-go="report" ${selected.size?'':'disabled'}>選択した生徒の成績表を作成（${selected.size}）</button></div><div class="section-body"><div class="controls spread" style="margin-bottom:14px"><div class="controls"><input id="studentSearch" class="field search" value="${escapeHTML(searchText)}" placeholder="生徒名を検索"><label class="student-inline-filter">年度<select class="field select" id="studentYearFilter" aria-label="生徒一覧の年度">${years.map(y=>`<option value="${y}" ${String(y)===currentYear?'selected':''}>${y}年度</option>`).join('')}</select></label><label class="student-inline-filter">学年<select class="field select" id="studentGradeFilter" aria-label="生徒一覧の学年">${['小1','小2','小3','小4','小5','小6','中1','中2','中3','未分類'].map(g=>`<option value="${g}" ${g===currentGrade?'selected':''}>${g}</option>`).join('')}</select></label>${classFilterMarkup('studentClassFilter',classLabels)}<select class="field select" id="studentSort"><option value="name" ${sortBy==='name'?'selected':''}>氏名順</option><option value="score-desc" ${sortBy==='score-desc'||sortBy==='score'?'selected':''}>偏差値：高い順</option><option value="score-asc" ${sortBy==='score-asc'?'selected':''}>偏差値：低い順</option></select></div><div class="controls"><button class="btn small" data-action="selectVisible">表示中を選択</button><button class="btn small" data-action="selectAll">${activeClassFilter()?'クラス全員を選択':'全員選択'}</button><button class="btn small" data-action="deselect">選択解除</button></div></div>${rosterExamMarkup(comparison)}<p class="muted tiny">${selected.size}名選択中　／　${students.length}名表示</p><div class="table-wrap"><table class="data-table"><thead><tr><th style="width:52px"><input type="checkbox" id="selectVisibleCheckbox" ${students.length&&students.every(s=>selected.has(s.id))?'checked':''}></th><th>氏名</th><th>学年</th><th>クラス</th><th class="numeric">受験回数（全模試）</th><th class="numeric">${comparison.average?'平均総合偏差値':'総合偏差値'}${comparison.size?'（'+comparison.size+'教科）':''}</th>${comparison.average?'<th class="numeric">集計回数</th>':`<th class="numeric" title="${comparison.previous?escapeHTML(rosterRoundLabel(comparison.previous)):'同じ模試の前回なし'}">前回差（同じ模試）</th>`}<th>操作</th></tr></thead><tbody>${students.map(s=>{const z=results.get(s.id);return `<tr><td><input class="student-check" type="checkbox" data-id="${s.id}" ${selected.has(s.id)?'checked':''}></td><td><button class="btn ghost" data-detail="${s.id}">${escapeHTML(s.name)}</button></td><td>${escapeHTML(s.grade||'—')}</td><td>${escapeHTML(classLabels.get(s.id)||'未確認')}</td><td class="numeric">${z.count}回</td><td class="numeric">${z.status?'<small class="muted">'+z.status+'</small>':fmt(z.last)}</td><td class="numeric">${comparison.average?`${z.included} / ${comparison.rounds.length}回`:`<span class="delta ${z.difference>0?'up':z.difference<0?'down':''}">${delta(z.difference)}</span>`}</td><td><button class="btn small" data-detail="${s.id}">成績を見る</button></td></tr>`}).join('')||'<tr><td colspan="8" class="muted">該当する生徒はいません。</td></tr>'}</tbody></table></div></div></div>`;}
function renderExams(){return `<div class="controls" style="margin-bottom:20px"><button class="btn primary" data-action="import">＋ Excelファイルを取り込む</button></div>${section('登録済みの模試',state.exams.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>模試名</th><th>実施日</th><th>学年</th><th class="numeric">登録人数</th><th>操作</th></tr></thead><tbody>${[...exams()].reverse().map(e=>`<tr><td>${escapeHTML(e.name)+examFormatSuffix(e)}</td><td>${escapeHTML(e.date)}</td><td>${escapeHTML(e.grade)}</td><td class="numeric">${state.scores.filter(s=>s.examId===e.id).length}</td><td><button class="btn small danger" data-deleteexam="${e.id}">削除</button></td></tr>`).join('')}</tbody></table></div>`:`<div class="empty"><h3>模試データがありません</h3><p>読み込むExcelはこのPC内でのみ解析します。</p><button class="btn primary" data-action="import">Excelを選択</button></div>`)}`;}
function renderSettings(){return `${section('バックアップ',`<p>成績データはこのブラウザのローカルストレージに保存されます。ブラウザデータの消去や故障に備え、定期的にバックアップしてください。</p><div class="controls"><button class="btn primary" data-action="backup">バックアップをダウンロード</button><button class="btn" data-action="restore">バックアップを復元</button></div><p class="footer-note">バックアップには氏名・偏差値・コメントが含まれます。取り扱いにご注意ください。</p>`)}${section('データ管理',`<p class="tiny muted">保存されている生徒 ${state.students.length}名／模試 ${state.exams.length}回／成績 ${state.scores.length}件</p><button class="btn danger" data-action="clear">すべての登録データを削除</button>`)}${section('安全性について',`<p class="tiny">Excelファイルと成績データを外部サーバーへアップロードする処理はありません。PDFはブラウザの印刷機能から保存してください。このアプリは外部ライブラリを使わず動作します。</p><p class="tiny">通常のブラウザストレージは端末・ブラウザ・アクセス元ごとに別々です。データを別環境へ移す場合はバックアップを使用してください。</p>`)}`;}
function latestScoreRow(s){return `<tr><td>${escapeHTML(s.exam.name)}</td><td>${escapeHTML(s.exam.date)}</td>${SUBJECTS.map(([k])=>`<td class="numeric">${s.score?.[k]==null?'—':fmt(s.score[k])}</td>`).join('')}</tr>`}
let studentExamDetailMarkup=()=>''; // Bound by score-points.js, which owns the detail score tables.
function renderDetail(){
 const stu=state.students.find(s=>s.id===currentStudent);
 if(!stu)return '<div class="empty">生徒が見つかりません。</div>';
 return `<div class="controls spread" style="margin-bottom:16px"><button class="btn" data-go="students">← 生徒一覧に戻る</button><button class="btn primary" data-detailreport="${escapeHTML(stu.id)}">この生徒の成績表を作成</button></div>
 ${studentExamDetailMarkup(stu)}
 ${section('講師コメント',`<div class="form-group"><label for="commentEditor">成績表に掲載するコメント</label><textarea class="field" id="commentEditor" placeholder="コメントを入力すると自動保存されます。">${escapeHTML(state.comments[stu.id]||'')}</textarea></div><span class="sheet-status">内容はブラウザ内に保存されます。</span>`)}`;
}
function renderReport(){const candidates=reportStudentCandidates(),list=reportSelection(candidates),excluded=candidates.length-list.length;if(reportIndex>=list.length)reportIndex=0;const stu=list[reportIndex];return `<div class="report-layout"><section class="section"><div class="section-head"><h2>出力設定</h2></div><div class="section-body"><div class="stat"><span>印刷対象</span><strong>${list.length}名</strong></div>${excluded&&reportExamIds().size?`<p id="reportExclusion" class="muted tiny" role="status">選択した模試${reportSubjectCustom()?'・掲載項目':''}に成績がない ${excluded}名を対象外にしています。</p>`:''}<div class="stat"><span>用紙</span><strong>A4横</strong></div><div class="stat"><span>偏差値表示</span><strong>選択した模試</strong></div><div class="stat"><span>PDFページ数</span><strong>${list.length}ページ</strong></div><div class="form-group" style="margin-top:20px"><label>対象生徒</label>${classFilterMarkup('reportClassFilter')}<div class="controls"><button class="btn small" data-go="students">生徒を選び直す</button><button class="btn small" data-action="reportAll">${activeClassFilter()?'クラス全員を対象にする':'全員を対象にする'}</button></div></div>${reportExamFilterMarkup()}${reportSubjectPicker()}<label class="switch"><input type="checkbox" id="includeComments" ${state.settings.commentMode?'checked':''}>コメント欄を表示</label><p class="footer-note">コメントは生徒ごとに成績詳細画面で編集できます。模試回数が多いときは数値表が小さくなる場合があります。</p><button class="btn primary" id="printButton" style="width:100%;margin-top:14px" ${!stu||!reportExamIds().size?'disabled':''}>PDF保存・印刷へ進む</button><p class="footer-note">印刷ダイアログの「送信先」で「PDFに保存」を選びます。データは外部送信されません。</p></div></section><div><div class="controls spread" style="margin-bottom:10px"><strong>プレビュー ${stu?escapeHTML(stu.name):''}</strong><div class="controls"><button class="btn small" id="reportPrev" ${reportIndex===0?'disabled':''}>← 前へ</button><span class="tiny">${stu?reportIndex+1:0} / ${list.length}</span><button class="btn small" id="reportNext" ${reportIndex>=list.length-1?'disabled':''}>次へ →</button></div></div><div class="paper-host">${stu?paperMarkup(stu):`<div class="empty">${!reportExamIds().size?'掲載する模試を選択してください。':reportSubjectsEmpty()?'掲載科目か総合偏差値を選択してください。':!candidates.length?'生徒が登録されていません。模試データを読み込んでください。':reportSubjectCustom()?'対象生徒に、選択した模試・掲載項目の成績がありません。':'対象生徒に、選択した模試の成績がありません。'}</div>`}</div></div></div>`;}
function chartMarkup(student,mode,reportFiltered=false){
 return middleChartFromRows(scoresOf(student.id,reportFiltered?reportExamIds():null),mode);
}
function middleChartFromRows(rows,mode,axisLabel){
 const isTotal=mode==='total';
 const fields=middleDisplayFields(rows);
 const series=fields.filter(([key])=>(key==='total'||key==='three')===isTotal);
 const title=!isTotal?'教科別偏差値の推移':series.length>1?'3教科・5教科の総合偏差値の推移':series[0][1]+'偏差値の推移';
 return `<div class="chart-box"><h3>${title}</h3>${svgChart(rows,series,axisLabel)}</div>`;
}
function svgChart(rows,series,axisLabel=(r,i)=>`第${r.exam.round||i+1}回`,layout={}){
 const isTotal=series.length>0&&series.every(([k,label])=>k==='total'||(k==='three'&&label==='3教科総合'));
 const vals=rows.flatMap(x=>series.map(([k])=>x.score?.[k]).filter(v=>v!=null));
 const [low,high]=layout.range||[Math.floor(Math.min(30,...vals)/10)*10,Math.ceil(Math.max(80,...vals)/10)*10];
 const w=layout.wide?960:isTotal?480:620,h=230,left=42,right=18,top=isTotal?36:15,bottom=62,pw=w-left-right,ph=h-top-bottom;
 const pad=isTotal?28:14;
 const pos=(i,len)=>left+(len<=1?pw/2:pad+i*(pw-2*pad)/(len-1));
 const yp=v=>top+(high-v)*ph/(high-low);
 const text=(x,y,t,anchor='middle',size=11)=>`<text x="${x}" y="${y}" font-size="${size}" fill="#697783" text-anchor="${anchor}">${escapeHTML(t)}</text>`;
 let contents='';
 for(let y=low;y<=high;y+=10){
   const cy=yp(y);
   contents+=`<line x1="${left}" y1="${cy}" x2="${w-right}" y2="${cy}" stroke="#e1e7ed" stroke-width="1"/>`+text(left-8,cy+3,y,'end',10);
 }
 const jump=Math.max(1,Math.ceil(rows.length/9));
 rows.forEach((r,i)=>{
   if(i%jump!==0&&i!==rows.length-1)return;
   contents+=text(pos(i,rows.length),h-43,axisLabel(r,i),'middle',10);
 });
 for(const [key] of series){
   let segment=[];
   function flush(){
     if(segment.length){contents+=`<polyline points="${segment.join(' ')}" fill="none" stroke="${COLORS[key]}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;segment=[]}
   }
   rows.forEach((r,i)=>{
     const v=r.score?.[key];
     if(v==null){flush();return;}
     const x=pos(i,rows.length),y=yp(v);
     segment.push(`${x},${y}`);
     contents+=`<circle cx="${x}" cy="${y}" r="3" fill="${COLORS[key]}"/>`;
   });
   flush();
 }
 if(isTotal){
   rows.forEach((r,i)=>{
     const key=series.find(([k])=>r.score?.[k]!=null)?.[0];
     if(!key)return;
     const v=r.score[key],label=fmt(v),estimatedWidth=label.length*7.3;
     const x=Math.max(left+estimatedWidth/2+3,Math.min(w-right-estimatedWidth/2-3,pos(i,rows.length)));
     const y=Math.max(16,yp(v)-12);
     contents+=`<text x="${x}" y="${y}" text-anchor="middle" font-size="12" font-weight="700" fill="${COLORS[key]}" stroke="#ffffff" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${label}</text>`;
   });
 }
 // Draw the legend inside the same SVG so print styles cannot separate it from the plot.
 const legendItemWidth=isTotal?105:90,legendWidth=series.length*legendItemWidth,legendStart=(w-legendWidth)/2;
 series.forEach(([key,label],i)=>{
   const x=legendStart+i*legendItemWidth,y=h-14;
   contents+=`<line x1="${x}" y1="${y-3}" x2="${x+22}" y2="${y-3}" stroke="${COLORS[key]}" stroke-width="3"/><circle cx="${x+11}" cy="${y-3}" r="3.2" fill="${COLORS[key]}"/><text x="${x+28}" y="${y}" font-size="12" fill="#596778">${escapeHTML(label)}</text>`;
 });
 if(!vals.length)contents+=text(w/2,h/2,'表示できる偏差値がありません');
 return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="偏差値推移グラフ（下部に色別凡例）">${contents}</svg>`;
}
function paperMarkup(stu){const series=scoresOf(stu.id,reportExamIds()),sum=totalSummary(series),latest=sum.last,d=sum.difference,period=series.length?`${series[0].exam.date} ～ ${series.at(-1).exam.date}`:'—',comment=state.comments[stu.id]||'';return `<article class="report-paper"><div class="paper-head"><div><h2>模試個人成績表</h2><p>氏名：${escapeHTML(stu.name)}　｜　学年：${escapeHTML(stu.grade||'—')}　｜　対象期間：${escapeHTML(period)}</p></div><div class="paper-kpi"><span>最新の${sum.label?sum.label+'総合':'総合偏差値'}<br><strong>${fmt(latest)}</strong></span><span>前回差<br><strong>${delta(d)}</strong></span></div></div><div class="chart-pair">${chartMarkup(stu,'subjects',true)}${chartMarkup(stu,'total',true)}</div><div><strong style="font-size:11px;display:block;margin-bottom:5px">偏差値一覧</strong><table class="paper-table"><thead><tr><th>実施日</th><th>模試</th>${SUBJECTS.map(([,l])=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${series.map(x=>`<tr><td>${escapeHTML(x.exam.date)}</td><td>${escapeHTML(x.exam.name)}</td>${SUBJECTS.map(([k])=>`<td>${fmt(x.score?.[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${state.settings.commentMode?`<div class="paper-comment"><strong>講師コメント</strong><div style="margin-top:3px">${escapeHTML(comment)||'　'}</div></div>`:''}<div class="footer-note">※ 偏差値は模試ごとの受験者集団に基づきます。異なる種類の模試を比較するときはご注意ください。</div></article>`;}
function attachHandlers(){if(route==='students')bindRosterExam();if(route==='students'||route==='report')bindClassFilters(); $$('[data-go]').forEach(el=>el.addEventListener('click',()=>goto(el.dataset.go)));$$('[data-action]').forEach(el=>el.addEventListener('click',()=>action(el.dataset.action)));$$('[data-detail]').forEach(el=>el.addEventListener('click',()=>{currentStudent=el.dataset.detail;goto('detail')}));$$('[data-detailreport]').forEach(el=>el.addEventListener('click',()=>{if(!classEligibleStudents().some(s=>s.id===el.dataset.detailreport))classFilters.delete(activeWorkspace);selected=new Set([el.dataset.detailreport]);reportIndex=0;goto('report')}));$$('[data-deleteexam]').forEach(el=>el.addEventListener('click',()=>deleteExam(el.dataset.deleteexam)));$$('.student-check').forEach(el=>el.addEventListener('change',()=>{el.checked?selected.add(el.dataset.id):selected.delete(el.dataset.id);render()}));if($('#studentSearch')){$('#studentSearch').addEventListener('input',e=>{const selStart=e.target.selectionStart;searchText=e.target.value;render();const box=$('#studentSearch');box.focus();box.setSelectionRange(selStart,selStart)})}if($('#studentSort'))$('#studentSort').addEventListener('change',e=>{sortBy=e.target.value;render()});if($('#studentYearFilter')&&$('#studentGradeFilter')){const changeStudentWorkspace=()=>switchWorkspace(wk($('#studentYearFilter').value,$('#studentGradeFilter').value));$('#studentYearFilter').addEventListener('change',changeStudentWorkspace);$('#studentGradeFilter').addEventListener('change',changeStudentWorkspace)};if($('#selectVisibleCheckbox'))$('#selectVisibleCheckbox').addEventListener('change',e=>{visibleStudentRoster().forEach(s=>e.target.checked?selected.add(s.id):selected.delete(s.id));render()});if($('#commentEditor'))$('#commentEditor').addEventListener('input',e=>{state.comments[currentStudent]=e.target.value;save()});if($('#includeComments'))$('#includeComments').addEventListener('change',e=>{state.settings.commentMode=e.target.checked;save();render()});if($('#reportPrev'))$('#reportPrev').addEventListener('click',()=>{reportIndex--;render()});if($('#reportNext'))$('#reportNext').addEventListener('click',()=>{reportIndex++;render()});if($('#printButton'))$('#printButton').addEventListener('click',printReports);}
function action(name){if(name==='import')$('#excelInput').click();if(name==='backup')backup();if(name==='restore')$('#backupInput').click();if(name==='clear')clearAll();if(name==='reportAll'){selected=new Set(classEligibleStudents().map(s=>s.id));reportIndex=0;render()}if(name==='selectAll'){selected=new Set(classEligibleStudents().map(s=>s.id));render()}if(name==='deselect'){selected.clear();render()}if(name==='selectVisible'){visibleStudentRoster().forEach(s=>selected.add(s.id));render()}}
function deleteExam(id){const x=state.exams.find(e=>e.id===id);if(!x||!confirm(`${x.name}（${x.date}）の成績を削除しますか？\n元に戻せません。`))return;state.exams=state.exams.filter(e=>e.id!==id);state.scores=state.scores.filter(s=>s.examId!==id);const used=new Set(state.scores.map(s=>s.studentId));state.students=state.students.filter(s=>used.has(s.id));selected=new Set([...selected].filter(id=>used.has(id)));save();toast('模試データを削除しました。');render()}
function backup(){const blob=new Blob([JSON.stringify({type:'mock-exam-report-backup',version:1,date:new Date().toISOString(),data:state},null,2)],{type:'application/json'});download(blob,`模試成績バックアップ_${new Date().toISOString().slice(0,10)}.json`)}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000)}
function clearAll(){if(!confirm('すべての生徒・成績・コメントを削除します。事前にバックアップを取得してください。続行しますか？'))return;if(prompt('削除する場合は「削除」と入力してください。')!=='削除')return;state.students=[];state.exams=[];state.scores=[];state.comments={};selected.clear();save();goto('home');toast('全データを削除しました。')}
function printReports(){const list=reportSelection();if(!list.length)return toast('印刷する生徒がいません。','error');if(!confirm(`${list.length}名分・${list.length}ページを印刷します。\n保存先に「PDFに保存」を選ぶとPDFファイルにできます。`))return;$('#printRoot').innerHTML=list.map(paperMarkup).join('');requestAnimationFrame(()=>setTimeout(()=>window.print(),250))}

/* Minimal XLSX reader. ZIP central directory + native DeflateRaw decompressor. */
async function unzipEntries(arrayBuffer){const buf=new Uint8Array(arrayBuffer),view=new DataView(arrayBuffer);let end=-1;for(let i=buf.length-22;i>=Math.max(0,buf.length-65558);i--){if(view.getUint32(i,true)===0x06054b50){end=i;break}}if(end<0)throw Error('ExcelファイルのZIP構造を認識できません。');let offset=view.getUint32(end+16,true),count=view.getUint16(end+10,true);const entries={};for(let n=0;n<count;n++){if(view.getUint32(offset,true)!==0x02014b50)throw Error('Excel内のファイル一覧が壊れています。');const method=view.getUint16(offset+10,true),size=view.getUint32(offset+20,true),namelen=view.getUint16(offset+28,true),extra=view.getUint16(offset+30,true),comment=view.getUint16(offset+32,true),local=view.getUint32(offset+42,true),filename=new TextDecoder().decode(buf.slice(offset+46,offset+46+namelen));offset+=46+namelen+extra+comment;if(filename.endsWith('/'))continue;const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);entries[filename]=async()=>{const bytes=buf.slice(start,start+size);if(method===0)return bytes;if(method===8){try{const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));return new Uint8Array(await new Response(stream).arrayBuffer())}catch(e){throw Error('このブラウザではExcelの展開に対応していません。最新のChromeまたはEdgeをお使いください。')}}throw Error('対応していないExcel圧縮形式です。')}}return entries}
const parseXML=bytes=>{const xml=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'application/xml');if(xml.querySelector('parsererror'))throw Error('ExcelのXMLを解析できません。');return xml};
function findTags(root,name){return Array.from(root.getElementsByTagName(name))}
function colIndex(ref){const letters=String(ref).match(/^[A-Z]+/i)?.[0]||'';let n=0;for(const c of letters.toUpperCase())n=n*26+c.charCodeAt(0)-64;return n-1}
function colName(n){let result='';for(n++;n>0;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;return result}
async function readXlsx(file){const z=await unzipEntries(await file.arrayBuffer());if(!z['xl/workbook.xml'])throw Error('有効な.xlsxではありません。');let shared=[];if(z['xl/sharedStrings.xml']){const xml=parseXML(await z['xl/sharedStrings.xml']());shared=findTags(xml,'si').map(si=>findTags(si,'t').map(t=>t.textContent).join(''))}const sheetNames=Object.keys(z).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a,b)=>Number(/sheet(\d+)\.xml$/.exec(String(a??''))?.[1]||0)-Number(/sheet(\d+)\.xml$/.exec(String(b??''))?.[1]||0));if(!sheetNames.length)throw Error('成績のワークシートが見つかりません。');let candidate=null;for(const name of sheetNames){const xml=parseXML(await z[name]()),rows=[];for(const row of findTags(xml,'row')){for(const c of findTags(row,'c')){const ref=c.getAttribute('r');if(!ref)continue;const ri=Number(/\d+/.exec(String(ref))?.[0]||0)-1,ci=colIndex(ref);if(ri<0||ri>20000||ci<0||ci>500)continue;const type=c.getAttribute('t'),v=findTags(c,'v')[0],is=findTags(c,'is')[0];let value=type==='inlineStr'?(is?findTags(is,'t').map(x=>x.textContent).join(''):''):v?.textContent??null;if(type==='s')value=shared[Number(value)]??'';if(type==='n'||(!type&&value!==null&&value!==''))value=Number.isFinite(Number(value))?Number(value):value;if(!rows[ri])rows[ri]=[];rows[ri][ci]=value;}}const maxCols=rows.reduce((a,r)=>Math.max(a,r?.length||0),0);const top=rows.slice(0,Math.min(18,rows.length)).flatMap(r=>r||[]).map(v=>String(v??''));const points=top.filter(t=>/氏名|偏差値|総合/.test(t)).length;const result={rows,maxCols,sheetName:name,points};if(!candidate||result.points>candidate.points)candidate=result;}return candidate}
const CLEAN=v=>String(v??'').normalize('NFKC').replace(/[\s\u3000]+/g,'').toLowerCase();
const middleGroupKey=label=>{
 if(/^(?:3(?:教科|科目|科)(?:総合|計|合計)?|英数国(?:総合|計|合計))$/.test(label))return 'three';
 if(/^(?:5(?:教科|科目|科)(?:総合|計|合計)?)$/.test(label))return 'total';
 if(label==='総合')return 'generic';
 const subjects={国語:'ja',数学:'ma',英語:'en',理科:'sc',社会:'so'};
 return Object.hasOwn(subjects,label)?subjects[label]:undefined;
};
function guessMapping(rows,maxCols){
 const limit=Math.min(20,rows.length);let best=null;
 for(let r=0;r<limit;r++){
   const row=rows[r]||[],next=rows[r+1]||[],positions=[];
   const inline={};
   let name=-1;
   for(let c=0;c<maxCols;c++){
     const label=CLEAN(row[c]);
     if(['氏名','名前','生徒氏名'].includes(label))name=c;
     if(label.endsWith('偏差値')){
       const key=middleGroupKey(label.slice(0,-3));
       if(key)inline[key]=c;
     }else{
       const key=middleGroupKey(label);
       if(key)positions.push({c,key});
     }
   }
   const add=(matched,headerRow)=>{
     if(!Object.keys(matched).length)return;
     const normalized={...matched};
     if(normalized.generic!=null){
       if(normalized.total==null)normalized.total=normalized.generic;
       if(normalized.three==null)normalized.three=normalized.generic;
       delete normalized.generic;
     }
     const score=10*new Set(Object.values(normalized)).size+(name>=0?6:0);
     if(!best||score>best.score)best={score,headerRow,mapping:{name,...normalized}};
   };
   add(inline,r);
   const found={};
   for(let i=0;i<positions.length;i++){
     const {c,key}=positions[i],end=positions[i+1]?.c??maxCols;
     for(let j=c;j<Math.min(end,c+8,maxCols);j++){
       if(CLEAN(next[j]).includes('偏差値')){found[key]=j;break;}
     }
   }
   add(found,r);
 }
 return best||{headerRow:Math.min(3,rows.length-1),mapping:{name:-1},score:0};
}
function labeledExamName(rows){
 const heads=rows.slice(0,32);
 const key=/^(?:模試名|テスト名|試験名|検査名|模擬試験名)[\s　]*[:：]?[\s　]*$/;
 const inline=/^(?:模試名|テスト名|試験名|検査名|模擬試験名)[\s　]*[:：][\s　]*(.+)$/;
 const good=v=>v.length>=2&&v.length<=70&&!/^(?:偏差値|順位|得点|実施日|学年|氏名|名前|結果|科目|受験番号|生徒番号)$/.test(v);
 for(const row of heads){
   const cells=(row||[]).slice(0,30).map(v=>typeof v==='string'?v.trim():'');
   for(let i=0;i<cells.length;i++){
     const cell=String(cells[i]??'');const inlineMatch=inline.exec(cell);
     if(inlineMatch&&good(inlineMatch[1].trim()))return inlineMatch[1].trim();
     if(key.test(cell)){
       const candidate=cells.slice(i+1).find(v=>typeof v==='string'&&v&&good(v));
       if(candidate)return candidate;
     }
   }
 }
 return '';
}
function parseMeta(rows,filename){const headline=rows.slice(0,36).flatMap(r=>(r||[]).slice(0,25)).filter(x=>typeof x==='string').join('　');let date='';const ja=headline.match(/(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/);const iso=headline.match(/(20\d{2})[-\/](\d{1,2})[-\/](\d{1,2})/);const m=ja||iso;if(m)date=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;const rm=headline.match(/第\s*(\d+)\s*回/),gm=headline.match(/中\s*([123１２３])/),nm=headline.match(/(進研\s*S\s*テスト|[^\s　（）()]{2,16}テスト|[^\s　（）()]{2,16}模試)/);const grade=gm?'中'+gm[1].normalize('NFKC'):'';return {date:date||new Date().toISOString().slice(0,10),round:rm?Number(rm[1]):null,grade,name:(labeledExamName(rows)|| (nm?nm[1].replace(/\s/g,''):'模試名を確認してください')).replace(/第\s*\d+\s*回/g,'').trim()+(rm?` 第${rm[1]}回`:'')};}
function previewRows(rows,mapping,headerRow){const result=[];for(let r=headerRow+1;r<rows.length;r++){const row=rows[r]||[],name=String(row[mapping.name]??'').trim();if(!name||name==='氏名'||name==='合計'||name==='平均')continue;const scores={},fields=Object.hasOwn(mapping,'three')?[...SUBJECTS,MIDDLE_THREE_FIELDS[0]]:SUBJECTS;
for(const [k] of fields)scores[k]=mapping[k]===undefined||mapping[k]<0?null:num(row[mapping[k]]);
if(fields.every(([k])=>scores[k]===null))continue;result.push({name,scores,excelRow:r+1});}return result}
/* Batch Excel import: inspect all files before committing anything. */
let batchDrafts=[];
let batchActive=0;
let batchBusy=false;
function validateBatchDraft(d){
  if(d.error)return d.error;
  const size=middleDraftSize(d);
  if(!size)return '詳細で「3教科（英数国）」か「5教科」を確認してください。';
  const fields=middleDraftFields(d),mapping=middleImportMapping(d.mapping,size);
  const required=['name',...fields.filter(([k])=>k!=='three').map(([k])=>k)];
  const missing=required.filter(k=>mapping[k]==null||mapping[k]<0);
  if(missing.length)return '列の指定が不足しています：'+missing.map(k=>k==='name'?'氏名':fields.find(s=>s[0]===k)[1]).join('、');
  const indices=Object.values(mapping).filter(v=>v>=0);
  if(new Set(indices).size!==indices.length)return '複数の項目に同じ列が指定されています。';
  d.people=previewRows(d.sheet.rows,mapping,d.headerRow);
  if(!d.people.length)return '生徒の成績が見つかりません。';
  if(!d.meta.name?.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(d.meta.date))return '模試名と実施日を確認してください。';
  if(d.meta.name.includes('模試名を確認してください'))return 'Excelから模試名を判別できません。詳細で正しい模試名を入力してください。';
  const names=new Set();
  for(const p of d.people){const key=norm(p.name);if(names.has(key))return '同じファイル内に同名の生徒がいます：'+p.name;names.add(key);}
  return '';
}
async function startImport(files){
  if(batchBusy)return;
  batchBusy=true;batchDrafts=[];batchActive=0;route='exams';
  header('Excelの一括取り込み','選択したファイルをすべて解析しています');
  $('#appView').innerHTML='<section class="section"><div class="section-body"><h2>複数のExcelを読み取り中…</h2><p id="batchProgress" class="muted">ファイルを確認しています。</p></div></section>';
  for(let i=0;i<files.length;i++){
    const file=files[i];
    if($('#batchProgress'))$('#batchProgress').textContent=`${i+1} / ${files.length}：${file.name}`;
    let stage='Excelファイルの展開';
    try{
      const sheet=await readXlsx(file);
      if(!sheet||!Array.isArray(sheet.rows))throw Error('成績のワークシートが見つかりません。');
      stage='成績列の判定';
      const info=guessMapping(sheet.rows,sheet.maxCols);
      if(!info||!info.mapping)throw Error('成績列を判定できません。');
      stage='模試情報の判定';
      const meta=parseMeta(sheet.rows,file.name);
      stage='生徒データの確認';
      const d={file,sheet,meta,headerRow:info.headerRow,mapping:info.mapping,selected:true,error:''};
      d.problem=validateBatchDraft(d);batchDrafts.push(d);
    }catch(e){
      console.error('Excel取り込みのエラー：'+stage,e);
      const detail=String(e?.message||e||'不明なエラー');
      const message=stage+'で失敗：'+detail;
      batchDrafts.push({file,error:message,selected:false,problem:message});
    }
  }
  batchBusy=false;
  renderBatchImport();
}
function renderBatchImport(){
  route='exams';header('Excelの一括取り込み','全ファイルを確認後、一度に登録できます');
  const d=batchDrafts[batchActive];
  const selected=batchDrafts.filter(x=>x.selected),valid=selected.filter(x=>!x.problem);
  const options=d&&!d.error?Array.from({length:d.sheet.maxCols},(_,i)=>`<option value="${i}">${colName(i)}列　${escapeHTML(String(d.sheet.rows[d.headerRow]?.[i]??d.sheet.rows[d.headerRow+1]?.[i]??'').slice(0,18))}</option>`).join(''):'';
  $('#appView').innerHTML=`
    <div class="stepbar"><span class="done">✓ ファイル選択</span><span class="now">② ${batchDrafts.length}ファイルの一括確認</span><span>③ 一括登録</span></div>
    ${section('読み込み対象',`<p class="muted tiny">チェックしたファイルだけ登録します。項目が認識できなかった場合は、下部で列を修正してください。</p>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>登録</th><th>ファイル名</th><th>模試名・実施日</th><th class="numeric">人数</th><th>読み取り結果</th><th>確認</th></tr></thead><tbody>
      ${batchDrafts.map((x,i)=>`<tr style="${i===batchActive?'background:#edf4fb':''}"><td><input type="checkbox" class="batch-select" data-index="${i}" ${x.selected?'checked':''} ${x.error?'disabled':''}></td><td>${escapeHTML(x.file.name)}</td><td>${x.error?'—':escapeHTML(x.meta.name)+' / '+escapeHTML(x.meta.date)+(isKnownElementary(x.meta.grade)?'':'<br><small>'+ (middleDraftSize(x)?middleDraftSize(x)+'教科':'教科数：要確認')+'</small>')}</td><td class="numeric">${x.people?.length??'—'}</td><td style="color:${x.problem?'#b74f3d':'#347354'}">${x.problem?'要確認：'+escapeHTML(x.problem):'✓ 読み取りOK'}</td><td><button class="btn small batch-open" data-index="${i}">${i===batchActive?'確認中':'詳細'}</button></td></tr>`).join('')}
      </tbody></table></div>`)}
    ${d?section('選択中のファイル：'+escapeHTML(d.file.name),d.error?`<div class="error">${escapeHTML(d.error)}</div>`:
      `<div class="two-cols"><div><div class="form-group"><label for="metaName">模試名</label><input id="metaName" class="field" value="${escapeHTML(d.meta.name)}"></div><div class="form-group"><label for="metaDate">実施日</label><input id="metaDate" type="date" class="field" value="${escapeHTML(d.meta.date)}"></div><div class="form-group"><label for="metaGrade">学年</label><input id="metaGrade" class="field" value="${escapeHTML(d.meta.grade)}"></div>${isKnownElementary(d.meta.grade)?'':`<div class="form-group"><label for="metaSubjectCount">教科数</label><select id="metaSubjectCount" class="field"><option value="" ${!middleDraftSize(d)?'selected':''}>選択してください</option><option value="3" ${middleDraftSize(d)===3?'selected':''}>3教科（英数国）</option><option value="5" ${middleDraftSize(d)===5?'selected':''}>5教科</option></select><small class="muted">3教科総合の偏差値がなければ、総合の列は未指定のままで登録できます。</small></div>`}</div><div class="notice"><strong>見出しから自動判定</strong><p>列の位置が変わっていても、見出しにある教科名と「偏差値」の組み合わせから判定します。</p><p>間違いがあれば下の列選択を変更してください。</p></div></div>
      <h3 style="font-size:15px;margin:18px 0 8px">読み込む列</h3><div class="mapping-grid">${[['name','生徒氏名'],['classColumn','クラス（任意）'],...fieldsForDraft(d)].map(([k,label])=>`<div class="mapping-row"><span>${label}</span><select class="field batch-map" data-key="${k}"><option value="-1">未指定</option>${options}</select></div>`).join('')}</div>
      <div style="margin-top:14px"><strong>先頭5名の確認</strong><div class="table-wrap"><table class="data-table"><thead><tr><th>氏名</th><th>クラス</th>${fieldsForDraft(d).map(([,l])=>`<th class="numeric">${l}</th>`).join('')}</tr></thead><tbody>${(d.people||[]).slice(0,5).map(p=>`<tr><td>${escapeHTML(p.name)}</td><td>${escapeHTML(p.classLabel||'—')}</td>${fieldsForDraft(d).map(([k])=>`<td class="numeric">${fmt(p.scores[k])}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="9">列を確認してください。</td></tr>'}</tbody></table></div></div>
      <div class="controls" style="margin-top:12px"><button class="btn" id="batchRefresh">このファイルの内容を確認</button></div>`):''}
    <div class="controls spread" style="margin:20px 0"><button class="btn" id="batchCancel">キャンセル</button><div class="controls"><span class="muted">選択：${selected.length}件 / 登録可能：${valid.length}件</span><button class="btn" id="batchClassSupplement" ${!selected.length||selected.some(x=>x.problem||!x.people?.some(p=>p.classLabel))?'disabled':''}>登録済み模試のクラスだけ補完</button><button class="btn primary" id="batchCommit" ${!selected.length||selected.some(x=>x.problem)?'disabled':''}>選択した${selected.length}ファイルを一括登録</button></div></div>
  `;
  $$('.batch-open').forEach(el=>el.addEventListener('click',()=>{batchActive=Number(el.dataset.index);renderBatchImport()}));
  $$('.batch-select').forEach(el=>el.addEventListener('change',()=>{batchDrafts[Number(el.dataset.index)].selected=el.checked;renderBatchImport()}));
  if(d&&!d.error){
    $$('.batch-map').forEach(el=>{el.value=String(d.mapping[el.dataset.key]??-1);el.addEventListener('change',()=>{d.mapping[el.dataset.key]=Number(el.value);d.problem=validateBatchDraft(d);renderBatchImport()})});
    for(const [id,key] of [['metaName','name'],['metaDate','date'],['metaGrade','grade']])$('#'+id).addEventListener('change',e=>{d.meta[key]=e.target.value;d.problem=validateBatchDraft(d);renderBatchImport()});
    $('#metaSubjectCount')?.addEventListener('change',e=>{
      d.meta.subjectCount=Number(e.target.value)||undefined;d.problem=validateBatchDraft(d);renderBatchImport();
    });
    $('#batchRefresh').addEventListener('click',()=>{d.problem=validateBatchDraft(d);renderBatchImport()});
  }
  $('#batchCancel').addEventListener('click',()=>{batchDrafts=[];goto('exams')});
  $('#batchCommit').addEventListener('click',commitBatchImport);
  $('#batchClassSupplement').addEventListener('click',supplementStudentClasses);
}
function commitBatchImport(){
  const drafts=batchDrafts.filter(d=>d.selected);
  if(!drafts.length)return toast('登録するファイルを選んでください。','error');
  for(const d of drafts){d.problem=validateBatchDraft(d);if(d.problem){batchActive=batchDrafts.indexOf(d);renderBatchImport();return toast('登録前にファイルを確認してください：'+d.file.name,'error')}}
  const stagedStudents=state.students.map(s=>({...s})),stagedExams=state.exams.map(e=>({...e})),stagedScores=state.scores.map(s=>({...s}));
  let newCount=0,recordCount=0;
  for(const d of drafts){
    const meta=d.meta;
    if(stagedExams.some(e=>e.name===meta.name&&e.date===meta.date&&e.grade===meta.grade)){
      batchActive=batchDrafts.indexOf(d);renderBatchImport();return toast('登録済み、または選択ファイル間で模試が重複しています：'+meta.name+' '+meta.date,'error');
    }
    const exam={id:makeId(),name:meta.name,date:meta.date,grade:meta.grade,round:meta.round};stagedExams.push(exam);
    for(const p of d.people){
      const matches=stagedStudents.filter(s=>norm(s.name)===norm(p.name)&&(!s.grade||!meta.grade||s.grade===meta.grade));
      if(matches.length>1){batchActive=batchDrafts.indexOf(d);renderBatchImport();return toast('同姓同名の生徒を一意に判別できません：'+p.name,'error')}
      let stu=matches[0];
      if(!stu){stu={id:makeId(),name:p.name,grade:meta.grade};stagedStudents.push(stu);newCount++}
      stagedScores.push({studentId:stu.id,examId:exam.id,...p.scores});recordCount++;
    }
  }
  if(!confirm(`${drafts.length}ファイルをまとめて登録します。\n成績：${recordCount}件、新規生徒：${newCount}名。\n氏名の一致やデータの内容を確認しましたか？`))return;
  const original={students:state.students,exams:state.exams,scores:state.scores};
  state.students=stagedStudents;state.exams=stagedExams;state.scores=stagedScores;
  if(!save()){Object.assign(state,original);return}
  batchDrafts=[];goto('exams');toast(`${drafts.length}ファイル・${recordCount}件の成績を一括登録しました。`);
}
$('#excelInput').addEventListener('change',e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)startImport(files)});
$('#backupInput').addEventListener('change',async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;try{const parsed=JSON.parse(await f.text());if(parsed.type!=='mock-exam-report-backup'||!Array.isArray(parsed.data?.students)||!Array.isArray(parsed.data?.scores)||!Array.isArray(parsed.data?.exams))throw Error('バックアップの形式が正しくありません。');if(!confirm('現在の登録データをバックアップの内容で置き換えます。よろしいですか？'))return;Object.assign(state,parsed.data);state.comments||={};state.settings||={commentMode:false};selected.clear();if(save()){goto('home');toast('バックアップを復元しました。')}}catch(err){toast('復元できませんでした：'+err.message,'error')}});
$$('.sidebar nav button').forEach(el=>el.addEventListener('click',()=>{if(batchDrafts.length&&!confirm('Excelの一括取り込みを中断しますか？'))return;batchDrafts=[];goto(el.dataset.route)}));
window.addEventListener('afterprint',()=>{$('#printRoot').innerHTML=''});
load();render();