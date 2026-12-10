'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),os=require('node:os'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../..');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
 try{
   const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!/^(?:[a-z-]+\.(?:js|css|html|webmanifest)|icons\/[a-z0-9-]+\.png)$/.test(file))throw Error('No asset.');
   const bytes=await fs.readFile(path.join(ROOT,file));
   res.setHeader('Content-Type',types[path.extname(file)]);res.end(bytes);
 }catch(_){res.writeHead(404).end();}
});
(async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'exam-49-dummy-'));
 let browser;
 try{
  execFileSync('python',[path.join(__dirname,'generate-dummy-exams.py'),folder]);
  await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).on('error',j));
  browser=await chromium.launch(process.env.TEST_CHROMIUM_EXECUTABLE?{executablePath:process.env.TEST_CHROMIUM_EXECUTABLE}:{channel:'chrome'});
  const ctx=await browser.newContext({timezoneId:'Asia/Tokyo',acceptDownloads:true}),p=await ctx.newPage(),errors=[];
  p.setDefaultTimeout(9000);p.on('pageerror',e=>{errors.push(String(e)); console.error(e.stack);});
  const url='http://127.0.0.1:'+server.address().port+'/';
  const go=r=>p.locator('nav [data-route="'+r+'"]').click();
  await p.goto(url);await go('students');
  assert.equal(await p.locator('#studentExamSeries').isDisabled(),true);
  await go('exams');
  const files=['range-1.xlsx','range-3.xlsx','range-4.xlsx','range-other.xlsx','three-1.xlsx','three-2-no-total.xlsx','three-3-generic-total.xlsx','five-1.xlsx','five-2.xlsx','elementary.xlsx'];
  await p.locator('#excelInput').setInputFiles(files.map(f=>path.join(folder,f)));
  for(const i of [4,5,6]){
    await p.locator('.batch-open[data-index="'+i+'"]').click();
    await p.locator('#metaSubjectCount').selectOption('3');
  }
  const confirm=p.waitForEvent('dialog'),clicking=p.locator('#batchCommit').click();await (await confirm).accept();await clicking;
  await p.locator('#batchCommit').waitFor({state:'hidden'});
  const stored=()=>p.evaluate(()=>localStorage.getItem(storageKey('2026:中2')));
  const old=await stored();
  // Roster scope is independent of display order and uses one concrete exam ID.
  await go('students');
  const series=p.locator('#studentExamSeries'),round=p.locator('#studentExamRound'),sort=p.locator('#studentSort');
  const roster=p.locator('table.data-table tbody tr');
  const row=name=>roster.filter({hasText:name});
  const total=name=>row(name).locator('td').nth(5).innerText();
  const difference=name=>row(name).locator('td').nth(6).innerText();
  assert.match(await round.locator('option:checked').innerText(),/第4回/);
  assert.equal(await total('テスト用 生徒A'),'未受験');
  assert.equal(await total('架空 受験D'),'56.0');
  assert.equal(await difference('架空 受験D'),'—');
  await series.selectOption({label:'検証用の同一模試（3教科）'});
  assert.match(await round.locator('option:checked').innerText(),/第3回/);
  assert.equal(await total('テスト用 生徒A'),'50.0');
  assert.equal(await difference('テスト用 生徒A'),'—'); // Round 2 has no aggregate; don't skip to 1.
  const fixed=await round.inputValue();
  await sort.selectOption('score-desc');
  assert.match(await roster.first().innerText(),/生徒B.*51\.0/);
  await sort.selectOption('score-asc');
  assert.match(await roster.first().innerText(),/生徒A.*50\.0/);
  await sort.selectOption('name');
  assert.equal(await round.inputValue(),fixed);
  assert.equal(await total('テスト用 生徒B'),'51.0');
  await round.selectOption({label:await round.locator('option').filter({hasText:'第2回'}).innerText()});
  assert.equal(await total('テスト用 生徒B'),'総合偏差値なし');
  await series.selectOption({label:'検証用の同一模試（5教科）'});
  assert.equal(await total('テスト用 生徒A'),'62.0');
  assert.equal(await difference('テスト用 生徒A'),'-3.0');
  await p.locator('#studentSearch').fill('生徒A');
  assert.equal(await roster.count(),1);
  await p.locator('#studentSearch').fill('');
  await p.locator('#studentClassFilter').selectOption('?');
  assert.equal(await total('テスト用 生徒A'),'62.0');
  await p.locator('#studentClassFilter').selectOption('');
  // The same exam series (and only that subject count) contributes to the mean.
  await series.selectOption({label:'検証用の同一模試（3教科）'});
  await round.selectOption({label:'全回の平均'});
  assert.equal(await total('テスト用 生徒A'),'45.5');
  assert.equal(await total('テスト用 生徒B'),'46.5');
  assert.equal(await difference('テスト用 生徒A'),'2 / 3回');
  assert.equal(await total('架空 受験D'),'未受験');
  assert.equal(await difference('架空 受験D'),'0 / 3回');
  assert.match(await p.locator('table thead').innerText(),/平均総合偏差値（3教科）.*集計回数/s);
  await sort.selectOption('score-desc');
  assert.match(await roster.first().innerText(),/生徒B.*46\.5/);
  await sort.selectOption('score-asc');
  assert.match(await roster.first().innerText(),/生徒A.*45\.5/);
  assert.match(await roster.last().innerText(),/未受験/);
  await sort.selectOption('name');
  assert.equal(await total('テスト用 生徒B'),'46.5');
  await series.selectOption({label:'検証用の同一模試（5教科）'});
  assert.equal(await round.locator('option:checked').innerText(),'全回の平均');
  assert.equal(await total('テスト用 生徒A'),'63.5');
  assert.equal(await difference('テスト用 生徒A'),'2 / 2回');
  await p.locator('#studentClassFilter').selectOption('?');
  assert.equal(await total('テスト用 生徒A'),'63.5');
  await p.locator('#studentClassFilter').selectOption('');
  await round.selectOption({label:await round.locator('option').filter({hasText:'第2回'}).innerText()});
  assert.equal(await difference('テスト用 生徒A'),'-3.0');
  const middle=await round.inputValue();
  await p.locator('#studentGradeFilter').selectOption('小5');
  // Simulate a second valid aggregate group in the same elementary test without saving.
  await p.evaluate(()=>{
    const b=state.students.find(s=>s.name.endsWith('生徒B'));
    const score=state.scores.find(s=>s.studentId===b.id);
    score.sc=score.so=null;score.total=score.two;render();
  });
  await p.locator('#studentExamSize').selectOption('2');
  assert.equal(await total('テスト用 生徒A'),'教科数が異なる');
  assert.equal(await total('テスト用 生徒B'),'61.0');
  await p.locator('#studentExamSize').selectOption('4');
  assert.equal(await total('テスト用 生徒A'),'60.0');
  assert.equal(await total('テスト用 生徒B'),'教科数が異なる');
  await round.selectOption({label:'全回の平均'});
  assert.equal(await total('テスト用 生徒A'),'60.0');
  assert.equal(await difference('テスト用 生徒A'),'1 / 1回');
  await p.locator('#studentExamSize').selectOption('2');
  assert.equal(await total('テスト用 生徒A'),'教科数が異なる');
  assert.equal(await total('テスト用 生徒B'),'61.0');
  assert.equal(await difference('テスト用 生徒B'),'1 / 1回');
  await p.locator('#studentGradeFilter').selectOption('中2');
  assert.equal(await round.inputValue(),middle);
  assert.equal(await stored(),old);

  const person=async name=>{
    await go('students');
    await p.locator('tr').filter({hasText:name}).getByRole('button',{name:'成績を見る',exact:true}).click();
  };
  const select=p.getByRole('combobox',{name:'模試名',exact:true});
  const detail=p.locator('#appView');
  const charts=detail.locator('.chart-pair');
  const rows=detail.locator('table.data-table tbody tr');
  const choices=(v)=>select.selectOption({label:v});
  await person('テスト用 生徒A');
  // The latest attended series is three subjects; the later unrelated range exams do not win.
  assert.equal(await select.getAttribute('title'),'検証用の同一模試（3教科）');
  assert.equal(await rows.count(),3);
  assert.match(await charts.innerText(),/3教科総合偏差値の推移/);
  assert.doesNotMatch(await charts.innerText(),/5教科総合|理科|社会|第4回/);
  assert.equal(await detail.locator('.detail-exam-summary .metric strong').nth(1).innerText(),'50.0');
  // Missing middle aggregate leaves a gap: each total polyline has only one point.
  const totalPaths=await charts.locator('.chart-box').nth(1).locator('svg polyline').evaluateAll(paths=>paths.map(el=>el.getAttribute('points').split(' ').length));
  assert.deepEqual(totalPaths,[1,1]);
  await choices('検証用の同一模試（5教科）');
  assert.equal(await rows.count(),2);
  assert.match(await charts.innerText(),/5教科総合|理科/);
  assert.doesNotMatch(await charts.innerText(),/3教科総合|第3回/);
  assert.match(await detail.locator('.detail-exam-summary .metric').nth(2).innerText(),/-3\.0/);
  assert.equal(await select.evaluate(el=>el===document.activeElement),true);
  if(process.env.TEST_DETAIL_FILTER_SCREENSHOT)await detail.screenshot({path:process.env.TEST_DETAIL_FILTER_SCREENSHOT,animations:'disabled'});

  await person('テスト用 生徒B');
  assert.equal(await select.getAttribute('title'),'検証用の同一模試（5教科）');
  await person('架空 対象外C');
  assert.equal(await select.getAttribute('title'),'検証用の同一模試（5教科）');
  assert.match(await detail.innerText(),/選んだ模試の成績がありません/);
  assert.equal(await charts.count(),0);
  await choices('別シリーズ模試（5教科）');
  assert.equal(await rows.count(),1);
  await person('テスト用 生徒A');
  await choices('すべての模試');
  assert.equal(await charts.count(),0);
  assert.equal(await detail.locator('.detail-exam-group').count(),2);
  const titles=await detail.locator('.detail-exam-group h3').allTextContents();
  assert.deepEqual([...titles].sort(),['検証用の同一模試（3教科）','検証用の同一模試（5教科）']);
  assert.doesNotMatch(await detail.locator('.detail-exam-summary').innerText(),/前回差/);
  await choices('検証用の同一模試（3教科）');
  // Viewer selection does not change the separate report selection or saved workspace data.
  await detail.getByRole('button',{name:'この生徒の成績表を作成'}).click();
  assert.equal(await p.locator('#reportExamTitle').inputValue(),'');
  assert.equal(await p.evaluate(()=>reportExamIds().size),9);
  assert.equal(await stored(),old);
  await go('students');
  await p.locator('#studentGradeFilter').selectOption('小5');
  await person('テスト用 生徒A');
  assert.equal(await select.getAttribute('title'),'検証用の同一模試');
  assert.match(await charts.innerText(),/2教科・3教科・総合/);
  assert.doesNotMatch(await charts.innerText(),/英語|5教科/);
  await go('students');
  await p.locator('#studentGradeFilter').selectOption('中2');
  await person('テスト用 生徒B');
  assert.equal(await select.getAttribute('title'),'検証用の同一模試（3教科）');
  await p.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
  await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await ctx.setOffline(true);
  await p.reload();await go('students');
  assert.match(await round.locator('option:checked').innerText(),/第4回/);
  assert.equal(await total('架空 受験D'),'56.0');
  await round.selectOption({label:'全回の平均'});
  assert.equal(await total('架空 受験D'),'56.0');
  assert.equal(await difference('架空 受験D'),'1 / 3回');
  assert.deepEqual(errors,[]);
  console.log('Roster: fixed series/round, ordering, missing scores, class/grade, elementary subject counts and offline shell verified. Student detail and report scope remain independent.');
 }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
