'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),os=require('node:os'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
  try{
    const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    if(!/^(?:[a-z-]+\.(?:js|css|html|webmanifest)|icons\/[a-z0-9-]+\.png)$/.test(file))throw Error('Not an app asset.');
    res.setHeader('Content-Type',types[path.extname(file)]);
    res.end(await fs.readFile(path.join(root,file)));
  }catch(_){res.writeHead(404).end();}
});
(async()=>{
  const dummy=await fs.mkdtemp(path.join(os.tmpdir(),'exam-layout-'));
  let browser;
  try{
    execFileSync('python',[path.join(__dirname,'generate-dummy-exams.py'),dummy]);
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).on('error',reject));
    browser=await chromium.launch(process.env.TEST_CHROMIUM_EXECUTABLE?{executablePath:process.env.TEST_CHROMIUM_EXECUTABLE}:{channel:'chrome'});
    const ctx=await browser.newContext({acceptDownloads:true,timezoneId:'Asia/Tokyo',viewport:{width:1920,height:1080}});
    const p=await ctx.newPage(),errors=[];
    p.setDefaultTimeout(9000);
    p.on('pageerror',error=>errors.push(String(error)));
    const go=route=>p.locator('nav [data-route="'+route+'"]').click();
    const css=async on=>{
      await p.evaluate(enabled=>{document.querySelector('link[href*="wide-layout.css"]').disabled=!enabled;},on);
      await p.waitForFunction(enabled=>{
        const active=Boolean(getComputedStyle(document.querySelector('.main')).getPropertyValue('--wide-gutter').trim());
        return active===(enabled&&matchMedia('screen and (min-width:1600px)').matches);
      },on);
    };
    const snapshot=()=>p.evaluate(()=>{
      const bounds=q=>{
        const el=document.querySelector(q);
        if(!el)return null;
        const r=el.getBoundingClientRect();
        return [r.left,r.right,r.width,r.height,el.scrollWidth];
      };
      return Object.fromEntries(['.sidebar','.main','.topbar','#appView','#appView > .section',
        '.table-wrap','.analysis-layout','.analysis-controls','.report-layout','.archive-browser-grid',
        '.archive-preview-panel','.archive-paper-scroller .report-paper'].map(q=>[q,bounds(q)]));
    });
    const gutters=()=>p.evaluate(()=>{
      const side=document.querySelector('.sidebar').getBoundingClientRect();
      const bar=document.querySelector('.topbar').getBoundingClientRect();
      return [bar.left-side.right,document.documentElement.clientWidth-bar.right,document.documentElement.scrollWidth-document.documentElement.clientWidth];
    });
    const shots=process.env.EXAM_LAYOUT_SHOTS;
    await p.goto('http://127.0.0.1:'+server.address().port+'/');
    await go('exams');
    await p.locator('#excelInput').setInputFiles(['class-legacy-source.xlsx','class-latest.xlsx','class-later-blank.xlsx'].map(file=>path.join(dummy,file)));
    const confirm=p.waitForEvent('dialog'),clicked=p.locator('#batchCommit').click();
    await (await confirm).accept();await clicked;
    await p.locator('#batchCommit').waitFor({state:'hidden'});
    const persisted=await p.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace)));
    await go('report');
    await p.locator('#reportSaveAction').click();
    await p.locator('#openJustSavedFolder').waitFor();
    const archiveStored=await p.evaluate(()=>archiveAll());

    const wideByRoute=new Map();
    for(const width of [960,1440,1920,2560,3200]){
      await p.setViewportSize({width,height:1080});
      for(const route of ['home','students','exams','analysis','report','archive','settings']){
        await go(route);
        if(route==='archive'){
          const folder=p.locator('#folderListing [data-open-folder]').last();
          if(await p.locator('#archiveBrowser').count()===0)await folder.click();
          await p.locator('#archivePreviewPaper .report-paper').waitFor();
        }
        await css(false);
        const previous=await snapshot();
        if(shots&&width===2560&&route==='archive'&&process.env.EXAM_OLD_CSS){
          const older=await p.addStyleTag({path:process.env.EXAM_OLD_CSS});
          await p.screenshot({path:path.join(shots,'before.png')});
          await older.evaluate(el=>el.remove());
        }
        await css(true);
        const now=await snapshot();
        if(width<1600){
          for(const key of Object.keys(now))assert.deepEqual(now[key],previous[key],width+' '+route+' '+key);
        }else{
          const [left,right,overflow]=await gutters();
          assert.ok(left>=32&&left<=48&&right>=32,width+' '+route+' gutters: '+[left,right]);
          assert.equal(overflow,0,width+' '+route+' page overflow');
          assert.ok(now['.main'][2]<=1580);
          if(width===1920)wideByRoute.set(route,now);
          if(width===3200){
            const recent=wideByRoute.get(route);
            for(const sel of ['.analysis-layout','.report-layout','.archive-preview-panel','#appView > .section']){
              if(now[sel])assert.ok(Math.abs(now[sel][2]-recent[sel][2])<8,route+' '+sel+' stretches on a large monitor');
            }
          }
          if(route==='settings')assert.ok(now['#appView > .section'][2]<=980);
          if(route==='analysis')assert.ok(now['.analysis-controls'][2]<now['.analysis-layout'][2]);
          if(route==='archive'&&width===2560){
            assert.ok(now['.archive-preview-panel'][2]<=1140);
            const geometry=await p.locator('#archivePreviewPaper .report-paper').evaluate(paper=>{
              const box=sel=>paper.querySelector(sel).getBoundingClientRect();
              return {gap:paper.querySelectorAll('.chart-box').length>1?paper.querySelectorAll('.chart-box')[1].getBoundingClientRect().left-box('.chart-box').right:0,
                scoreWidth:box('.score-dual-table').width,axisHeight:box('.chart-box svg').height};
            });
            assert.ok(geometry.gap<=20);
            assert.ok(geometry.scoreWidth>=850&&geometry.scoreWidth<=1100);
            assert.ok(geometry.axisHeight<=270);
          }
        }
        if(shots&&(width===1920||width===2560))await p.screenshot({path:path.join(shots,width+'-'+route+'.png')});
      }
    }

    await go('archive');
    await p.locator('#archivePreviewPaper .report-paper').waitFor();
    const pdf=async()=>{
      const event=p.waitForEvent('download');
      await p.locator('#directPdfPerson').click();
      return fs.readFile(await (await event).path());
    };
    await css(false);
    const originalPdf=await pdf();
    await css(true);
    const widePdf=await pdf();
    assert.deepEqual(widePdf,originalPdf);
    await p.evaluate(()=>{window.print=()=>{};});
    await p.locator('#printCurrentFolderPerson').click();
    await p.emulateMedia({media:'print'});
    const printGeometry=()=>p.locator('#printRoot .report-paper').evaluate(el=>{
      const s=getComputedStyle(el);return [s.width,s.height,s.padding,s.fontSize,s.aspectRatio];
    });
    const widePrint=await printGeometry();
    await css(false);
    assert.deepEqual(await printGeometry(),widePrint);
    await p.emulateMedia({media:'screen'});
    await css(true);
    assert.equal(await p.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace))),persisted);
    assert.deepEqual(await p.evaluate(()=>archiveAll()),archiveStored);

    await p.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    await ctx.setOffline(true);
    await p.reload();
    assert.ok((await gutters())[0]<=48);
    assert.deepEqual(errors,[]);
    console.log('Wide layout: all routes, half-sized windows unchanged, print and direct PDF unchanged, saved data and offline shell verified.');
  }finally{await browser?.close();server.close();await fs.rm(dummy,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
