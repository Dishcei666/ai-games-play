'use strict';
const {defineConfig,devices} = require('@playwright/test');
const previewPort=process.env.PLAYWRIGHT_PREVIEW_PORT||'4173';
if(!/^\d+$/.test(previewPort)||+previewPort<1||+previewPort>65535)throw Error('Invalid PLAYWRIGHT_PREVIEW_PORT');
const previewURL='http://127.0.0.1:'+previewPort;
module.exports=defineConfig({
  testDir:'./e2e',
  timeout:45000,
  globalTimeout:30*60*1000,
  expect:{timeout:10000},
  fullyParallel:false,
  forbidOnly:!!process.env.CI,
  retries:process.env.CI?1:0,
  workers:1,
  reporter:[['list'],['html',{open:'never'}]],
  use:{baseURL:previewURL,trace:'retain-on-failure',screenshot:'only-on-failure',reducedMotion:'reduce'},
  projects:[
    {name:'desktop-chromium',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:960}}},
    {name:'mobile-chromium',use:{...devices['Pixel 7']}}
  ],
  webServer:{command:'node scripts/serve.cjs --port '+previewPort,url:previewURL+'/games/go/index.html',reuseExistingServer:!process.env.CI,timeout:15000}
});
