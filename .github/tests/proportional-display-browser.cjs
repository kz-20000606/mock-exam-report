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
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'exam-display-demo-'));
  try{
    execFileSync('python',[path.join(__dirname,'generate-dummy-exams.py'),folder]);
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).on('error',reject));
    browser=await chromium.launch(process.env.TEST_CHROMIUM_EXECUTABLE?{executablePath:process.env.TEST_CHROMIUM_EXECUTABLE}:{channel:'chrome'});
    const ctx=await browser.newContext({acceptDownloads:true,timezoneId:'Asia/Tokyo',viewport:{width:2400,height:1100}});
    const p=await ctx.newPage(),errors=[];
    p.setDefaultTimeout(9000);p.on('pageerror',error=>errors.push(String(error)));
    const go=r=>p.locator('nav [data-route="'+r+'"]').click();
    const css=async on=>{
      await p.evaluate(enabled=>{document.querySelector('link[href*="proportional-display.css"]').disabled=!enabled;},on);
      await p.waitForFunction(enabled=>{
        const scaled=Number(getComputedStyle(document.querySelector('.app')).zoom)>1;
        return scaled===(enabled&&matchMedia('screen and (min-width:1920px)').matches);
      },on);
    };
    const measure=selectors=>p.evaluate(list=>Object.fromEntries(list.map(sel=>{
      const r=document.querySelector(sel).getBoundingClientRect();return [sel,[r.width,r.height]];
    })),selectors);
    const fits=()=>p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
    const url='http://127.0.0.1:'+server.address().port+'/';
    await p.goto(url);await go('exams');
    await p.locator('#excelInput').setInputFiles(['class-legacy-source.xlsx','class-latest.xlsx','class-later-blank.xlsx'].map(name=>path.join(folder,name)));
    const dialog=p.waitForEvent('dialog'),click=p.locator('#batchCommit').click();await (await dialog).accept();await click;
    await p.locator('#batchCommit').waitFor({state:'hidden'});
    const before=await p.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace)));
    await go('report');await p.locator('#reportSaveAction').click();await p.locator('#openJustSavedFolder').waitFor();
    const saved=await p.evaluate(()=>archiveAll());

    const archive=async()=>{
      await go('archive');
      if(!await p.locator('#archiveBrowser').count())await p.locator('#folderListing [data-open-folder]').last().click();
      await p.locator('#archivePreviewPaper .paper-table').waitFor();
    };
    for(const [route,extra] of Object.entries({
      home:'.summary-grid',students:'#appView table',exams:'#appView table',report:'.paper-host .report-paper',
      analysis:'.analysis-layout',archive:'#archivePreviewPaper .report-paper',settings:'#appView .section'
    })){
      if(route==='archive')await archive();else await go(route);
      const els=['.sidebar nav button','.topbar',extra];
      await css(false);
      const basic=await measure(els);
      if(process.env.SCALE_SHOTS&&route==='archive')
        await p.screenshot({path:path.join(process.env.SCALE_SHOTS,'全画面-変更前.png')});
      await css(true);
      const enlarged=await measure(els);
      for(const sel of els){
        for(const axis of [0,1]){
          assert.ok(Math.abs(enlarged[sel][axis]/basic[sel][axis]-1.1)<0.025,JSON.stringify({route,sel,axis,basic,enlarged}));
        }
      }
      assert.equal(await fits(),true,route);
      if(process.env.SCALE_SHOTS&&route==='archive')
        await p.screenshot({path:path.join(process.env.SCALE_SHOTS,'全画面-等倍比拡大案.png')});
    }

    await archive();
    await p.locator('#archiveExpand').click();
    assert.equal(await fits(),true);
    await p.locator('#archiveExpand').click();
    for(const width of [960,1440,1920,2050]){
      await p.setViewportSize({width,height:1060});
      assert.equal(await fits(),true,width);
      const els=['.sidebar nav button','#archivePreviewPaper .paper-table'];
      const a=await measure(els);
      await css(false);const b=await measure(els);await css(true);
      if(width<1890)assert.deepEqual(a,b,width);
    }
    await p.setViewportSize({width:2400,height:1100});
    const pdf=async()=>{
      const wait=p.waitForEvent('download');await p.locator('#directPdfPerson').click();return fs.readFile(await (await wait).path());
    };
    const zoomed=await pdf();
    await css(false);assert.deepEqual(await pdf(),zoomed);await css(true);
    await p.evaluate(()=>{window.print=()=>{};});
    await p.locator('#printCurrentFolderPerson').click();
    await p.emulateMedia({media:'print'});
    assert.equal(await p.locator('.app').evaluate(el=>getComputedStyle(el).zoom),'1');
    await p.emulateMedia({media:'screen'});
    assert.equal(await p.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace))),before);
    assert.deepEqual(await p.evaluate(()=>archiveAll()),saved);
    await p.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    await ctx.setOffline(true);await p.reload();
    await css(true);
    assert.deepEqual(errors,[]);
    console.log('All views scale proportionally; split widths, print, PDF, saved data and offline shell unchanged.');
  }finally{await browser?.close();server.close();await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
