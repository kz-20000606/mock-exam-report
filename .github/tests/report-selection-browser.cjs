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
  const files=['range-1.xlsx','range-3.xlsx','range-4.xlsx','range-other.xlsx','three-1.xlsx','five-1.xlsx','elementary.xlsx'];
  await p.locator('#excelInput').setInputFiles(files.map(f=>path.join(folder,f)));
  await p.locator('.batch-open[data-index="4"]').click();
  await p.locator('#metaSubjectCount').selectOption('3');
  const commit=p.locator('#batchCommit');
  const confirming=p.waitForEvent('dialog'),clicking=commit.click();await (await confirming).accept();await clicking;
  await commit.waitFor({state:'hidden'});
  await go('report');
  const title=p.locator('#reportExamTitle'),from=p.locator('#reportExamFrom'),to=p.locator('#reportExamTo');
  const current=()=>p.evaluate(()=>({
    rounds:exams().filter(e=>reportExamIds().has(e.id)).map(e=>e.round),
    students:reportSelection().map(s=>s.name),
    name:filenameFor(reportSelection())
  }));
  const paper=p.locator('.paper-host .report-paper');
  assert.equal((await current()).students.length,6);
  assert.equal(await title.getAttribute('title'),'すべての模試');
  assert.equal(await p.getByRole('combobox',{name:'模試名',exact:true}).count(),1);
  assert.ok(await from.isDisabled()&&await to.isDisabled());
  assert.equal(await title.locator('option').filter({hasText:'検証用の同一模試（3教科）'}).count(),1);
  assert.equal(await title.locator('option').filter({hasText:'検証用の同一模試（5教科）'}).count(),1);
  await title.selectOption({label:'範囲選択模試（5教科）'});
  assert.deepEqual((await current()).rounds,[1,3,4]);
  assert.deepEqual(await from.locator('option').allTextContents(),['指定なし','第1回','第3回','第4回']);
  await from.selectOption('1');await to.selectOption('3');
  let selection=await current();
  assert.deepEqual(selection.rounds,[1,3]);
  assert.equal(await title.getAttribute('title'),'範囲選択模試（5教科）');
  assert.equal(await to.evaluate(el=>el===document.activeElement),true);
  const filter=p.locator('.report-exam-filter');
  assert.equal(await filter.locator('.report-exam-count').innerText(),'2 / 6回');
  for(const width of [1280,360]){
    await p.setViewportSize({width,height:900});
    const panel=await filter.boundingBox(),start=await from.boundingBox(),end=await to.boundingBox();
    assert.ok(panel&&start&&end&&start.height>=36&&end.height>=36);
    assert.ok(Math.abs(start.width-end.width)<=1&&Math.abs(start.y-end.y)<=1);
    assert.ok(start.x>=panel.x&&end.x+end.width<=panel.x+panel.width+1);
    if(process.env.TEST_REPORT_PICKER_SCREENSHOT)await p.locator('.report-layout > .section').screenshot({path:process.env.TEST_REPORT_PICKER_SCREENSHOT+'-'+width+'.png',animations:'disabled'});
  }
  await p.setViewportSize({width:1280,height:900});
  assert.deepEqual(selection.students,['架空 受験A','架空 受験B']);
  assert.match(selection.name,/範囲選択模試_第1回・第3回$/);
  assert.match(await p.locator('#reportExclusion').innerText(),/4名/);
  assert.match(await paper.innerText(),/架空 受験A/);
  assert.doesNotMatch(await paper.innerText(),/別シリーズ模試|第4回/);
  await p.locator('#reportNext').click();
  assert.match(await paper.innerText(),/架空 受験B/);
  assert.equal(await p.locator('#reportNext').isDisabled(),true);
  await p.evaluate(()=>{window.print=()=>window.testPrintRan=true;});
  const print=p.waitForEvent('dialog');
  const printing=p.locator('#printButton').click();
  const confirmation=await print;assert.match(confirmation.message(),/2名分/);await confirmation.accept();await printing;
  await p.waitForFunction(()=>window.testPrintRan);
  const printed=await p.locator('#printRoot .report-paper').allTextContents();
  assert.equal(printed.length,2);
  assert.match(printed[0],/架空 受験A/);
  assert.match(printed[1],/架空 受験B/);
  assert.deepEqual(await p.evaluate(()=>archiveAll()),[]);
  const waiting=p.waitForEvent('download');await p.locator('#directPdfReport').click();
  const file=await waiting,bytes=await fs.readFile(await file.path());
  assert.match(bytes.toString('latin1'),/\/Count 2\b/);
  assert.match(file.suggestedFilename(),/第1回・第3回/);
  await p.locator('#reportSaveAction').click();
  await p.locator('#openJustSavedFolder').waitFor();
  const saved=(await p.evaluate(()=>archiveAll()))[0];
  assert.deepEqual(saved.papers.map(x=>x.name),['架空 受験A','架空 受験B']);
  assert.equal(saved.title,selection.name);

  await from.selectOption('3');
  assert.deepEqual((await current()).students,['架空 受験B']);
  await from.selectOption('4');
  assert.equal(await to.inputValue(),'4'); // Keep inverted edits meaningful.
  assert.deepEqual((await current()).students,['架空 受験D']);
  await title.selectOption({label:'範囲選択模試（5教科）'});
  await title.selectOption({label:'別シリーズ模試（5教科）'});
  assert.deepEqual((await current()).students,['架空 対象外C']);
  let bId;
  ({id:bId}=await p.evaluate(()=>state.students.find(s=>s.name==='架空 受験B')));
  await p.evaluate(id=>{selected.clear();selected.add(id);render();},bId);
  assert.equal(await paper.count(),0);
  assert.match(await p.locator('.paper-host').innerText(),/選択した模試の成績がありません/);
  assert.equal(await p.locator('#printButton').isDisabled(),true);
  assert.equal(await p.locator('#directPdfReport').isDisabled(),true);
  assert.equal(await p.locator('#reportSaveAction:not([disabled])').count(),0);
  await p.getByRole('button',{name:'全員を対象にする'}).click();
  assert.deepEqual((await current()).students,['架空 対象外C']);

  await p.locator('#reportExamDetails > summary').click();
  await p.locator('#reportExamsNone').click();
  assert.deepEqual((await current()).students,[]);
  assert.equal(await p.locator('#directPdfReport').isDisabled(),true);
  await p.locator('#applyReportExamRange').click();
  assert.deepEqual((await current()).students,['架空 対象外C']);
  await p.locator('#reportExamsAll').click();
  assert.equal(await title.inputValue(),'');
  assert.equal((await current()).students.length,6);
  await title.selectOption({label:'別シリーズ模試（5教科）'});
  const renameInput=p.waitForEvent('dialog'),renameClick=p.locator('#renameReportExamSeries').click();
  const initialPrompt=await renameInput,secondDialog=p.waitForEvent('dialog');
  await initialPrompt.accept('名称変更後の模試');
  const renameConfirm=await secondDialog;
  await renameConfirm.accept();await renameClick;
  assert.deepEqual((await current()).students,['架空 対象外C']);
  assert.match(await title.locator('option:checked').innerText(),/名称変更後の模試/);
  await p.locator('#workspaceGrade').selectOption('小5');
  assert.equal(await title.inputValue(),'');
  assert.equal((await current()).students.length,2);
  assert.deepEqual((await p.evaluate(()=>archiveAll()))[0],saved);
  assert.deepEqual(errors,[]);
  console.log('Title/range, no fabricated rounds, attendance union, preview/PDF/print/saving, zero selection and workspace isolation verified.');
 }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
