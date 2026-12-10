/* Only public app shell assets are cached; no Excel files, reports, or student data. */
const SHELL_CACHE='mock-exam-shell-v62';
const SHELL=['./','./index.html','./styles.css?v=43','./feature-styles.css?v=55','./proportional-display.css?v=60','./in-app-guide.css?v=61','./in-app-guide.js?v=62','./app.js?v=62','./features.js?v=61','./report-folders.js?v=54','./workspace-navigation.js?v=48','./navigation-history.js?v=48','./exam-name-editor.js?v=20','./report-exam-selection.js?v=51','./report-save-feedback.js?v=21','./elementary-support.js?v=52','./direct-pdf-download.js?v=54','./score-points.js?v=52','./archive-browser.js?v=54','./score-analysis.js?v=61','./class-filter.js?v=54','./roster-exam.js?v=62','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(SHELL_CACHE).then(cache=>cache.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('mock-exam-shell-')&&key!==SHELL_CACHE).map(key=>caches.delete(key)))));self.clients.claim()});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
 event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();caches.open(SHELL_CACHE).then(cache=>cache.put(event.request,copy)).catch(()=>{})}return response}).catch(()=>caches.match(event.request)));
});