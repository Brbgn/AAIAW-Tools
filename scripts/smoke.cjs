/* Verify the public deployment without sending any real data. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const registry=require('../apps.json');
const base='https://brbgn.github.io/AAIAW-Tools/';
(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    for(const route of ['', 'downloads.html','tutorials.html','status.html']){
      const response=await page.goto(base+route);
      assert.ok(response?.ok(),route+' HTTP failure');
      assert.ok(await page.locator('h1').isVisible(),route+' missing heading');
    }
    for(const app of registry){
      const response=await page.goto(base+app.slug+'/');
      assert.ok(response?.ok(),app.name+' HTTP failure');
      if(app.episode===3){
        await page.locator('#demoBtn').click();
        await page.locator('#resultsArea').waitFor();
        assert.equal(await page.locator('#addedCount').textContent(),'6');
      }else if(app.episode===5){
        await page.locator('#demo').click();
        await page.getByText('Total records',{exact:true}).waitFor();
      }else{
        await page.locator('#query').fill('expense');
        assert.equal(await page.locator('.card:visible').count(),1);
      }
    }
    assert.deepEqual(errors,[]);
    const sitemap=await fetch(base+'sitemap.xml');
    assert.ok(sitemap.ok(),'Missing sitemap');
    const xml=await sitemap.text();
    for(const app of registry)assert.ok(xml.includes(base+app.slug+'/'));
    console.log('Live site smoke checks passed.');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
