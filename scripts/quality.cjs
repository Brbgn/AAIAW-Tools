/* Repeatable visual, coverage and performance reports using fictional data. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'quality-reports');
const baseline = path.join(root, 'visual-baseline');
const registry = require('../apps.json');

function comparePixels(a, b) {
  assert.equal(a.width,b.width,'Screenshot width changed');
  assert.equal(a.height,b.height,'Screenshot height changed');
  let changed=0;
  for(let i=0;i<a.data.length;i+=4){
    const distance=Math.max(...[0,1,2].map(j=>Math.abs(a.data[i+j]-b.data[i+j])));
    if(distance>48)changed++;
  }
  return changed/(a.width*a.height);
}

async function serve(){
  const server=http.createServer(async(req,res)=>{
    try{
      let file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
      if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403).end();return}
      if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');
      const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png'};
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
      res.end(await fs.readFile(file));
    }catch{if(!res.headersSent)res.writeHead(404);res.end()}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  return {server,base:'http://127.0.0.1:'+server.address().port};
}
async function demo(page, app, base){
  await page.goto(base+'/'+app.slug+'/');
  if(app.episode===3){
    await page.locator('#demoBtn').click();
    await page.locator('#resultsArea').waitFor();
    await page.locator('#resultsArea').scrollIntoViewIfNeeded();
  }else if(app.episode===5){
    await page.locator('#demo').click();
    await page.getByText('Total records',{exact:true}).waitFor();
  }else{
    await page.locator('.card').first().waitFor();
  }
}
function coverageSummary(entries){
  return entries.filter(e=>e.text&&!e.text.includes('JSZip v3.10.1')&&!e.text.includes('JSZip v3.10')).map(e=>{
    const ranges=e.ranges||[];
    return {source:e.url||'inline',totalBytes:e.text.length,executedBytes:ranges.reduce((n,r)=>n+r.end-r.start,0)};
  });
}
async function benchmark(page,base){
  const results=[];
  for(const size of [1000,10000,25000]){
    const make=updated=>{
      const rows=['ID,Owner,Value'];
      for(let i=0;i<size;i++)rows.push('R'+i+',Fictional,'+(i+(updated&&i%100===0?1:0)));
      return {name:updated?'updated.csv':'original.csv',mimeType:'text/csv',buffer:Buffer.from(rows.join('\n'))};
    };
    const times=[];
    for(let i=0;i<3;i++){
      await page.goto(base+'/01-Excel-Difference-Detective/');
      await page.locator('#oldFile').setInputFiles(make(false));
      await page.locator('#newFile').setInputFiles(make(true));
      await page.waitForFunction(()=>!document.getElementById('compareBtn').disabled);
      const ms=await page.evaluate(()=>{const t=performance.now();document.getElementById('compareBtn').click();return performance.now()-t});
      await page.locator('#resultsArea').waitFor();
      assert.equal(Number(await page.locator('#modifiedCount').textContent()),Math.ceil(size/100));
      assert.equal(Number(await page.locator('#cellsCount').textContent()),Math.ceil(size/100));
      times.push(Math.round(ms*10)/10);
    }
    const sorted=[...times].sort((a,b)=>a-b);
    results.push({rows:size,iterations:times,medianMs:sorted[1],changedRecords:Math.ceil(size/100)});
  }
  return results;
}
(async()=>{
  await fs.mkdir(out,{recursive:true});
  const {server,base}=await serve();
  let browser;
  try{
    browser=await chromium.launch();
    const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
    const page=await context.newPage();
    const visual=[], coverage=[];
    for(const app of [...registry].reverse()){
      await page.coverage.startJSCoverage({reportAnonymousScripts:true,resetOnNavigation:true});
      await demo(page,app,base);
      const screenshot=await page.screenshot({path:path.join(out,app.screenshot),animations:'disabled'});
      const entries=await page.coverage.stopJSCoverage();
      coverage.push({episode:app.episode,scripts:coverageSummary(entries)});
      const original=PNG.sync.read(await fs.readFile(path.join(baseline,app.screenshot)));
      const ratio=comparePixels(original,PNG.sync.read(screenshot));
      visual.push({episode:app.episode,changedFraction:Math.round(ratio*10000)/10000,threshold:0.20});
    }
    const benchmarks=await benchmark(page,base);
    await fs.writeFile(path.join(out,'visual.json'),JSON.stringify(visual,null,2));
    await fs.writeFile(path.join(out,'coverage.json'),JSON.stringify({note:'Demo-path JavaScript source-range coverage, not branch or full-suite coverage. Lengths are JavaScript string offsets.',coverage},null,2));
    await fs.writeFile(path.join(out,'benchmarks.json'),JSON.stringify({note:'Fictional CSV comparison only; timing excludes upload/parse and is environment-specific.',browser:browser.version(),benchmarks},null,2));
    console.log(JSON.stringify({visual,benchmarks,coverage},null,2));
    assert.ok(visual.every(x=>x.changedFraction<=x.threshold),'Visual change exceeds 20% of pixels at RGB threshold 48; review the screenshot report.');
    await context.close();
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(error=>{console.error(error);process.exitCode=1});
