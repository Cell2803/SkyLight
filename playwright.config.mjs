import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./qa', testMatch:'**/*.spec.mjs', timeout:150000,
 expect:{timeout:45000}, workers:1, retries:0,
 reporter:[
  ['list'],
  ...(process.env.GITHUB_ACTIONS === 'true' ? [['github']] : []),
  ['html',{open:'never'}],
  ['json',{outputFile:'test-results/results.json'}]
 ],
 use:{baseURL:'http://127.0.0.1:4173', trace:'retain-on-failure', screenshot:'only-on-failure',
 browserName:'chromium', launchOptions:{args:['--disable-features=WebRtcHideLocalIpsWithMdns']}},
 webServer:{command:'npm run serve',url:'http://127.0.0.1:4173',reuseExistingServer:false,timeout:15000}
});
