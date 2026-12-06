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
  const importFiles=async list=>{
    await go('exams');
    await p.locator('#excelInput').setInputFiles(list.map(f=>path.join(folder,f)));
    await p.locator('#batchCommit').waitFor();
  };
  const confirmClick=async selector=>{
    const dialog=p.waitForEvent('dialog'),click=p.locator(selector).click();await (await dialog).accept();await click;
    await p.locator('#batchCommit').waitFor({state:'hidden'});
  };
  const persisted=()=>p.evaluate(()=>JSON.parse(localStorage.getItem(storageKey('2026:中2'))));
  const rawMarks=()=>p.evaluate(()=>state.scores.map(({classLabel,...score})=>score));
  const latest=()=>p.evaluate(()=>state.students.map(s=>[s.name,latestStudentClasses().get(s.id)??null]));
  await importFiles(['class-legacy.xlsx']);
  await confirmClick('#batchCommit');
  const marksBefore=await rawMarks(),old=await persisted();
  assert.deepEqual(await latest(),[['テスト用 生徒A',null],['テスト用 生徒B',null]]);
  await go('report');
  await p.locator('#reportSaveAction').click();
  await p.locator('#openJustSavedFolder').waitFor();
  const archiveBefore=(await p.evaluate(()=>archiveAll()))[0];

  await importFiles(['class-legacy-source.xlsx','class-wrong.xlsx']);
  const firstMap=p.locator('.batch-map[data-key="classColumn"]');
  assert.notEqual(await firstMap.inputValue(),'-1');
  assert.match(await p.locator('table').last().innerText(),/クラス/);
  await p.locator('#batchClassSupplement').click();
  await p.locator('#alerts').getByText(/既存の偏差値と照合できません/).waitFor();
  assert.deepEqual(await persisted(),old);
  await p.locator('.batch-select[data-index="1"]').uncheck();
  // User cancels the read-only preview before allowing the write.
  const asking=p.waitForEvent('dialog'),cancelled=p.locator('#batchClassSupplement').click();
  await (await asking).dismiss();await cancelled;
  assert.deepEqual(await persisted(),old);
  await confirmClick('#batchClassSupplement');
  assert.deepEqual(await rawMarks(),marksBefore);
  assert.deepEqual(await latest(),[['テスト用 生徒A','A'],['テスト用 生徒B','A']]);
  const supplemented=await persisted();
  await importFiles(['class-legacy-source.xlsx']);
  await p.locator('#batchClassSupplement').click();
  await p.locator('#alerts').getByText(/補完済み/).waitFor();
  assert.deepEqual(await persisted(),supplemented);
  await p.locator('#batchCancel').click();

  await importFiles(['class-latest.xlsx','class-later-blank.xlsx','class-elementary.xlsx']);
  await confirmClick('#batchCommit');
  assert.deepEqual(await latest(),[['テスト用 生徒A','B'],['テスト用 生徒B','A']]);
  await go('students');
  const students=p.locator('#appView .data-table tbody');
  await p.locator('#studentClassFilter').selectOption('=B');
  assert.equal(await students.locator('tr').count(),1);
  assert.match(await students.innerText(),/テスト用 生徒A/);
  await p.getByRole('button',{name:'クラス全員を選択'}).click();
  await p.getByRole('button',{name:/選択した生徒の成績表を作成/}).click();
  assert.equal(await p.locator('#reportClassFilter').inputValue(),'=B');
  assert.deepEqual(await p.evaluate(()=>reportSelection().map(s=>s.name)),['テスト用 生徒A']);
  const waiting=p.waitForEvent('download');await p.locator('#directPdfReport').click();
  assert.match((await fs.readFile(await (await waiting).path())).toString('latin1'),/\/Count 1\b/);
  await p.locator('#reportClassFilter').selectOption('=A');
  assert.deepEqual(await p.evaluate(()=>reportSelection().map(s=>s.name)),['テスト用 生徒B']);
  const archived=await p.evaluate(()=>archiveAll());
  assert.deepEqual(archived[0],archiveBefore);
  // Analysis class choice is scoped to its workspace and doesn't change report targeting.
  const scoresBeforeAnalysis=await persisted();
  await go('analysis');
  const analysisRoster=p.locator('[data-analysis-student]');
  const analysisCount=p.locator('[data-analysis-mode="all"] .analysis-mode-count');
  assert.equal(await analysisRoster.count(),2);
  assert.match(await analysisCount.innerText(),/^2/);
  await p.locator('#analysisClassFilter').selectOption('=B');
  assert.equal(await analysisRoster.count(),1);
  assert.match(await analysisRoster.innerText(),/生徒A/);
  assert.match(await analysisCount.innerText(),/^1/);
  assert.equal(await p.locator('#analysisNext').isDisabled(),true);
  assert.deepEqual(await persisted(),scoresBeforeAnalysis);
  await go('report');
  assert.equal(await p.locator('#reportClassFilter').inputValue(),'=A');

  // Legacy saved set without class metadata uses current class by ID, not by name.
  await p.evaluate(async()=>{
    const source=(await archiveAll())[0];
    const student=source.papers[0];
    await archivePutMany([{id:'demo-old-paper',studentId:'no-longer-registered',workspace:source.workspace,
      createdAt:source.createdAt,name:student.name,html:student.html}]);
    window.print=()=>{};
  });
  const snapshotsBefore=await p.evaluate(()=>archiveAll());
  await go('archive');
  const archiveRows=p.locator('#folderListing tbody tr:has([data-open-folder])');
  await archiveRows.nth(1).waitFor();
  await p.locator('#archiveListClass').selectOption('?');
  assert.equal(await archiveRows.count(),1);
  await p.locator('#archiveListClass').selectOption('=B');
  assert.equal(await archiveRows.count(),1);
  assert.match(await archiveRows.innerText(),/1 \/ 2名/);
  await archiveRows.locator('[data-print-folder]').click();
  assert.equal(await p.locator('#printRoot .report-paper').count(),1);
  assert.match(await p.locator('#printRoot').innerText(),/生徒A/);
  const listPdf=p.waitForEvent('download');
  await archiveRows.locator('[data-direct-pdf]').click();
  assert.match((await fs.readFile(await (await listPdf).path())).toString('latin1'),/\/Count 1\b/);
  await archiveRows.locator('[data-open-folder]').last().click();
  assert.equal(await p.locator('#archiveBrowserClass').inputValue(),'=B');
  assert.match(await p.locator('#archiveActiveName').innerText(),/生徒A/);
  assert.equal(await p.locator('[data-archive-paper]').count(),1);
  await p.locator('#archiveFilterInput').fill('生徒B');
  assert.equal(await p.locator('#printCurrentFolderPerson').isDisabled(),true);
  assert.equal(await p.locator('#directPdfPerson').count(),0);
  await p.locator('#archiveFilterInput').fill('');
  await p.locator('#archiveBulkMode').click();
  await p.locator('#folderSelectAll').click();
  assert.equal(await p.locator('.folder-person-check:checked').count(),1);
  const bulkPdf=p.waitForEvent('download');
  await p.locator('#directPdfSelected').click();
  assert.match((await fs.readFile(await (await bulkPdf).path())).toString('latin1'),/\/Count 1\b/);
  await p.locator('#archiveFolderClass').selectOption('=A');
  assert.equal(await p.locator('.folder-person-check:checked').count(),0);
  await p.locator('#folderPrintAll').click();
  assert.equal(await p.locator('#printRoot .report-paper').count(),1);
  assert.match(await p.locator('#printRoot').innerText(),/生徒B/);
  await p.locator('#archiveBrowseMode').click();
  await p.locator('#archiveBrowserClass').selectOption('');
  assert.equal(await p.locator('[data-archive-paper]').count(),2);
  assert.deepEqual(await p.evaluate(()=>archiveAll()),snapshotsBefore);
  assert.deepEqual(await persisted(),scoresBeforeAnalysis);

  await go('students');await p.locator('#studentGradeFilter').selectOption('小5');
  await p.locator('#studentClassFilter').selectOption('=青');
  assert.match(await students.innerText(),/生徒A.*青/);
  await go('settings');
  const downloading=p.waitForEvent('download');await p.locator('[data-action="backup"]').click();
  const content=await fs.readFile(await (await downloading).path());
  const other=await browser.newContext({timezoneId:'Asia/Tokyo'});
  const p2=await other.newPage();await p2.goto(url);
  p2.once('dialog',d=>d.accept());
  await p2.locator('#backupInput').setInputFiles({name:'dummy-backup.json',mimeType:'application/json',buffer:content});
  await p2.locator('#alerts').getByText('バックアップを復元しました。').waitFor();
  await p2.locator('nav [data-route="students"]').click();
  await p2.locator('#studentGradeFilter').selectOption('中2');
  assert.deepEqual(await p2.evaluate(()=>[...latestStudentClasses().values()].sort()),['A','B']);
  // The v54 shell must include the versioned analysis/archive assets offline.
  await p2.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
  await p2.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await other.setOffline(true);
  await p2.reload();
  await p2.locator('nav [data-route="analysis"]').click();
  await p2.locator('#analysisClassFilter').selectOption('=B');
  assert.match(await p2.locator('[data-analysis-student]').innerText(),/生徒A/);
  await p2.locator('nav [data-route="archive"]').click();
  await p2.locator('#archiveListClass option[value="=B"]').waitFor({state:'attached'});
  await other.close();
  assert.deepEqual(errors,[]);
  console.log('Class: legacy supplement, failed match rollback, cancellation, latest known class, roster/report, class-scoped analysis/archive/print/PDF, immutable snapshots, backup and offline shell verified.');
 }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
