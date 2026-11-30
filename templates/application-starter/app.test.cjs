'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
test('starter fictional demo',async()=>{const browser=await chromium.launch();try{const page=await browser.newPage();await page.goto(pathToFileURL(path.join(__dirname,'index.html')).href);await page.locator('#demo').click();assert.equal(await page.locator('#result').textContent(),'1 of 2 tasks completed.');assert.equal(await page.locator('#tasks li').count(),2)}finally{await browser.close()}});
