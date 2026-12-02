/* Shared registry-driven browser demo and smoke steps. */
'use strict';
const assert = require('node:assert/strict');

async function steps(page, actions) {
  for (const step of actions) {
    switch (step.action) {
      case 'click': await page.locator(step.selector).first().click(); break;
      case 'wait': await page.locator(step.selector).first().waitFor(); break;
      case 'scroll': await page.locator(step.selector).first().scrollIntoViewIfNeeded(); break;
      case 'waitText': await page.getByText(step.text,{exact:true}).first().waitFor(); break;
      case 'fill': await page.locator(step.selector).first().fill(step.text); break;
      case 'assertText': assert.equal(await page.locator(step.selector).first().textContent(),step.text); break;
      case 'assertCount': assert.equal(await page.locator(step.selector).count(),step.count); break;
      default: throw Error('Unsupported registry demo action: '+step.action);
    }
  }
}

async function demo(page, app, base) {
  const response = await page.goto(base.replace(/\/$/,'')+'/'+app.slug+'/');
  assert.ok(response?.ok(),app.name+' HTTP failure');
  await steps(page,app.demo);
}
module.exports={steps,demo};
