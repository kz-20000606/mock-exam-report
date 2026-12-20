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

  const title=p.locator('#reportExamTitle');
  await title.selectOption({label:'範囲選択模試（5教科）'});
  await p.locator('#reportSaveAction').click();
  const open=p.locator('#openJustSavedFolder');
  await open.waitFor();
  const before=await p.evaluate(()=>archiveAll());
  const localBefore=await p.evaluate(()=>JSON.stringify(Object.entries(localStorage)));
  await open.click();
  const pick=p.locator('#archiveSubjectFilter'),paper=p.locator('#archivePreviewPaper');
  await pick.waitFor();
  const fields=()=>paper.locator('.score-subject-heading').allTextContents();
  const allFields=['5教科総合','国語','数学','英語','理科','社会'];
  const originalHtml=await paper.innerHTML();
  assert.deepEqual(await fields(),allFields);
  const download=async()=>{
    const event=p.waitForEvent('download');
    await p.locator('#directPdfPerson').click();
    return fs.readFile(await (await event).path());
  };
  const fullPdf=await download();
  await pick.selectOption('ma');
  assert.deepEqual(await fields(),['数学']);
  assert.equal(await paper.locator('.chart-box').count(),1);
  assert.deepEqual(await paper.locator('svg circle').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.getAttribute('fill')))]),['#2878b5']);
  assert.ok(await paper.locator('svg text').filter({hasText:'数学'}).count());
  assert.equal(await paper.locator('svg text').filter({hasText:/英語|国語|総合/}).count(),0);
  assert.equal(await paper.locator('.paper-kpi').count(),0);
  assert.deepEqual(await download(),fullPdf);
  await p.evaluate(()=>{window.print=()=>window.testPrintRan=true;});
  await p.locator('#printCurrentFolderPerson').click();
  await p.waitForFunction(()=>window.testPrintRan);
  assert.deepEqual(await p.locator('#printRoot .score-subject-heading').allTextContents(),allFields);
  await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await p.locator('#archiveNext').click();
  assert.equal(await pick.inputValue(),'ma');
  assert.deepEqual(await fields(),['数学']);
  assert.match(await p.locator('#archiveActiveName').innerText(),/受験B/);
  await pick.selectOption('aggregate');
  assert.deepEqual(await fields(),['5教科総合']);
  assert.equal(await paper.locator('svg text[paint-order]').count(),1);
  await p.locator('#archivePrev').click();
  await pick.selectOption('');
  assert.equal(await paper.innerHTML(),originalHtml);
  for(const width of [1280,360]){
    await p.setViewportSize({width,height:900});
    const panel=await p.locator('.archive-preview-panel').boundingBox(),el=await pick.boundingBox();
    assert.ok(panel&&el&&el.x+el.width<=panel.x+panel.width);
  }
  assert.deepEqual(await p.evaluate(()=>archiveAll()),before);
  assert.equal(await p.evaluate(()=>JSON.stringify(Object.entries(localStorage))),localBefore);

  // An older backup may contain a single header row, without separate points columns.
  const legacy=await p.evaluate(()=>{
    const existing=currentFolder();
    const original=existing.papers[0];
    const template=document.createElement('template');template.innerHTML=original.html;
    const table=template.content.querySelector('table');
    table.querySelector('colgroup').remove();
    table.tHead.rows[1].remove();
    [...table.tHead.rows[0].cells].forEach(cell=>{cell.colSpan=1;cell.rowSpan=1;});
    [...table.tBodies[0].rows].forEach(row=>[...row.cells].forEach((cell,i)=>{if(i>=2&&i%2===0)cell.remove();}));
    return archivedSubjectPreview(archiveSubjectModel(template.innerHTML),'ma');
  });
  assert.match(legacy,/数学/);assert.doesNotMatch(legacy,/英語|国語|5教科総合/);

  // A report saved with fewer subjects cannot recreate subjects excluded at save time.
  await go('report');
  await p.locator('#reportSubjects > summary').click();
  await p.locator('#reportSubjectsNone').click();
  await p.locator('#reportIncludeTotal').uncheck();
  await p.locator('#reportSubject-en').check();
  await p.locator('#reportSaveAction').click();
  await open.waitFor();
  const newTitle=await p.locator('.report-save-name').innerText();
  assert.match(newTitle,/_英語$/);
  await open.click();
  await p.locator('.archive-browser-title strong').getByText(newTitle,{exact:true}).waitFor();
  await pick.waitFor();
  assert.deepEqual(await pick.locator('option').allTextContents(),['すべて表示','英語']);
  assert.equal(await pick.inputValue(),'');
  await pick.selectOption('en');
  assert.deepEqual(await fields(),['英語']);
  await p.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  await p.reload();
  assert.match(await p.locator('#viewTitle').innerText(),/ホーム|保存済み成績表/);
  assert.equal(await p.evaluate(()=>typeof archivedSubjectPreview),'function');
  assert.deepEqual(errors,[]);
  console.log('Archive-only subjects, legacy and selected-subject snapshots, navigation, unfiltered print/PDF, immutable data, and mobile control bounds verified.');
 }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
