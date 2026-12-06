'use strict';
/* Read-only local exam trend analysis. All comparisons use saved deviation values
 * from the active year/grade, never grade students by a single score level. */
(() => {
  const SETTINGS_KEY='mock-exam-analysis-thresholds-v1';
  const defaults=Object.freeze({up:5,rapidUp:8,down:5,rapidDown:8,sustained:5,swing:12,trendUp:1,trendDown:1});
  const settingLabels=[
    ['up','直近上昇'],['rapidUp','直近大幅上昇'],
    ['down','直近下降'],['rapidDown','直近急落'],
    ['sustained','継続上昇・下降（合計）'],['swing','乱高下（最大・最小差）'],
    ['trendUp','長期上昇の傾き（1回あたり）'],['trendDown','長期下降の傾き（1回あたり）']
  ];
  function loadThresholds(){
    try{
      const saved=JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null');
      if(!saved||typeof saved!=='object'||Array.isArray(saved))return {...defaults};
      const values={...defaults};
      for(const key of Object.keys(defaults)){
        const number=Number(saved[key]);
        if(saved[key]!==null&&saved[key]!==undefined&&Number.isFinite(number)&&number>0&&number<=50)
          values[key]=number;
      }
      if(values.rapidUp<values.up)values.rapidUp=values.up;
      if(values.rapidDown<values.down)values.rapidDown=values.down;
      return values;
    }catch(_){return {...defaults};}
  }
  let thresholds=loadThresholds(),settingsOpen=false;
  let subject=null,series=null,category='all',selectedId=null,query='',sort='auto';
  let analysisMode='all';
  const labels={
    rapidDown:'直近急落',down:'直近下降',sustainedDown:'継続下降',
    rapidUp:'直近大幅上昇',up:'直近上昇',sustainedUp:'継続上昇',
    unstable:'変動が大きい',longUp:'長期上昇傾向',longDown:'長期下降傾向'
  };
  const categories=[
    ['all','すべて'],['rapidDown','直近急落'],['down','直近下降'],
    ['sustainedDown','継続下降'],['rapidUp','直近大幅上昇'],
    ['up','直近上昇'],['sustainedUp','継続上昇'],['longUp','長期上昇傾向'],['longDown','長期下降傾向'],['unstable','乱高下']
  ];
  const fmtDiff=n=>n==null?'—':(n>0?'+':'')+Number(n).toFixed(1);
  const nameOf=e=>String(e?.name||'').normalize('NFKC')
    .replace(/第\s*\d+\s*回/g,'').replace(/\(?\d{4}[-\/年]\d{1,2}.*?\)?/g,'')
    .replace(/[\s　_＿\-‐－]+/g,'').trim()||'名称未設定';
  function showNameOf(key){
    if(!key)return '';
    const [name,size]=JSON.parse(key);
    return name+(size===3?'（3教科）':'');
  }
  function compatibleFields(){
    if(isElementaryGrade(activeWorkspace.split(':')[1]))return ELEMENTARY_FIELDS;
    const group=groups().find(([key])=>key===series)?.[1];
    return group?.[0]?.subjectCount===3?MIDDLE_THREE_FIELDS:SUBJECTS;
  }
  function groups(){
    const map=new Map();
    for(const exam of exams()){
      const key=JSON.stringify([nameOf(exam),middleExamSize(exam)]);
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(exam);
    }
    return [...map.entries()].sort((a,b)=>
      String(b[1].at(-1)?.date||'').localeCompare(String(a[1].at(-1)?.date||'')));
  }
  function ensureSelected(){
    const matches=groups();
    if(!matches.some(([key])=>key===series))series=matches[0]?.[0]||'';
    const fields=compatibleFields();
    if(!fields.some(([key])=>key===subject))subject=fields[0]?.[0]||'total';
  }
  function scoreNumber(row,key){
    const value=row?.score?.[key];
    return value===null||value===undefined||!Number.isFinite(Number(value))?null:Number(value);
  }
  // Fit up to five most recent exam rounds. Missing rounds keep their original
  // x coordinates; at least 3 comparable results including the latest are needed.
  function recentTrend(values,subjectCounts){
    const sample=values.slice(-5);
    const counts=subjectCounts?.slice(-5)||null;
    if(sample.length<3||sample.at(-1)==null)return null;
    const points=sample.flatMap((value,i)=>value==null?[]:[{x:i,y:value,n:counts?.[i]}]);
    if(points.length<3)return null;
    if(counts&&(points.some(p=>p.n<2)||points.some(p=>p.n!==points[0].n)))return null;
    const meanX=points.reduce((sum,p)=>sum+p.x,0)/points.length;
    const meanY=points.reduce((sum,p)=>sum+p.y,0)/points.length;
    const covariance=points.reduce((sum,p)=>sum+(p.x-meanX)*(p.y-meanY),0);
    const variance=points.reduce((sum,p)=>sum+(p.x-meanX)**2,0);
    if(!variance)return null;
    const slope=covariance/variance;
    return {slope,intercept:meanY-slope*meanX,rounds:sample.length,count:points.length,points};
  }
  function analyzeSeries(student,key,group,seriesName){
    const all=scoresOf(student.id,new Set(group.map(e=>e.id)));
    // Only a consecutive pair of exam rounds counts as a 'recent change'.
    const values=all.map(row=>scoreNumber(row,key));
    const latest=values.at(-1)??null,previous=values.at(-2)??null;
    const subjectCounts=key==='total'&&isElementaryGrade(activeWorkspace.split(':')[1])
      ?all.map(r=>['ja','ma','sc','so'].filter(k=>scoreNumber(r,k)!=null).length):null;
    const comparable=(i,j)=>!subjectCounts||(subjectCounts[i]>=2&&subjectCounts[i]===subjectCounts[j]);
    const recent=latest!=null&&previous!=null&&comparable(values.length-2,values.length-1)?latest-previous:null;
    const available=values.filter(v=>v!=null);
    const trend=recentTrend(values,subjectCounts);
    const flags=[],reasons=[];
    const add=(flag,text)=>{flags.push(flag);reasons.push(text)};
    const recentReason=recent==null?'':('前回 '+previous.toFixed(1)+' → 今回 '+latest.toFixed(1)+'（'+fmtDiff(recent)+'）');
    if(recent!=null){
      if(recent<=-thresholds.rapidDown)add('rapidDown','直近急落：'+recentReason);
      if(recent<=-thresholds.down)add('down','直近下降：'+recentReason);
      if(recent>=thresholds.rapidUp)add('rapidUp','直近大幅上昇：'+recentReason);
      if(recent>=thresholds.up)add('up','直近上昇：'+recentReason);
    }
    // Sustained: last three rounds move in the same direction, with a
    // matching regression slope over the recent five rounds.
    if(trend?.slope>=thresholds.trendUp)
      add('longUp','直近'+trend.rounds+'回の近似直線の傾き +'+trend.slope.toFixed(2)+'／回');
    if(trend?.slope<=-thresholds.trendDown)
      add('longDown','直近'+trend.rounds+'回の近似直線の傾き '+trend.slope.toFixed(2)+'／回');
    const last4=values.slice(-4);
    const last3=values.slice(-3);
    const last3Compatible=!subjectCounts||subjectCounts.slice(-3).every(n=>n>=2&&n===subjectCounts.at(-1));
    if(last3.length===3&&last3.every(v=>v!=null)&&last3Compatible){
      const steps=last3.slice(1).map((v,i)=>v-last3[i]);
      const total=last3[2]-last3[0];
      if(steps.every(x=>x<0)&&total<=-thresholds.sustained&&trend?.slope<0)
        add('sustainedDown','直近3回の模試で連続下降：'+fmtDiff(total)+'（'+last3[0].toFixed(1)+' → '+last3[2].toFixed(1)+'）');
      if(steps.every(x=>x>0)&&total>=thresholds.sustained&&trend?.slope>0)
        add('sustainedUp','直近3回の模試で連続上昇：'+fmtDiff(total)+'（'+last3[0].toFixed(1)+' → '+last3[2].toFixed(1)+'）');
    }
    if(last4.length===4&&last4.every(v=>v!=null)&&
      (!subjectCounts||subjectCounts.slice(-4).every(n=>n>=2&&n===subjectCounts.at(-1)))){
      const span=Math.max(...last4)-Math.min(...last4);
      const steps=last4.slice(1).map((v,i)=>v-last4[i]);
      const changedDirection=steps.some(v=>v>0)&&steps.some(v=>v<0);
      if(span>=thresholds.swing&&changedDirection)add('unstable','上昇と下降を繰り返し、直近4回の最大・最小差 '+span.toFixed(1));
    }
    return {student,series:seriesName,all,values,latest,previous,recent,flags,reasons,
      hasData:available.length>=2,available:available.length,trend};
  }
  const isUpFlag=k=>['up','rapidUp','sustainedUp','longUp'].includes(k);
  const isDownFlag=k=>['down','rapidDown','sustainedDown','longDown'].includes(k);
  function matchesAnalysis(row){
    if(category==='upGroup')return row.flags.some(isUpFlag);
    if(category==='downGroup')return row.flags.some(isDownFlag);
    return category==='all'||row.flags.includes(category);
  }
  function entries(){
    ensureSelected();
    const selectedGroup=groups().find(([key])=>key===series);
    if(!selectedGroup)return [];
    const choice=analysisClassChoice(),labels=choice?latestStudentClasses():null;
    return state.students.filter(stu=>matchesClass(choice,labels?.get(stu.id)))
      .map(stu=>analyzeSeries(stu,subject,selectedGroup[1],selectedGroup[0]));
  }
  function priority(row){
    if(row.flags.includes('rapidDown'))return 0;
    if(row.flags.includes('sustainedDown'))return 1;
    if(row.flags.includes('longDown'))return 2;
    if(row.flags.includes('down'))return 2;
    if(row.flags.includes('rapidUp'))return 3;
    if(row.flags.includes('sustainedUp'))return 4;
    if(row.flags.includes('longUp'))return 5;
    if(row.flags.includes('up'))return 5;
    if(row.flags.includes('unstable'))return 6;
    return 7;
  }
  // Automatic ordering follows the selected classification rather than the
  // global warning priority; manual sorting remains available at any time.
  const defaultSortForCategory=()=>({
    rapidDown:'drop',down:'drop',sustainedDown:'sustainedDrop',
    rapidUp:'rise',up:'rise',sustainedUp:'sustainedRise',
    unstable:'swing',upGroup:'rise',downGroup:'drop',
    longUp:'trendRise',longDown:'trendDrop'
  })[category]||'priority';
  const recentTotal=row=>{
    const v=row.values.slice(-3);
    return v.length===3&&v.every(n=>n!=null)?v[2]-v[0]:null;
  };
  const recentSwing=row=>{
    const v=row.values.slice(-4);
    return v.length===4&&v.every(n=>n!=null)?Math.max(...v)-Math.min(...v):null;
  };
  const compareMissingLast=(a,b,direction)=>{
    if(a==null)return b==null?0:1;
    if(b==null)return -1;
    return direction*(a-b);
  };
  function filtered(rows){
    const result=rows.filter(row=>row.hasData&&matchesAnalysis(row)&&norm(row.student.name).includes(norm(query)));
    const effectiveSort=sort==='auto'?defaultSortForCategory():sort;
    result.sort((a,b)=>{
      let comparison=0;
      if(effectiveSort==='rise')comparison=compareMissingLast(a.recent,b.recent,-1);
      else if(effectiveSort==='drop')comparison=compareMissingLast(a.recent,b.recent,1);
      else if(effectiveSort==='sustainedRise')comparison=compareMissingLast(recentTotal(a),recentTotal(b),-1);
      else if(effectiveSort==='sustainedDrop')comparison=compareMissingLast(recentTotal(a),recentTotal(b),1);
      else if(effectiveSort==='swing')comparison=compareMissingLast(recentSwing(a),recentSwing(b),-1);
      else if(effectiveSort==='trendRise')comparison=compareMissingLast(a.trend?.slope,b.trend?.slope,-1);
      else if(effectiveSort==='trendDrop')comparison=compareMissingLast(a.trend?.slope,b.trend?.slope,1);
      else if(effectiveSort==='priority')comparison=priority(a)-priority(b)||(a.recent??0)-(b.recent??0);
      return comparison||a.student.name.localeCompare(b.student.name,'ja');
    });
    return result;
  }
  function updateThreshold(key,raw){
    if(!Object.prototype.hasOwnProperty.call(defaults,key))return false;
    const value=Number(raw);
    if(!Number.isFinite(value)||value<=0||value>50||Math.round(value*10)!==value*10){
      toast('判定基準は0より大きく50以下、0.1刻みの数値で入力してください。','error');
      return false;
    }
    const next={...thresholds,[key]:value};
    if(next.rapidUp<next.up||next.rapidDown<next.down){
      toast('大幅上昇・急落の基準は、通常の上昇・下降の基準以上にしてください。','error');
      return false;
    }
    thresholds=next;
    try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(thresholds));}
    catch(_){toast('判定基準をブラウザに保存できませんでした。','error');}
    return true;
  }
  function thresholdControls(){
    return '<details id="analysisThresholdPanel" class="analysis-threshold-panel" '+(settingsOpen?'open':'')+'>'+
      '<summary><span class="analysis-threshold-summary-name">⚙ 判定基準を調整 <small>偏差値の変化幅を変更</small></span><span class="analysis-threshold-chevron" aria-hidden="true"></span></summary>'+
      '<div class="analysis-threshold-body"><p class="muted tiny">変更すると抽出人数と判定理由をすぐに再計算します。設定はこのブラウザ内に保存され、すべての学年・科目の分析に共通で適用されます。</p>'+
      '<div class="analysis-threshold-grid">'+settingLabels.map(([key,label])=>
        '<label>'+label+'<div class="analysis-threshold-field"><input class="field" type="number" min="0.1" max="50" step="0.1" data-threshold="'+key+'" value="'+thresholds[key]+'"><span>以上</span></div></label>'
      ).join('')+'</div>'+
      '<div class="analysis-threshold-actions"><button class="btn small" id="analysisResetThresholds" type="button">初期値に戻す</button>'+
      '<span class="muted tiny">長期傾向は直近5回以内の偏差値を最小二乗法で判定します（3回以上必要）。</span></div>'+
      '</div></details>';
  }
  const opt=(val,label,chosen)=>'<option value="'+escapeHTML(val)+'" '+(val===chosen?'selected':'')+'>'+escapeHTML(label)+'</option>';
  function badge(flag){
    const positive=flag==='rapidUp'||flag==='up'||flag==='sustainedUp';
    const danger=flag==='rapidDown'||flag==='down'||flag==='sustainedDown';
    return '<span class="analysis-tag '+(positive?'is-up':danger?'is-down':'is-neutral')+'">'+escapeHTML(labels[flag]||flag)+'</span>';
  }
  function trendChart(row){
    const trend=row.trend;
    if(!trend)return '';
    const width=480,height=176,marginL=38,marginR=15,top=19,bottom=34;
    const x=i=>marginL+i*(width-marginL-marginR)/Math.max(1,trend.rounds-1);
    const ends=[trend.intercept,trend.intercept+trend.slope*(trend.rounds-1)];
    const heights=trend.points.map(p=>p.y).concat(ends);
    const low=Math.floor((Math.min(...heights)-3)/5)*5;
    const high=Math.ceil((Math.max(...heights)+3)/5)*5;
    const y=v=>top+(high-v)*(height-top-bottom)/(high-low);
    const points=trend.points.map(p=>'<circle cx="'+x(p.x)+'" cy="'+y(p.y)+'" r="4" fill="#2571a8"><title>第'+(row.all.length-trend.rounds+p.x+1)+'回：'+p.y.toFixed(1)+'</title></circle>').join('');
    const labels=Array.from({length:trend.rounds},(_,i)=>'<text x="'+x(i)+'" y="'+(height-9)+'" text-anchor="middle" font-size="10" fill="#66798a">'+(row.all.length-trend.rounds+i+1)+'回</text>').join('');
    const grid=[low,high].map(v=>'<line x1="'+marginL+'" x2="'+(width-marginR)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#dce5ed"/><text x="'+(marginL-5)+'" y="'+(y(v)+4)+'" text-anchor="end" font-size="10" fill="#66798a">'+v+'</text>').join('');
    const fit='<line x1="'+x(0)+'" y1="'+y(ends[0])+'" x2="'+x(trend.rounds-1)+'" y2="'+y(ends[1])+'" stroke="#d18a38" stroke-width="2.5" stroke-dasharray="7 5"/>';
    return '<div class="analysis-regression-chart"><div class="analysis-regression-caption"><strong>直近5回の傾向（最小二乗法）</strong><span><i></i>近似直線</span></div><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="偏差値と近似直線。傾き '+trend.slope.toFixed(2)+'"><g>'+grid+labels+fit+points+'</g></svg></div>';
  }
  function linesFor(row){
    if(!row)return '<p class="muted">生徒を選択してください。</p>';
    const subjectName=compatibleFields().find(([k])=>k===subject)?.[1]||subject;
    const chart=svgChart(row.all,[[subject,subjectName]]);
    return '<div class="analysis-detail-top"><h3>'+escapeHTML(row.student.name)+'</h3><span>'+escapeHTML(subjectName)+' ／ '+escapeHTML(showNameOf(row.series))+'</span></div>'+
      '<div class="analysis-kpis"><div>最新偏差値<strong>'+fmt(row.latest)+'</strong></div><div>直近前回差<strong class="'+(row.recent<0?'is-drop':row.recent>0?'is-rise':'')+'">'+fmtDiff(row.recent)+'</strong></div><div>有効データ<strong>'+row.available+'回</strong></div></div>'+
      '<div class="analysis-chart">'+chart+'</div>'+
      trendChart(row)+
      '<div class="analysis-regression-status"><strong>直近5回までの近似直線</strong><span>'+(
        row.trend?'傾き '+(row.trend.slope>0?'+':'')+row.trend.slope.toFixed(2)+'／回（'+row.trend.count+'件から算出）':'算出不可（直近5回中3件以上の比較可能な成績が必要）'
      )+'</span></div>'+
      '<div class="analysis-explanations"><strong>判定理由</strong>'+(
        row.reasons.length?row.reasons.map(r=>'<p>'+escapeHTML(r)+'</p>').join(''):
        '<p>設定された抽出条件に該当する大きな変化はありません。</p>'
      )+'</div>'+
      '<div class="table-wrap"><table class="data-table analysis-history"><thead><tr><th>模試</th><th>実施日</th><th>点数</th><th>偏差値</th><th>前回差</th></tr></thead><tbody>'+
      row.all.map((r,i)=>{
        const v=row.values[i],prev=i?row.values[i-1]:null;
        const diff=v!=null&&prev!=null?v-prev:null;
        const point=r.score?.points?.[subject];
        return '<tr><td>'+escapeHTML(r.exam.name)+'</td><td>'+escapeHTML(r.exam.date)+'</td><td>'+(point==null?'—':escapeHTML(point))+'</td><td>'+fmt(v)+'</td><td>'+fmtDiff(diff)+'</td></tr>';
      }).join('')+'</tbody></table></div>'+
      '<p class="muted tiny">※ 模試間の変化は確認のきっかけです。指導上の判断は授業・学習状況と併せて行ってください。</p>';
  }
  function view(){
    ensureSelected();
    const rows=entries(),matches=filtered(rows),analysisLabels=latestStudentClasses();
    if(!matches.some(r=>r.student.id===selectedId))selectedId=matches[0]?.student.id||null;
    const chosen=matches.find(r=>r.student.id===selectedId);
    const [year,grade]=activeWorkspace.split(':');
    const countFor=key=>rows.filter(r=>r.hasData&&(
      key==='all'||key==='upGroup'&&r.flags.some(isUpFlag)||
      key==='downGroup'&&r.flags.some(isDownFlag)||
      key!=='upGroup'&&key!=='downGroup'&&r.flags.includes(key)
    )).length;
    const groupsUI=[
      {key:'all',title:'すべて',description:'全生徒の変化',glyph:'≡'},
      {key:'up',title:'上昇傾向',description:'成績が伸びている生徒',glyph:'↗'},
      {key:'down',title:'下降傾向',description:'確認したい生徒',glyph:'↘'},
      {key:'unstable',title:'乱高下',description:'変動が大きい生徒',glyph:'↕'}
    ];
    const mainCount={all:countFor('all'),up:countFor('upGroup'),down:countFor('downGroup'),unstable:countFor('unstable')};
    const modeButtons=groupsUI.map(item=>'<button type="button" class="analysis-mode-card analysis-mode-'+item.key+(analysisMode===item.key?' is-active':'')+'" data-analysis-mode="'+item.key+'" aria-pressed="'+(analysisMode===item.key)+'">'+
      '<span class="analysis-mode-icon" aria-hidden="true">'+item.glyph+'</span><span class="analysis-mode-info"><strong>'+item.title+'</strong><small>'+item.description+'</small></span>'+
      '<span class="analysis-mode-count">'+mainCount[item.key]+'<small>名</small></span></button>').join('');
    const subs=analysisMode==='up'?[['upGroup','上昇した生徒すべて'],['up','直近上昇'],['rapidUp','大幅上昇'],['sustainedUp','継続上昇'],['longUp','長期上昇傾向']]
      :analysisMode==='down'?[['downGroup','下降した生徒すべて'],['down','直近下降'],['rapidDown','直近急落'],['sustainedDown','継続下降'],['longDown','長期下降傾向']]
      :[];
    const subButtons=subs.length?'<div class="analysis-subfilters" aria-label="詳しい分類">'+subs.map(([key,label])=>
      '<button type="button" class="analysis-subfilter'+(category===key?' is-active':'')+'" data-analysis-category="'+key+'" aria-pressed="'+(category===key)+'">'+label+' <span>'+countFor(key)+'</span></button>').join('')+'</div>':'';
    return '<div class="analysis-view">'+
      '<section class="analysis-filter-panel"><div class="analysis-panel-title"><span class="analysis-section-number">1</span><div><strong>分析条件</strong><p>'+escapeHTML(year)+'年度・'+escapeHTML(grade)+'の登録済み模試から分析します。</p></div></div>'+
      '<div class="analysis-controls"><label>分析科目<select id="analysisSubject" class="field">'+compatibleFields().map(([k,l])=>opt(k,l,subject)).join('')+'</select></label>'+
      '<label>模試シリーズ<select id="analysisSeries" class="field">'+(groups().length?groups().map(([k])=>opt(k,showNameOf(k),series)).join(''):opt('','模試が未登録',''))+'</select></label>'+renderClassSelect('analysisClassFilter',analysisClassChoice(),state.students.map(s=>analysisLabels.get(s.id)),'クラス（直近）')+'</div>'+
      thresholdControls()+'</section>'+
      '<section class="analysis-classification-panel"><div class="analysis-panel-title"><span class="analysis-section-number">2</span><div><strong>成績変化の分類</strong><p>分類を選ぶと、該当する生徒の一覧が切り替わります。</p></div></div>'+
      '<div class="analysis-mode-grid">'+modeButtons+'</div>'+subButtons+'</section>'+
      '<div class="analysis-panel-title analysis-result-title"><span class="analysis-section-number">3</span><div><strong>分析結果</strong><p>左の氏名を選ぶと右側の分析詳細が切り替わります。</p></div></div>'+
      '<div class="analysis-layout">'+
      '<aside class="analysis-roster"><div class="analysis-roster-top"><strong>該当生徒</strong><span>'+matches.length+'名</span></div>'+
      '<label class="analysis-roster-sort">表示順<select id="analysisSort" class="field">'+[['auto','分類に合わせて自動'],['priority','確認優先度順'],['rise','直近上昇幅が大きい順'],['drop','直近下降幅が大きい順'],['sustainedRise','継続上昇幅が大きい順'],['sustainedDrop','継続下降幅が大きい順'],['trendRise','近似直線の傾きが大きい順'],['trendDrop','近似直線の傾きが小さい順'],['swing','変動幅が大きい順'],['name','氏名順']].map(([k,l])=>opt(k,l,sort)).join('')+'</select></label>'+
      '<input id="analysisSearch" class="field" type="search" placeholder="氏名で絞り込み" value="'+escapeHTML(query)+'">'+
      '<div class="analysis-roster-list">'+(matches.length?matches.map(row=>
        '<button class="analysis-person '+(selectedId===row.student.id?'active':'')+'" data-analysis-student="'+escapeHTML(row.student.id)+'" type="button"><span class="analysis-person-name">'+escapeHTML(row.student.name)+'</span>'+
        '<span class="analysis-person-delta '+(row.recent==null?'':row.recent<0?'is-drop':row.recent>0?'is-rise':'')+'">'+fmtDiff(row.recent)+'</span><small>'+row.flags.map(flag=>labels[flag]).join('・')+'</small></button>').join(''):
        '<p class="muted">この条件に該当する生徒はいません。</p>')+'</div></aside>'+
      '<section class="analysis-details"><div class="analysis-detail-heading"><strong>分析詳細</strong><div class="analysis-navigator"><button id="analysisPrev" class="btn small" type="button">← 前へ</button><span id="analysisPosition">'+(chosen?matches.indexOf(chosen)+1:0)+' / '+matches.length+'名</span><button id="analysisNext" class="btn small" type="button">次へ →</button></div></div>'+
      '<div id="analysisDetailsContent">'+linesFor(chosen)+'</div></section>'+
      '</div><p class="muted tiny">長期傾向：直近5回以内の模試から最低3回分で近似直線を計算し、上昇は +'+thresholds.trendUp+'／回以上、下降は −'+thresholds.trendDown+'／回以下。継続上昇・下降には近似直線の傾きの符号も一致する必要があります。</p><p class="muted tiny">判定基準：直近上昇 +'+thresholds.up+'以上・大幅上昇 +'+thresholds.rapidUp+'以上／直近下降 −'+thresholds.down+'以上・急落 −'+thresholds.rapidDown+'以上／直近3回の模試で連続上昇・下降（合計'+thresholds.sustained+'以上）／直近4回の変動幅'+thresholds.swing+'以上かつ上昇・下降が混在。同じ模試シリーズ内の連続する回を比較します。未受験は0点とみなさず、小学生の総合偏差値は受験科目数が異なる回を比較しません。</p></div>';
  }
  function navigate(step){
    const list=filtered(entries()),idx=list.findIndex(r=>r.student.id===selectedId);
    const row=list[idx+step];
    if(row)selectStudent(row.student.id);
  }
  function selectStudent(id){
    const list=filtered(entries()),row=list.find(x=>x.student.id===id);
    if(!row)return;
    selectedId=id;
    const panel=document.getElementById('analysisDetailsContent');
    if(panel)panel.innerHTML=linesFor(row);
    document.querySelectorAll('[data-analysis-student]').forEach(button=>
      button.classList.toggle('active',button.dataset.analysisStudent===id));
    const counter=document.getElementById('analysisPosition');
    if(counter)counter.textContent=(list.indexOf(row)+1)+' / '+list.length+'名';
    const prev=document.getElementById('analysisPrev'),next=document.getElementById('analysisNext');
    if(prev)prev.disabled=list.indexOf(row)===0;
    if(next)next.disabled=list.indexOf(row)===list.length-1;
  }
  function bind(){
    bindWorkspaceClassChoice('analysisClassFilter',analysisClassFilters,()=>{selectedId=null;render()});
    const thresholdPanel=document.getElementById('analysisThresholdPanel');
    if(thresholdPanel)thresholdPanel.addEventListener('toggle',()=>{settingsOpen=thresholdPanel.open;});
    document.querySelectorAll('[data-threshold]').forEach(input=>{
      input.onchange=()=>{
        settingsOpen=true;
        if(updateThreshold(input.dataset.threshold,input.value))render();
        else input.value=thresholds[input.dataset.threshold];
      };
    });
    const reset=document.getElementById('analysisResetThresholds');
    if(reset)reset.onclick=()=>{
      thresholds={...defaults};settingsOpen=true;
      try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(thresholds));}
      catch(_){toast('判定基準をブラウザに保存できませんでした。','error');}
      render();
    };
    const subjectInput=document.getElementById('analysisSubject');
    if(subjectInput)subjectInput.onchange=()=>{subject=subjectInput.value;selectedId=null;render()};
    const seriesInput=document.getElementById('analysisSeries');
    if(seriesInput)seriesInput.onchange=()=>{series=seriesInput.value;selectedId=null;render()};
    const sortInput=document.getElementById('analysisSort');
    if(sortInput)sortInput.onchange=()=>{sort=sortInput.value;selectedId=null;render()};
    const search=document.getElementById('analysisSearch');
    if(search)search.oninput=()=>{
      query=search.value;const pos=search.selectionStart;render();
      const next=document.getElementById('analysisSearch');
      if(next){next.focus();next.setSelectionRange(pos,pos);}
    };
    document.querySelectorAll('[data-analysis-mode]').forEach(button=>button.onclick=()=>{
      analysisMode=button.dataset.analysisMode;
      category=analysisMode==='up'?'upGroup':analysisMode==='down'?'downGroup':analysisMode==='unstable'?'unstable':'all';
      sort='auto';selectedId=null;render();
    });
    document.querySelectorAll('[data-analysis-category]').forEach(button=>
      button.onclick=()=>{category=button.dataset.analysisCategory;sort='auto';selectedId=null;render()});
    document.querySelectorAll('[data-analysis-student]').forEach(button=>
      button.onclick=()=>selectStudent(button.dataset.analysisStudent));
    const prev=document.getElementById('analysisPrev'),next=document.getElementById('analysisNext');
    if(prev)prev.onclick=()=>navigate(-1);
    if(next)next.onclick=()=>navigate(1);
    if(selectedId)selectStudent(selectedId);
    else{if(prev)prev.disabled=true;if(next)next.disabled=true;}
  }
  const previousRender=render;
  render=function(){
    if(route!=='analysis')return previousRender();
    header('成績分析','上昇・下降・急変の自動抽出と科目別の推移確認');
    document.getElementById('appView').innerHTML=view();
    // This route overrides the normal renderer, so the shared workspace
    // selectors must be mounted explicitly for the analysis screen.
    refreshWorkspaceControls();
    bind();
  };
  document.addEventListener('keydown',event=>{
    if(route!=='analysis'||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
    if(event.target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName))return;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      event.preventDefault();navigate(event.key==='ArrowLeft'?-1:1);
    }
  });
})();
