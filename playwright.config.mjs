import {defineConfig} from '@playwright/test';
const production = process.env.SKYLIGHT_PUBLIC_SITE === '1';
if (production && process.env.SKYLIGHT_LIVE_SIGNAL !== '1') throw Error('O teste público exige sinalização real.');
export default defineConfig({
 testDir:'./qa', testMatch:'**/*.spec.mjs', timeout:150000,
 expect:{timeout:45000}, workers:1, retries:0,
 reporter:[
  ['list'],
  ...(process.env.GITHUB_ACTIONS === 'true' ? [['github']] : []),
  ['html',{open:'never'}],
  ['json',{outputFile:'test-results/results.json'}]
 ],
 use:{baseURL:production ? 'https://superb-croissant-2636e0.netlify.app' : 'http://127.0.0.1:4173',
 trace:production ? 'off' : 'retain-on-failure', screenshot:production ? 'off' : 'only-on-failure',
 browserName:'chromium', launchOptions:{args:['--disable-features=WebRtcHideLocalIpsWithMdns',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}},
 webServer:production ? undefined : {command:'npm run serve',url:'http://127.0.0.1:4173',reuseExistingServer:false,timeout:15000}
});
