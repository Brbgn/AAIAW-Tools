/* Capture actual public pages with fictional demo data, not mockups. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'release-assets');

(async () => {
  await fs.mkdir(out,{recursive:true});
  const server = http.createServer(async (req,res)=>{
    try{
      let file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
      if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403).end();return}
      if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');
      const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
      res.end(await fs.readFile(file));
    }catch{if(!res.headersSent)res.writeHead(404);res.end()}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch();
    const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/01-Excel-Difference-Detective/');
    await page.locator('#demoBtn').click();
    await page.locator('#resultsArea').waitFor();
    await page.locator('#resultsArea').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(out,'excel-screenshot.png'),animations:'disabled'});
    await page.goto(base+'/04-SOP-Knowledge-Kit/');
    await page.locator('.card').first().waitFor();
    await page.screenshot({path:path.join(out,'sop-screenshot.png'),animations:'disabled'});
    await page.goto(base+'/05-Meeting-Intelligence-Tracker/');
    await page.locator('#demo').click();
    await page.getByText('Total records',{exact:true}).waitFor();
    await page.screenshot({path:path.join(out,'meeting-screenshot.png'),animations:'disabled'});
    await page.setViewportSize({width:1280,height:640});
    const svg=await fs.readFile(path.join(root,'assets/branding/banner.svg'),'utf8');
    await page.setContent('<!doctype html><html lang="en"><meta charset="utf-8"><title>AAIAW social preview</title><style>body{margin:0}svg{display:block}</style><body>'+svg+'</body></html>');
    await page.screenshot({path:path.join(out,'social-preview.png'),animations:'disabled'});
    if(errors.length)throw Error(errors.join('\n'));
    await context.close();
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(error=>{console.error(error);process.exitCode=1});
