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

  const before=await p.evaluate(()=>JSON.stringify(Object.entries(localStorage)));
  const title=p.locator('#reportExamTitle');
  const paper=p.locator('.paper-host .report-paper');
  const fields=()=>paper.locator('thead .score-subject-heading').allTextContents();
  const box=k=>p.locator('#reportSubject-'+k);
  const total=p.locator('#reportIncludeTotal');
  await title.selectOption({label:'範囲選択模試（5教科）'});
  assert.deepEqual(await fields(),['5教科総合','国語','数学','英語','理科','社会']);
  await p.locator('#reportSaveAction').click();
  await p.locator('#openJustSavedFolder').waitFor();
  const original=(await p.evaluate(()=>archiveAll()))[0];
  await p.locator('#reportSubjects > summary').click();
  await p.locator('#reportSubjectsNone').click();
  await total.uncheck();
  assert.equal(await paper.count(),0);
  assert.ok(await p.locator('#printButton').isDisabled());
  assert.ok(await p.locator('#directPdfReport').isDisabled());
  assert.equal(await p.locator('#reportSaveAction:not([disabled])').count(),0);
  await box('ma').check();
  assert.deepEqual(await fields(),['数学']);
  assert.equal(await paper.locator('.report-chart-wide svg').count(),1);
  const points=await paper.locator('svg polyline').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('points').split(' ').length));
  assert.deepEqual(points,[1]); // This student has no scores in the other two rounds.
  const chooser=p.locator('#reportSubjects');
  for(const width of [1280,480,360]){
    await p.setViewportSize({width,height:900});
    const panel=await chooser.boundingBox(),last=await total.boundingBox();
    assert.ok(panel&&last&&last.x+last.width<=panel.x+panel.width);
  }
  await p.setViewportSize({width:1280,height:900});
  await box('en').check();
  assert.deepEqual(await fields(),['数学','英語']);
  await total.check();
  assert.deepEqual(await fields(),['5教科総合','数学','英語']);
  assert.equal(await paper.locator('.chart-box').count(),2);
  await total.uncheck();
  const waiting=p.waitForEvent('download');
  await p.locator('#directPdfReport').click();
  const downloaded=await waiting,bytes=await fs.readFile(await downloaded.path());
  assert.match(downloaded.suggestedFilename(),/数学・英語\.pdf$/);
  assert.match(bytes.toString('latin1'),/\/Count 3\b/);
  if(process.env.TEST_SUBJECT_PDF_PREFIX)await fs.writeFile(process.env.TEST_SUBJECT_PDF_PREFIX+'-direct.pdf',bytes);
  await p.locator('#reportSaveAction').click();
  await p.locator('#openJustSavedFolder').waitFor();
  const saved=await p.evaluate(()=>archiveAll());
  assert.equal(saved.length,2);
  assert.deepEqual(saved.find(x=>x.id===original.id),original);
  const filtered=saved.find(x=>x.id!==original.id);
  assert.equal(filtered.papers.length,3);
  assert.ok(filtered.papers.every(x=>x.html.includes('教科別偏差値の推移')&&!x.html.includes('5教科総合')&&!x.html.includes('国語')));

  await box('en').uncheck();
  await p.evaluate(()=>{window.print=()=>window.testPrintRan=true;});
  const dialog=p.waitForEvent('dialog'),clicked=p.locator('#printButton').click();
  await (await dialog).accept();await clicked;await p.waitForFunction(()=>window.testPrintRan);
  assert.deepEqual(await p.locator('#printRoot .score-subject-heading').allTextContents(),['数学','数学','数学']);
  const printed=await p.pdf({preferCSSPageSize:true,printBackground:true});
  assert.match(printed.toString('latin1'),/\/Count 3\b/);
  if(process.env.TEST_SUBJECT_PDF_PREFIX)await fs.writeFile(process.env.TEST_SUBJECT_PDF_PREFIX+'-print.pdf',printed);

  await title.selectOption({label:'検証用の同一模試（3教科）'});
  assert.equal(await box('sc').count(),0);
  assert.equal(await box('so').count(),0);
  await total.check();
  assert.equal((await fields())[0],'3教科総合');
  assert.equal(await p.evaluate(()=>JSON.stringify(Object.entries(localStorage))),before);

  await p.locator('#workspaceGrade').selectOption('小5');
  assert.equal(await box('en').count(),0);
  assert.equal(await p.locator('label[for=reportSubject-ma]').count(),0);
  await p.locator('#reportSubjects > summary').click();
  assert.equal(await box('ma').isChecked(),true);
  assert.match(await box('ma').locator('..').innerText(),/算数/);
  await p.locator('#reportSubjectsNone').click();
  await total.uncheck();
  await box('ma').check();
  assert.deepEqual(await fields(),['算数']);
  assert.deepEqual(errors,[]);
  console.log('Default, selected subjects, aggregate separation, lower grades, zero selection, immutable saves, PDF, print, and desktop/mobile control bounds verified.');
 }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
