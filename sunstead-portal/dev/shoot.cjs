// node dev/shoot.cjs [tag] -> dev/shots/<tag>-<screen>-<width>.png for every portal screen at 1440 and 390.
const {chromium}=require('playwright');const http=require('http');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..');const tag=process.argv[2]||'now';const only=process.argv[3];
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.startsWith('/.netlify/')){r.writeHead(200,{'content-type':'application/json'});return r.end('{}')}
 if(p==='/'||p==='/portal'||p==='/portal/')p='/portal/index.html';const f=path.join(root,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(0,async()=>{
 const port=srv.address().port;const b=await chromium.launch();fs.mkdirSync(path.join(__dirname,'shots'),{recursive:true});
 const screens=[['signin','/portal/index.html'],['signup','/portal/signup.html'],['overview','/portal/dashboard.html#/overview'],['analytics','/portal/dashboard.html#/analytics'],['requests','/portal/dashboard.html#/requests'],['request','/portal/dashboard.html#/requests/r1'],['messages','/portal/dashboard.html#/messages'],['files','/portal/dashboard.html#/files'],['billing','/portal/dashboard.html#/billing'],['settings','/portal/dashboard.html#/settings'],['admin','/portal/admin.html?admin']].filter(s=>!only||only.split(',').includes(s[0]));
 for(const [name,url] of screens)for(const w of [1440,390]){const p=await b.newPage({viewport:{width:w,height:w<700?844:900}});const errs=[];
  p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push(m.text())});
  await p.route(/supabase-js|supabase\.js/,r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(__dirname,'supabase-stub.js'))}));
  await p.route(/googletagmanager|google-analytics/,r=>r.fulfill({contentType:'text/javascript',body:''}));
  await p.goto(`http://127.0.0.1:${port}${url}`,{waitUntil:'networkidle'});await p.waitForTimeout(900);
  const ov=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  await p.screenshot({path:path.join(__dirname,'shots',`${tag}-${name}-${w}.png`),fullPage:true});
  console.log(name,w,'overflowX',ov,errs.length?'ERR '+errs.join(' | ').slice(0,300):'');await p.close()}
 await b.close();srv.close()});
