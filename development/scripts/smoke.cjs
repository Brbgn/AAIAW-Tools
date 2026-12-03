/* Verify the public deployment without sending any real data. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const registry=require('../config/apps.json');
const {demo,steps}=require('./demo.cjs');
const {SITE_URL:base}=require('./wait-for-pages.cjs');
async function verifySitemap(site, apps, request=fetch){
  const sitemap=await request(site+'sitemap.xml');
  assert.ok(sitemap.ok,'Missing sitemap (HTTP '+sitemap.status+')');
  const xml=await sitemap.text();
  for(const app of apps)assert.ok(xml.includes(site+app.slug+'/'),'Missing from sitemap: '+app.slug);
}
async function run(){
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
    }
    assert.deepEqual(errors,[]);
    await verifySitemap(base,registry);
    console.log('Live site smoke checks passed.');
  }finally{await browser.close()}
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1});
module.exports={verifySitemap};
