// Serves ONLY single-stub/*.html at /portal/<page>.html: any other /portal/ file is a 404, so a page that still
// needs a separate file shows up in the request list. Screenshots each screen and lists errors.
const {chromium}=require('playwright');const http=require('http');const fs=require('fs');const path=require('path');
const dir=path.join(__dirname,'..','single-stub');const hits=[];
const srv=http.createServer((q,r)=>{const p=q.url.split('?')[0];
 if(p.startsWith('/.netlify/')){r.writeHead(200,{'content-type':'application/json'});return r.end('{}')}
 const m=p.match(/^\/portal\/([a-z]+)\.html$/);if(m&&fs.existsSync(path.join(dir,m[1]+'.html'))){r.writeHead(200,{'content-type':'text/html'});return r.end(fs.readFileSync(path.join(dir,m[1]+'.html')))}
 hits.push(p);r.writeHead(404);r.end()}).listen(0,async()=>{
 const port=srv.address().port;const b=await chromium.launch();
 for(const [name,url] of [['signin','/portal/index.html'],['signup','/portal/signup.html'],['reset','/portal/reset.html'],['overview','/portal/dashboard.html#/overview'],['analytics','/portal/dashboard.html#/analytics'],['request','/portal/dashboard.html#/requests/r1'],['billing','/portal/dashboard.html#/billing'],['admin','/portal/admin.html?admin']]){
  const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.route(/googletagmanager/,r=>r.fulfill({contentType:'text/javascript',body:''}));
  await p.goto(`http://127.0.0.1:${port}${url}`,{waitUntil:'networkidle'});await p.waitForTimeout(900);
  const info=await p.evaluate(()=>({h:(document.querySelector('.view:not([hidden]) h1, .view:not([hidden]) h2, .adm-view h1, main h1')||{}).textContent?.trim().slice(0,40),font:getComputedStyle(document.body).fontFamily.split(',')[0],btn:getComputedStyle(document.querySelector('.btn')||document.body).backgroundColor,charts:document.querySelectorAll('.ch-plot svg').length}));
  await p.screenshot({path:path.join(__dirname,'shots',`single-${name}.png`),fullPage:true});
  console.log(name.padEnd(9),JSON.stringify(info),errs.length?'ERR '+errs.join(' | ').slice(0,200):'no errors');await p.close()}
 console.log('requests for separate files:',hits.length?[...new Set(hits)].join(', '):'none');await b.close();srv.close()});
