'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http');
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
  try {
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).on('error',reject));
    const exe=process.env.TEST_CHROMIUM_EXECUTABLE;
    browser=await chromium.launch(exe ? {executablePath:exe} : {channel:'chrome'});
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    const page=await context.newPage(),errors=[];
    page.setDefaultTimeout(9000);
    page.on('pageerror',error=>errors.push(String(error)));
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await page.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js')});
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    const go=name=>page.locator('nav [data-route="'+name+'"]').click();
    const state=()=>page.evaluate(()=>localStorage.getItem(storageKey(activeWorkspace)));
    const before=await state();
    await go('guide');
    assert.equal(await page.locator('h1').textContent(),'使い方');
    assert.equal(await page.locator('#workspaceControlHost').count(),0);
    assert.match(await page.locator('.app-guide').innerText(),/Excelを取り込む[\s\S]*成績表を作る[\s\S]*成績分析の見方[\s\S]*クラスだけ補完[\s\S]*バックアップ/);
    await page.getByRole('button',{name:'成績分析へ',exact:true}).click();
    assert.equal(await page.locator('h1').textContent(),'成績分析');
    const summary=page.locator('#analysisGuide summary'),rules=page.locator('#analysisGuide .analysis-guide-body');
    assert.equal(await rules.isVisible(),false);
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await rules.isVisible(),true);
    assert.match(await rules.innerText(),/継続上昇・下降[\s\S]*長期上昇・下降傾向[\s\S]*乱高下/);
    assert.match(await rules.innerText(),/上昇幅が 5 以上/);
    await page.locator('#analysisThresholdPanel summary').click();
    const input=page.locator('input[data-threshold="up"]');
    await input.fill('6');
    await input.press('Tab');
    await page.waitForFunction(()=>document.querySelector('#analysisGuide .analysis-guide-body').innerText.includes('上昇幅が 6 以上'));
    assert.equal(await rules.isVisible(),true);
    await page.locator('#analysisResetThresholds').click();
    await page.waitForFunction(()=>document.querySelector('#analysisGuide .analysis-guide-body').innerText.includes('上昇幅が 5 以上'));
    await page.getByRole('button',{name:'← 戻る'}).click();
    await page.waitForFunction(()=>document.querySelector('h1').textContent==='使い方');
    assert.equal(await state(),before);
    if(process.env.GUIDE_SHOTS)await page.screenshot({path:path.join(process.env.GUIDE_SHOTS,'使い方.png'),fullPage:true});
    await page.setViewportSize({width:960,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await context.setOffline(true);
    await page.reload();
    await go('guide');
    await page.getByRole('button',{name:'成績分析へ',exact:true}).click();
    await summary.click();
    assert.equal(await rules.isVisible(),true);
    if(process.env.GUIDE_SHOTS)await page.screenshot({path:path.join(process.env.GUIDE_SHOTS,'判定の見方.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('In-app guide: navigation, keyboard, live thresholds, split view, unchanged data, offline OK');
  } finally {
    if(browser)await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
