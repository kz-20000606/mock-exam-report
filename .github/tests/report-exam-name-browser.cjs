'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),os=require('node:os'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
  try{
    const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    if(!/^(?:[a-z-]+\.(?:js|css|html|webmanifest)|icons\/[a-z0-9-]+\.png)$/.test(file))throw Error('Not an asset.');
    res.setHeader('Content-Type',mime[path.extname(file)]);
    res.end(await fs.readFile(path.join(root,file)));
  }catch(_){res.writeHead(404).end();}
});
(async()=>{
  let browser;
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'exam-name-demo-'));
  try{
    execFileSync('python',[path.join(__dirname,'generate-dummy-exams.py'),folder]);
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).on('error',reject));
    browser=await chromium.launch(process.env.TEST_CHROMIUM_EXECUTABLE?{executablePath:process.env.TEST_CHROMIUM_EXECUTABLE}:{channel:'chrome'});
    const options={acceptDownloads:true,timezoneId:'Asia/Tokyo',viewport:{width:1400,height:940}};
    const ctx=await browser.newContext(options),p=await ctx.newPage(),errors=[];
    p.setDefaultTimeout(9000);
    p.on('pageerror',e=>errors.push(String(e)));
    const url='http://127.0.0.1:'+server.address().port+'/';
    const go=(page,route)=>page.locator('nav [data-route="'+route+'"]').click();
    await p.goto(url);await go(p,'exams');
    await p.locator('#excelInput').setInputFiles(['class-legacy-source.xlsx','class-latest.xlsx','class-later-blank.xlsx'].map(name=>path.join(folder,name)));
    const dialog=p.waitForEvent('dialog'),click=p.locator('#batchCommit').click();
    await (await dialog).accept();await click;
    await p.locator('#batchCommit').waitFor({state:'hidden'});

    // Use fake long and short names in the real report creator.
    const long='中学2年生対象 全国学力到達度確認模擬試験 冬期講習前 実力判定特別回 第3回';
    await p.evaluate(long=>{
      exams()[0].name='学力確認模試 第1回';
      exams()[1].name='学力確認模試 第2回';
      exams()[2].name=long;
      if(!save())throw Error('Could not save synthetic fixture.');
    },long);
    const before=await p.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace)));
    await go(p,'report');
    const labels=p.locator('.paper-host .paper-exam-name');
    await labels.first().waitFor();
    assert.deepEqual(await labels.allTextContents(),['学力確認模試 第1回','学力確認模試 第2回',long]);
    assert.equal(await labels.first().evaluate(el=>el.tagName),'SPAN');
    assert.equal(await labels.last().evaluate(el=>el.tagName),'BUTTON');
    await labels.last().focus();await p.keyboard.press('Enter');
    assert.equal(await p.locator('#examNameDialogValue').innerText(),long);
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.exam-name-dialog').isVisible(),false);
    assert.equal(await labels.last().evaluate(el=>el===document.activeElement),true);
    await p.locator('#reportSaveAction').click();
    await p.locator('#openJustSavedFolder').waitFor();
    const saved=await p.evaluate(()=>archiveAll());
    assert.ok(saved.every(folder=>folder.papers.every(paper=>!paper.html.includes('paper-exam-name'))));

    const older=await browser.newContext({...options,storageState:await ctx.storageState({indexedDB:true}),serviceWorkers:'block'});
    await older.route('**/report-exam-name.*',route=>route.fulfill({body:''}));
    const old=await older.newPage();await old.goto(url);
    const open=async page=>{
      await go(page,'archive');
      await page.locator('#folderListing [data-open-folder]').last().click();
      await page.locator('#archivePreviewPaper .paper-table').waitFor();
    };
    await open(old);await open(p);
    const archive=p.locator('#archivePreviewPaper'),original=old.locator('#archivePreviewPaper');
    const getFont=loc=>loc.evaluate(el=>getComputedStyle(el).fontSize);
    await archive.locator('.paper-exam-name').first().waitFor();
    assert.equal(await getFont(archive.locator('.paper-exam-name').first()),'13px');
    assert.notEqual(await getFont(original.locator('.score-meta-cell').nth(1)),'13px');
    const widths=panel=>panel.locator('thead tr').first().locator('th').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
    assert.deepEqual(await widths(archive),await widths(original));
    assert.equal(await getFont(archive.locator('.score-points-value').first()),await getFont(original.locator('.score-points-value').first()));

    const shots=process.env.EXAM_NAME_SHOTS;
    if(shots){
      await original.locator('.paper-table').screenshot({path:path.join(shots,'模試名-変更前.png')});
      await archive.locator('.paper-table').screenshot({path:path.join(shots,'模試名-変更案.png')});
    }

    const pdf=async page=>{
      const wait=page.waitForEvent('download');
      await page.locator('#directPdfPerson').click();
      return fs.readFile(await (await wait).path());
    };
    assert.deepEqual(await pdf(p),await pdf(old));
    await p.evaluate(()=>{window.print=()=>{};});
    await p.locator('#printCurrentFolderPerson').click();
    assert.equal(await p.locator('#printRoot .paper-exam-name').count(),0);
    await p.locator('#archiveExpand').click();
    await p.setViewportSize({width:960,height:900});
    const trigger=archive.locator('button.paper-exam-name').last();
    await trigger.click();
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#archiveBrowser').evaluate(el=>el.classList.contains('archive-browser-expanded')),true);
    await p.locator('#archiveExpand').click();
    await p.locator('#archiveNext').click();
    await p.locator('#archivePreviewPaper .paper-exam-name').first().waitFor();
    assert.deepEqual(await p.evaluate(()=>archiveAll()),saved);
    assert.equal(await p.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace))),before);
    await p.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    await ctx.setOffline(true);await p.reload();await open(p);
    await p.locator('#archivePreviewPaper .paper-exam-name').first().waitFor();
    assert.deepEqual(errors,[]);
    console.log('Exam names: readable preview only, long-name dialog, unchanged widths/print/PDF/storage, and offline shell verified.');
  }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
