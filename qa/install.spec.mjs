import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {files,installer,installerHash} from './files.mjs';

test('instalador Windows sob demanda, fora do cache offline', async ({page,context})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'userAgentData',{value:{platform:'Windows'}});
  });
  const requests=[];
  page.on('request',r=>{if (r.url().endsWith('.exe')) requests.push(r.url());});
  await page.goto('/');
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await page.locator('#install').click();
  const downloadLink=page.locator('#downloadWindows');
  await expect(downloadLink).toBeVisible();
  await expect(downloadLink).toHaveAttribute('href','/'+installer);
  expect(requests).toHaveLength(0);
  const [download]=await Promise.all([page.waitForEvent('download'),downloadLink.click()]);
  expect(download.suggestedFilename()).toBe(installer.split('/').pop());
  const bytes=await readFile(await download.path());
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(installerHash);
  expect(await page.evaluate(async path=>!!await caches.match(path), '/'+installer)).toBe(false);
  try {
    await context.setOffline(true);
    await expect(downloadLink).toBeHidden();
  } finally {await context.setOffline(false);}
  await expect(downloadLink).toBeVisible();
});

test('instalação móvel mantém as instruções sem oferecer executável Windows', async ({page})=>{
  await page.setViewportSize({width:360,height:720});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'userAgentData',{value:{platform:'Android'}});
  });
  await page.goto('/');
  await page.locator('#install').click();
  await expect(page.locator('#downloadWindows')).toBeHidden();
  for(const platform of ['Android','iPhone e iPad']) {
    await expect(page.getByRole('heading',{name:platform})).toBeVisible();
  }
});

test('instalação, abertura offline e privacidade dos dados da sala',async ({page,context}) => {
  const errors=[];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (/violates.*Security Policy/.test(m.text())) errors.push(m.text()); });
  const response = await page.goto('/');
  expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  await page.locator('#install').click();
  await expect(page.locator('#installHelp')).toContainText('iPhone');
  await page.locator('#installHelp .close').click();
  await page.waitForFunction(() => navigator.serviceWorker.controller, undefined, {timeout:15000});
  const cdp=await context.newCDPSession(page);
  const manifest=await cdp.send('Page.getAppManifest');
  expect(manifest.errors.filter(e=>e.critical)).toEqual([]);
  expect(JSON.parse(manifest.data).display).toBe('standalone');
  const install = await cdp.send('Page.getInstallabilityErrors');
  expect(install.installabilityErrors).toEqual([]);
  const dimensions=await page.evaluate(async()=>{
    const app=await (await fetch('/manifest.webmanifest')).json();
    return Promise.all(app.icons.map(async icon=>{
      const image = new Image();
      image.src=icon.src; await image.decode();
      return image.width+'x'+image.height;
    }));
  });
  expect(dimensions).toEqual(['192x192','512x512','512x512']);
  await page.locator('#nick').fill('Apelido temporário');
  await page.locator('#room').fill('Comunidade temporária');
  await page.locator('#radmin').check();
  const cached = await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys()).find(n => n.startsWith('skylight-shell-')));
    return (await cache.keys()).map(r => r.url).sort();
  });
  const allowed = Object.keys(files).filter(name=>name!=='sw.js').map(name=>new URL(name==='index.html'?'/':name,page.url()).href);
  expect(cached).toEqual(allowed.sort());
  await context.setOffline(true);
  try {
    const offlinePage=await page.reload();
    expect(offlinePage.fromServiceWorker()).toBe(true);
    expect(await page.evaluate(() => fetch('/?uncached').then(() => false, () => true))).toBe(true);
    // Chromium can report a network adapter even when requests cannot leave the browser.
    expect(await page.locator('#offline').isVisible()).toBe(await page.evaluate(() => !navigator.onLine));
    await expect(page.locator('#direct')).toBeChecked();
    expect(await page.evaluate(()=>secret)).toBe('');
    await expect(page.locator('#nick')).toHaveValue('');
    await expect(page.locator('#room')).toHaveValue('');
    await page.locator('#help').click();
    await expect(page.locator('#guide')).toBeVisible();
  } finally {
    await context.setOffline(false);
    await cdp.detach();
  }
  expect(errors).toEqual([]);
});

test('chamada em espera, permissão negada e saída durante a autorização',async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    nick='Lua'; room='Sala de teste'; showMode('host');
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('recusado','NotAllowedError')};
    navigator.mediaDevices.getDisplayMedia=undefined;
  });
  await page.locator('#joinCall').click();
  await page.locator('#mic').click();
  await expect(page.locator('#callStatus')).toContainText('sem permissão');
  await expect(page.locator('#mic')).toHaveAttribute('aria-pressed','false');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      window.answerPrompt = () => {
        const stream = document.createElement('canvas').captureStream();
        window.late = stream.getVideoTracks()[0];
        resolve(stream);
      };
    });
  });
  await page.locator('#camera').click();
  await page.locator('#hangup').click();
  await page.evaluate(() => window.answerPrompt());
  expect(await page.evaluate(() => window.late.readyState)).toBe('ended');
  await expect(page.locator('#send')).toBeEnabled();
  await expect(page.locator('#gallery .tile')).toHaveCount(0);
});

test('repouso sem consultas periódicas, conexões ou gravações da aplicação', async ({page,context},info) => {
  await page.addInitScript(() => {
    window.ioCount = {intervals:0,writes:0};
    for (const [obj,fn,key] of [[window,'setInterval','intervals'],[Storage.prototype,'setItem','writes'],
      [IDBObjectStore.prototype,'put','writes'],[IDBObjectStore.prototype,'add','writes']]) {
      const original=obj[fn];
      obj[fn]=function(...args){ window.ioCount[key]++; return original.apply(this,args); };
    }
  });
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker.controller, undefined, {timeout:15000});
  const cdp=await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const sample=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const requests=[];
  page.on('request',r=>requests.push(r.method()));
  const start=await sample();
  await page.waitForTimeout(5000);
  const end=await sample();
  const stats = await page.evaluate(() => ({...window.ioCount, peers:peers.size, media:links.size,
    keys:localStorage.length + sessionStorage.length}));
  expect(stats).toEqual({intervals:0,writes:0,peers:0,media:0,keys:0});
  expect(requests).toHaveLength(0);
  const metrics = {...stats, requests: requests.length, seconds:end.Timestamp - start.Timestamp,
    taskMs:(end.TaskDuration-start.TaskDuration)*1000,
    jsHeapMiB:end.JSHeapUsedSize/(1024*1024), nodes:end.Nodes};
  console.log('Idle:',JSON.stringify(metrics));
  await info.attach('idle',{contentType:'application/json',body:JSON.stringify(metrics,null,2)});
});
