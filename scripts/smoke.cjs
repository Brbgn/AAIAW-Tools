/* Verify the public deployment without sending any real data. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const registry=require('../apps.json');
const {demo,steps}=require('./demo.cjs');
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
      await demo(page,app,base);
      await steps(page,app.smoke);
      for(const legacy of app.legacyPaths||[]){
        const response=await page.goto(base+legacy+'/');
        assert.ok(response?.ok(),legacy+' HTTP failure');
        await steps(page,app.demo);
        await steps(page,app.smoke);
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
