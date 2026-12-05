'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../..'), META='mock-exam-workspaces-v2', ACTIVE='mock-exam-active-workspace-v2', KEY='mock-exam-workspace-v2:';
const A='2026:中2', B='2026:中3', C='2025:中1';
const filetypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
 try{
   const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!/^(?:[a-z-]+\.(?:js|css|html|webmanifest)|icons\/[a-z0-9-]+\.png)$/.test(file))throw Error('No asset.');
   const bytes=await fs.readFile(path.join(ROOT,file));
   res.setHeader('Content-Type',filetypes[path.extname(file)]);res.end(bytes);
 }catch(_){res.writeHead(404).end();}
});
const fake=(id,name)=>({students:[{id,name}],exams:[],scores:[],comments:{},settings:{commentMode:false}});
const originalA=fake('dummy-a','検証用・中2'),originalB=fake('dummy-b','検証用・中3'), originalC=fake('dummy-c','検証用・旧年度');
const oldReport={id:'old-report',workspace:A,name:'架空の保存済み成績表',html:'<p>旧版</p>'};
const newReport={id:'new-folder',kind:'report-folder',workspace:B,title:'ダミーセット',papers:[{id:'dummy-paper',html:'<p>新版</p>'}]};
const validBackup={type:'mock-exam-report-backup',version:2,activeWorkspace:B,workspaces:{[A]:fake('restored-a','復元した中2'),[B]:fake('restored-b','復元した中3')},reports:[newReport]};

(async()=>{
 await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).on('error',j));
 let browser;
 try{
   browser=await chromium.launch(process.env.TEST_CHROMIUM_EXECUTABLE?{executablePath:process.env.TEST_CHROMIUM_EXECUTABLE}:{channel:'chrome'});
   const url='http://127.0.0.1:'+server.address().port+'/';
   const errors=[];
   const open=async({active=A,broken=false,orphan=false}={})=>{
     const ctx=await browser.newContext({acceptDownloads:true});
     await ctx.addInitScript(seed=>{
       if(location.origin!==seed.origin||sessionStorage.getItem('initialized-dummy'))return;
       sessionStorage.setItem('initialized-dummy','1');
       for(const [key,value] of Object.entries(seed.local))localStorage.setItem(key,value);
     },{origin:new URL(url).origin,local:{
       [ACTIVE]:active,[META]:JSON.stringify(orphan?[A,B]:[A,B,C]),
       [KEY+A]:JSON.stringify(originalA),[KEY+B]:broken?'{unreadable-dummy':JSON.stringify(originalB),[KEY+C]:JSON.stringify(originalC)
     }});
     const p=await ctx.newPage();p.setDefaultTimeout(6500);
     p.on('pageerror',e=>errors.push(String(e)));
     await p.goto(url);
     await p.evaluate(r=>archivePutMany([r]),oldReport);
     return [ctx,p];
   };
   const local=p=>p.evaluate(({META,ACTIVE,KEY})=>Object.fromEntries(Object.keys(localStorage).filter(k=>k===META||k===ACTIVE||k.startsWith(KEY)).sort().map(k=>[k,localStorage.getItem(k)])),{META,ACTIVE,KEY});
   const archive=p=>p.evaluate(()=>archiveAll());
   const nav=(p,r)=>p.locator('nav [data-route="'+r+'"]').click();
   const restore=async(p,data,{confirmation=true,accept=true}={})=>{
     const before=confirmation?p.waitForEvent('dialog'):null;
     const loading=p.locator('#backupInput').setInputFiles({name:'dummy-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
     if(before){const d=await before;await (accept?d.accept():d.dismiss());}
     await loading;
   };
   const alert=(p,re)=>p.locator('#alerts').getByText(re).waitFor();

   const [corrupt,p]=await open({broken:true});
   const original=await local(p);
   await nav(p,'students');
   await p.locator('#studentGradeFilter').selectOption('中3');
   await alert(p,/中3.*保存データを読み込めません/);
   assert.deepEqual(await p.evaluate(()=>[activeWorkspace,state.students[0]?.name]),[A,originalA.students[0].name]);
   assert.equal(await p.locator('#studentGradeFilter').inputValue(),'中2');
   assert.deepEqual(await local(p),original);
   await nav(p,'settings');
   await p.locator('[data-action="backup"]').click();
   await alert(p,/バックアップの作成に失敗しました/);
   assert.deepEqual(await local(p),original);
   await corrupt.close();

   const [startup,q]=await open({broken:true,active:B});
   await q.locator('#workspaceReadNotice').waitFor();
   assert.deepEqual(await q.evaluate(()=>[activeWorkspace,state.students.length,save()]),[B,0,false]);
   assert.equal((await local(q))[KEY+B],'{unreadable-dummy');
   await nav(q,'students');
   await q.locator('#studentGradeFilter').selectOption('中2');
   assert.equal(await q.locator('#workspaceReadNotice').isVisible(),false);
   assert.equal(await q.evaluate(()=>state.students[0]?.name),originalA.students[0].name);
   assert.equal((await local(q))[KEY+B],'{unreadable-dummy');
   await startup.close();

   const [readonly,ro]=await open({orphan:true});
   const beforeExport=await local(ro);
   await ro.evaluate(()=>{state.students[0].name='画面上だけの変更';});
   await nav(ro,'settings');
   const pending=ro.waitForEvent('download');
   await ro.locator('[data-action="backup"]').click();
   const dl=await pending;
   const exported=JSON.parse(await fs.readFile(await dl.path(),'utf8'));
   assert.deepEqual(exported.workspaces[A],originalA);
   assert.deepEqual(exported.workspaces[C],originalC);
   assert.deepEqual(exported.reports,[oldReport]);
   assert.deepEqual(await local(ro),beforeExport);
   const beforeSwitch=await local(ro);
   await ro.locator('#workspaceGrade').selectOption('中3');
   assert.equal(await ro.evaluate(()=>state.students[0]?.name),originalB.students[0].name);
   const afterSwitch=await local(ro);
   for(const key of [KEY+A,KEY+B,KEY+C,META])assert.equal(afterSwitch[key],beforeSwitch[key]);
   await readonly.close();
   console.log('Workspace loading, selector, file export, and normal grade switching are read-only for saved grades.');

   const [bad,invalid]=await open();
   const beforeBad=await local(invalid);
   await restore(invalid,{...validBackup,reports:[newReport,{id:'broken-report'}]},{confirmation:false});
   await alert(invalid,/成績表の内容が不正/);
   assert.deepEqual(await local(invalid),beforeBad);
   assert.deepEqual(await archive(invalid),[oldReport]);
   await bad.close();

   const [aborting,failPut]=await open();
   const beforePut=await local(failPut);
   await failPut.evaluate(()=>{
     const real=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value,...args){
       if(value.id==='new-folder')throw new Error('テスト用：成績表書き込み失敗');
       return real.call(this,value,...args);
     };
   });
   await restore(failPut,validBackup);
   await alert(failPut,/復元に失敗しました.*成績表書き込み失敗/);
   assert.deepEqual(await archive(failPut),[oldReport]);
   assert.deepEqual(await local(failPut),beforePut);
   await aborting.close();

   const [quota,failing]=await open({orphan:true});
   const beforeQuota=await local(failing);
   await failing.evaluate(({key})=>{
     const ordinary=Storage.prototype.setItem;
     Storage.prototype.setItem=function(k,v){
       if(this===localStorage&&k===key&&v.includes('restored-b'))throw new DOMException('テスト用：容量不足','QuotaExceededError');
       return ordinary.call(this,k,v);
     };
   },{key:KEY+B});
   await restore(failing,validBackup);
   await alert(failing,/復元に失敗しました.*容量不足/);
   assert.deepEqual(await local(failing),beforeQuota);
   assert.deepEqual(await archive(failing),[oldReport]);
   await quota.close();

   const [later,abortAfterLocal]=await open();
   const beforeLate=await local(abortAfterLocal);
   await abortAfterLocal.evaluate(({active,grade})=>{
     const get=IDBDatabase.prototype.transaction, write=Storage.prototype.setItem;
     let latest=null;
     IDBDatabase.prototype.transaction=function(stores,mode,...rest){
       const tx=get.call(this,stores,mode,...rest);
       if(stores==='reports'&&mode==='readwrite')latest=tx;
       return tx;
     };
     Storage.prototype.setItem=function(k,v){
       const result=write.call(this,k,v);
       if(this===localStorage&&k===active&&v===grade)queueMicrotask(()=>latest.abort());
       return result;
     };
   },{active:ACTIVE,grade:B});
   await restore(abortAfterLocal,validBackup);
   await alert(abortAfterLocal,/復元に失敗しました/);
   assert.deepEqual(await local(abortAfterLocal),beforeLate);
   assert.deepEqual(await archive(abortAfterLocal),[oldReport]);
   await later.close();
   console.log('Invalid backup, failed report write, local storage quota, and transaction abort all preserve previous data.');

   const [good,ok]=await open({orphan:true});
   await restore(ok,{type:'mock-exam-report-backup',version:1,data:fake('legacy','旧形式テスト')});
   await alert(ok,/バックアップを復元しました/);
   assert.deepEqual(await archive(ok),[oldReport]);
   assert.equal(await ok.evaluate(()=>state.students[0]?.id),'legacy');
   await restore(ok,validBackup,{accept:false});
   assert.deepEqual(await archive(ok),[oldReport]);
   assert.equal(await ok.evaluate(()=>state.students[0]?.id),'legacy');
   await restore(ok,validBackup);
   await alert(ok,/バックアップを復元しました/);
   assert.deepEqual(await archive(ok),[newReport]);
   assert.deepEqual(await ok.evaluate(()=>[activeWorkspace,state.students[0]?.id]),[B,'restored-b']);
   assert.deepEqual(JSON.parse((await local(ok))[KEY+C]),originalC);
   await ok.evaluate(()=>navigator.serviceWorker.register('./sw.js'));
   await ok.waitForFunction(()=>!!navigator.serviceWorker.controller);
   await good.setOffline(true);await ok.reload();
   assert.deepEqual(await ok.evaluate(()=>[activeWorkspace,state.students[0]?.id]),[B,'restored-b']);
   assert.deepEqual(await archive(ok),[newReport]);
   await good.close();
   assert.deepEqual(errors,[]);
   console.log('Valid old and current backups, cancellation, unaffected grades and offline reload all passed.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
