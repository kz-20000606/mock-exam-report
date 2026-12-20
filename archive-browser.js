'use strict';
/* Fast saved report browser: preview snapshots in-place; no IndexedDB writes. */
(() => {
 let search='',expanded=false,bulk=false,folderKey=null,lastPaperId=null,previewSubject='',previewSubjectLabel='';
 const sameFolder=folder=>{
  if(folderKey===folder.id)return;
  folderKey=folder.id;search='';expanded=false;bulk=false;lastPaperId=null;previewSubject=previewSubjectLabel='';
 };
 const normalized=html=>typeof window.normalizeReportScoreColumns==='function'
   ?window.normalizeReportScoreColumns(html):html;
 function getVisible(folder){
  const q=norm(search.trim());
  return archiveClassPapers(folder).filter(p=>norm(p.name).includes(q));
 }
 function shown(folder){
  const visible=getVisible(folder);
  return visible.find(p=>p.id===openedReportStudentId)||visible[0]||null;
 }
 function paperContent(paper){
  const html=normalized(paper.html);
  return previewSubject?archivedSubjectPreview(archiveSubjectModel(html),previewSubject):html;
 }
 function subjectOptions(paper){
  if(!paper)return '';
  const choices=archiveSubjectModel(normalized(paper.html)).choices;
  if(!choices.size&&!previewSubject)return '';
  return '<label class="archive-subject-filter">表示科目 <select class="field" id="archiveSubjectFilter"><option value="">すべて表示</option>'+
   [...choices].map(([k,name])=>'<option value="'+k+'" '+(k===previewSubject?'selected':'')+'>'+escapeHTML(name)+'</option>').join('')+
   (previewSubject&&!choices.has(previewSubject)?'<option value="'+previewSubject+'" selected disabled>'+escapeHTML(previewSubjectLabel)+'（保存なし）</option>':'')+
   '</select><small>画面のみ。印刷・PDFは保存時の内容です。</small></label>';
 }
 function bindSubjectChoice(paper){
  const select=document.getElementById('archiveSubjectFilter');
  if(!select||!paper)return;
  select.onchange=()=>{
   previewSubject=select.value;
   previewSubjectLabel=select.selectedOptions[0]?.textContent||'';
   document.getElementById('archivePreviewPaper').innerHTML=paperContent(paper);
  };
 }
 const originalPreview=archivePreview;
 archivePreview=function(){
  const folder=currentFolder();
  if(!folder)return originalPreview();
  sameFolder(folder);
  if(bulk){
   openedReportStudentId=null;
   return '<div class="archive-bulk-return"><button class="btn" type="button" id="archiveBrowseMode">← 一覧＋プレビューに戻る</button></div>'+folderContentsMarkup(folder);
  }
  if(!folder.papers.length)return originalPreview();
  const visible=getVisible(folder);
  const selected=visible.find(p=>p.id===openedReportStudentId)||visible[0]||null;
  openedReportStudentId=selected?.id??null;
  const index=visible.indexOf(selected);
  const classCount=archiveClassPapers(folder).length;
  return '<div class="archive-browser'+(expanded?' archive-browser-expanded':'')+'" id="archiveBrowser">'+
   '<div class="archive-browser-header"><button class="btn small" id="backToFolders" type="button">← セット一覧</button>'+
   '<div class="archive-browser-title"><strong>'+escapeHTML(folder.title)+'</strong><span>'+(archiveClassChoice()?classCount+' / ':'')+folder.papers.length+'名 ／ '+escapeHTML(folderDate(folder.createdAt))+'</span></div>'+
   '<button class="btn small" id="archiveBulkMode" type="button">複数選択・一括印刷</button></div>'+
   '<div class="archive-browser-grid">'+
   '<aside class="archive-person-panel" aria-label="生徒一覧"><label for="archiveFilterInput">生徒を検索</label>'+
   '<input class="field" type="search" id="archiveFilterInput" placeholder="氏名で検索" autocomplete="off" value="'+escapeHTML(search)+'">'+archiveClassMarkup('archiveBrowserClass',folder.papers)+
   '<div class="archive-person-list" id="archivePersonList" role="list">'+
   visible.map((p,i)=>'<button type="button" class="archive-person-item'+(p.id===selected?.id?' is-current':'')+'" data-archive-paper="'+escapeHTML(p.id)+'" role="listitem" aria-current="'+(p.id===selected?.id?'true':'false')+'">'+
      '<span>'+escapeHTML(p.name)+'</span><small>'+(i+1)+'</small></button>').join('')+
   '</div><p id="archiveNoMatches" class="muted tiny" '+(visible.length?'hidden':'')+'>該当する生徒はいません。</p></aside>'+
   '<section class="archive-preview-panel" aria-label="成績表プレビュー">'+
   '<div class="archive-preview-toolbar"><div class="archive-preview-heading"><strong id="archiveActiveName">'+escapeHTML(selected?.name??'該当する生徒はいません')+'</strong><span id="archivePosition">'+(index+1)+' / '+visible.length+'名</span></div>'+
   '<div class="archive-preview-actions"><button class="btn small" id="archivePrev" type="button">← 前へ</button>'+
   '<button class="btn small" id="archiveNext" type="button">次へ →</button>'+
   '<button class="btn small" id="archiveExpand" type="button" aria-pressed="'+expanded+'">'+(expanded?'縮小表示':'拡大表示')+'</button>'+
   '<button class="btn small primary" id="printCurrentFolderPerson" type="button" '+(selected?'':'disabled')+'>個別印刷</button></div></div>'+
   '<div id="archiveSubjectControls">'+subjectOptions(selected)+'</div>'+
   '<div class="archive-paper-scroller" id="archivePaperScroller"><div id="archivePreviewPaper" class="saved-paper-host">'+(selected?paperContent(selected):'')+'</div></div>'+
   '<p class="archive-browser-hint">生徒名をクリックするか、← → キーで成績表を切り替えられます。</p>'+
   '</section></div></div>';
 };
 function refreshNavigation(folder){
  const papers=getVisible(folder),current=shown(folder),i=papers.findIndex(p=>p.id===current?.id);
  const prev=document.getElementById('archivePrev'),next=document.getElementById('archiveNext');
  if(prev)prev.disabled=i<=0;
  if(next)next.disabled=i<0||i>=papers.length-1;
  const noMatches=document.getElementById('archiveNoMatches');
  if(noMatches)noMatches.hidden=!!papers.length;
 }
 function switchPaper(paperId){
  const folder=currentFolder();
  const visible=folder?getVisible(folder):[];
  const paper=visible.find(p=>p.id===paperId);
  if(!paper||!document.getElementById('archiveBrowser'))return;
  openedReportStudentId=paper.id;lastPaperId=paper.id;
  const host=document.getElementById('archivePreviewPaper');
  if(host)host.innerHTML=paperContent(paper);
  const controls=document.getElementById('archiveSubjectControls');
  if(controls)controls.innerHTML=subjectOptions(paper);
  bindSubjectChoice(paper);
  const title=document.getElementById('archiveActiveName');
  if(title)title.textContent=paper.name;
  const counter=document.getElementById('archivePosition');
  if(counter)counter.textContent=(visible.indexOf(paper)+1)+' / '+visible.length+'名';
  document.querySelectorAll('[data-archive-paper]').forEach(b=>{
   const active=b.dataset.archivePaper===paper.id;
   b.classList.toggle('is-current',active);
   b.setAttribute('aria-current',String(active));
  });
  // The old print handler resolves currentPaper() at click time.
  // The direct PDF handler is rebound to this snapshot, never to the previous one.
  const pdf=document.getElementById('directPdfPerson');
  if(pdf&&typeof window.downloadArchivedIndividualPDF==='function'){
    pdf.onclick=()=>window.downloadArchivedIndividualPDF(folder,paper);
  }
  const item=[...document.querySelectorAll('[data-archive-paper]')].find(b=>b.dataset.archivePaper===paper.id);
  if(item&&!item.hidden)item.scrollIntoView({block:'nearest'});
  refreshNavigation(folder);
 }
 function navigate(step){
  const folder=currentFolder();if(!folder)return;
  const list=getVisible(folder),index=list.findIndex(p=>p.id===openedReportStudentId);
  const target=list[index+step];
  if(target)switchPaper(target.id);
 }
 const originalBind=bindFolderHandlers;
 bindFolderHandlers=function(){
  originalBind();
  const folder=currentFolder();
  if(!folder)return;
  if(bulk){
    const back=document.getElementById('archiveBrowseMode');
    if(back)back.onclick=()=>{
      bulk=false;openedReportStudentId=folder.papers.find(p=>p.id===lastPaperId)?.id||folder.papers[0]?.id||null;
      renderArchiveView();
    };
    document.querySelectorAll('[data-view-folder-person]').forEach(button=>{
      button.onclick=()=>{bulk=false;search='';openedReportStudentId=button.dataset.viewFolderPerson;renderArchiveView()};
    });
    return;
  }
  const browser=document.getElementById('archiveBrowser');if(!browser)return;
  const current=shown(folder);
  if(current)lastPaperId=current.id;
  bindSubjectChoice(current);
  bindWorkspaceClassChoice('archiveBrowserClass',archiveClassFilters,()=>{
    reportFolderChecked.clear();openedReportStudentId=null;lastPaperId=null;renderArchiveView();
  });
  const searchInput=document.getElementById('archiveFilterInput');
  if(searchInput)searchInput.oninput=()=>{
    search=searchInput.value;
    const caret=searchInput.selectionStart;
    renderArchiveView();
    const nextSearch=document.getElementById('archiveFilterInput');
    if(nextSearch){nextSearch.focus();nextSearch.setSelectionRange(caret,caret);}
  };
  document.querySelectorAll('[data-archive-paper]').forEach(b=>{
    b.onclick=()=>switchPaper(b.dataset.archivePaper);
  });
  const prev=document.getElementById('archivePrev'),next=document.getElementById('archiveNext');
  if(prev)prev.onclick=()=>navigate(-1);
  if(next)next.onclick=()=>navigate(1);
  const expand=document.getElementById('archiveExpand');
  if(expand)expand.onclick=()=>{
    expanded=!expanded;
    browser.classList.toggle('archive-browser-expanded',expanded);
    expand.textContent=expanded?'縮小表示':'拡大表示';
    expand.setAttribute('aria-pressed',String(expanded));
  };
  const bulkBtn=document.getElementById('archiveBulkMode');
  if(bulkBtn)bulkBtn.onclick=()=>{bulk=true;lastPaperId=openedReportStudentId;renderArchiveView()};
  const pdf=document.getElementById('directPdfPerson');
  if(pdf&&current&&typeof window.downloadArchivedIndividualPDF==='function'){
    pdf.onclick=()=>window.downloadArchivedIndividualPDF(folder,current);
  }
  refreshNavigation(folder);
 };
 document.addEventListener('keydown',event=>{
  if(route!=='archive'||!document.getElementById('archiveBrowser'))return;
  if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  const target=event.target;
  if(target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName))return;
  if(event.key==='Escape'&&expanded){
    expanded=false;document.getElementById('archiveBrowser')?.classList.remove('archive-browser-expanded');
    const button=document.getElementById('archiveExpand');
    if(button){button.textContent='拡大表示';button.setAttribute('aria-pressed','false');}
  }else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
    event.preventDefault();
    navigate(event.key==='ArrowLeft'?-1:1);
  }
 });
})();
