import base from '../playwright.config.mjs';
export default {
  ...base, testDir:'./test', reporter:'list', webServer:undefined, timeout:35000,
  expect:{timeout:9000}, outputDir:'./target/ui-results',
  use: {...base.use, viewport:{width:1140,height:760}, launchOptions:{
    ...base.use.launchOptions, executablePath:process.env.SKYLIGHT_CHROMIUM || undefined
  }}
};
