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
  await p.goto(url);await go('exams');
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
  assert.deepEqual(errors,[]);
  console.log('Student detail: latest attended, same selection across students, three/five separated, chart gap, per-series tables, elementary and report independence verified.');
 }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
