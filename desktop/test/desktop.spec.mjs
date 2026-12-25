import { test, expect } from '@playwright/test';
import {readFileSync} from 'node:fs';
import {securityHeaders} from '../../qa/headers.mjs';
import {files} from '../../qa/files.mjs';
const asset = name => readFileSync(new URL('../dist/'+name,import.meta.url));
const headers = securityHeaders(asset('index.html'));
headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace("script-src 'self'", "script-src 'self' blob:").replace("worker-src 'self'", "worker-src 'self' blob:");
const snapshot = async (page, name) => {
  if (process.env.SKY_SHOTS) await page.screenshot({path:process.env.SKY_SHOTS+'/'+name+'.png'});
};
test.beforeEach(async ({page}) => {
  page.on("console", msg=>console.log(msg.type(),msg.text()));
  page.on("requestfailed", r=>console.log(r.url(),r.failure()?.errorText));
  await page.route('https://tauri.localhost/**', route => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    const contentType = files[name] || {'desktop.css':'text/css','desktop.js':'text/javascript','sound.js':'text/javascript'}[name];
    if(!contentType) return route.abort();
    return route.fulfill({headers, contentType,body:asset(name)});
  });
  await page.addInitScript(() => {
    window.commands = [];
    window.__TAURI_INTERNALS__ = {invoke:async (command,args) => {
      if (command === 'check_startup') { window.started = args.ready; return; }
      if (command !== 'audio_read') window.commands.push(command);
      if (command === 'route_new') return 'a'.repeat(64);
      if (command === 'audio_start' && window.failAudio) throw Error();
      if (command === 'audio_read') {
        await new Promise(r => setTimeout(r,20));
        if (window.failRead) throw Error();
        const pcm = new Int16Array(1920);
        for(let i=0;i<pcm.length;i++) pcm[i] = i%48<24 ? 6000 : -6000;
        return pcm.buffer;
      }
    }};
  });
  await page.goto('https://tauri.localhost/');
  expect(await page.evaluate(()=>window.started)).toBe(true);
});
async function enter(page) {
  await page.evaluate(() => { nick='Lua';room='Sala dos amigos';showMode('host'); });
  await page.click('#joinCall');
  await page.click('#screen');
}
test('Windows • prévia, cancelamento, som estéreo e limpeza',async ({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await expect(page.locator('#install')).toBeHidden();
  await snapshot(page,'home');
  await enter(page);
  await snapshot(page,'share');
  await expect(page.locator('#startScreen')).toBeDisabled();
  await page.click('#pickSource');
  await expect(page.locator('#sourcePreview')).toBeVisible();
  await page.evaluate(()=>window.first = $('sourcePreview').srcObject.getVideoTracks()[0]);
  expect(await page.evaluate(()=>[localFlags().screen,commands.includes('audio_start')])).toEqual([false,false]);
  await page.keyboard.press('Escape');
  await expect.poll(()=>page.evaluate(()=>first.readyState)).toBe('ended');
  await page.click('#screen');
  await page.click('#pickSource');
  await page.check('#fullHD');
  await expect(page.locator('#startScreen')).toBeEnabled();
  await snapshot(page,'preview');
  await page.click('#startScreen');
  await expect.poll(()=>page.evaluate(()=>localFlags().screenAudio)).toBe(true);
  expect(await page.evaluate(()=>[localCall.profile.width,localFlags().mic])).toEqual([1920,false]);
  await page.evaluate(async ()=>{
    window.prior=localCall.tracks.screen;
    const c=window.testContext=new AudioContext();
    window.meter=c.createAnalyser();
    c.createMediaStreamSource(new MediaStream([localCall.tracks.screenAudio])).connect(meter);
    await c.resume();
  });
  await expect.poll(()=>page.evaluate(()=>{
    const buf=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(buf);
    return buf.some(n=>Math.abs(n)>.1);
  })).toBe(true);
  await page.click('#changeSource');
  await page.click('#pickSource');
  await page.click('#screenOptions .close');
  expect(await page.evaluate(()=>localCall.tracks.screen===prior && prior.readyState==='live')).toBe(true);
  await page.click('#screen');
  await expect.poll(()=>page.evaluate(()=>commands.filter(x=>x==='audio_stop').length)).toBe(1);
  await page.evaluate(()=>testContext.close());
  expect(errors).toEqual([]);
});
test('Windows • fonte sem captura nativa segue sem áudio misturado',async ({page})=>{
  await enter(page);
  await page.evaluate(()=>window.failAudio=true);
  await page.click('#pickSource');
  await page.click('#startScreen');
  await expect(page.locator('#callStatus')).toContainText('não conseguiu isolar');
  expect(await page.evaluate(()=>[localFlags().screen,localFlags().screenAudio,voiceMuted('any')])).toEqual([true,false,false]);
  await expect(page.locator('#audioWarning')).toBeVisible();
  await page.click('#changeSource');
  await page.uncheck('#includeAudio');
  await page.click('#pickSource');
  await page.click('#startScreen');
  await page.waitForFunction(()=>!localCall.pending.has('screen')&&!localCall.wantSound);
  expect(await page.evaluate(()=>commands.filter(c=>c==='audio_start').length)).toBe(1);
  await expect(page.locator('#audioWarning')).toBeHidden();
});
test('Windows • tela inteira com recusa de áudio, interrupção e nova tentativa na mesma chamada',async ({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.evaluate(()=>{
    const pick=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia=async opts=>{
      if (opts.audio !== false || opts.systemAudio !== 'exclude') throw Error('Mistura de áudio');
      const media=await pick(opts);
      const video=media.getVideoTracks()[0];
      const settings=video.getSettings.bind(video);
      video.getSettings=()=>({...settings(),displaySurface:'monitor'});
      return media;
    };
    window.failAudio=true;
  });
  await enter(page);
  const share=async()=>{
    await page.click('#pickSource');
    await expect(page.locator('#sourcePreview')).toBeVisible();
    await expect(page.locator('#includeAudio')).toBeChecked();
    await page.click('#startScreen');
  };
  await share();
  await expect(page.locator('#audioWarning')).toContainText('versão do Windows');
  await page.click('#mic');
  await page.waitForFunction(()=>localFlags().mic);
  await expect(page.locator('#audioWarning')).toBeVisible();
  await page.evaluate(()=>{
    window.callMic=localCall.tracks.mic;
    window.failAudio=false;
  });
  for (let i=0;i<2;i++) {
    await page.evaluate(()=>{window.oldVideo=localCall.tracks.screen; window.failRead=false;});
    await page.click('#changeSource');
    await share();
    await page.waitForFunction(()=>localFlags().screenAudio);
    await expect(page.locator('#audioWarning')).toBeHidden();
    expect(await page.evaluate(()=>[oldVideo.readyState,localCall.tracks.screen.getSettings().displaySurface])).toEqual(['ended','monitor']);
    if (!i) {
      await page.evaluate(()=>{window.failRead=true});
      await expect(page.locator('#audioWarning')).toContainText('interrompido');
      expect(await page.evaluate(()=>[localFlags().screen,localFlags().screenAudio])).toEqual([true,false]);
    }
  }
  await page.click('#screen');
  await expect.poll(()=>page.evaluate(()=>commands.filter(c=>c==='audio_stop').length)).toBe(3);
  expect(await page.evaluate(()=>[localCall.tracks.mic===callMic,callMic.readyState,localFlags().screen])).toEqual([true,'live',false]);
  expect(errors).toEqual([]);
});
test('Windows • convite Web, sem retransmissor no modo direto ou Radmin',async ({page})=>{
  expect(await page.evaluate(()=>inviteBase().origin)).toBe('https://superb-croissant-2636e0.netlify.app');
  await page.uncheck('#assist');
  await page.evaluate(()=>{const pc = newConnection();pc.close()});
  await page.check('#assist');
  await page.check('#radmin');
  await expect(page.locator('#assistOption')).toBeHidden();
  await page.evaluate(()=>{const pc = newConnection();pc.close()});
  expect(await page.evaluate(()=>commands)).toEqual([]);
  await page.check('#direct');
  await page.evaluate(async()=>{
    const pc = newConnection();
    await skyDesktop.identity(pc);
    skyDesktop.pair(pc,undefined,true);
    pc.close();
  });
  expect(await page.evaluate(()=>commands)).toEqual(['route_new','route_stop']);
});

import {spawn} from 'node:child_process';
test('Rede SkyLight • chat WebRTC pelo canal Rust sem candidatos de rede diretos',async({page})=>{
  test.skip(!process.env.SKY_BRIDGE,'Requer o executável de teste Rust');
  let processBridge;
  try {
    await page.exposeFunction('bridge', (one,two)=>new Promise((resolve,reject)=>{
      processBridge=spawn(process.env.SKY_BRIDGE,['browser_bridge','--ignored','--nocapture'],{
        env:{...process.env,SKY_DIAL_USER:one,SKY_LISTEN_USER:two}
      });
      processBridge.on('error',reject);
      processBridge.on('exit',()=>reject(Error('Ponte encerrada')));
      let log='';
      processBridge.stdout.on('data',chunk=>{
        log+=chunk.toString();
        const m=log.match(/SKY_PORTS (\d+) (\d+)/);
        if(m)resolve([Number(m[1]),Number(m[2])]);
      });
    }));
    await page.evaluate(async()=>{
      const ac = new RTCPeerConnection(), bc = new RTCPeerConnection();
      window.conns = [ac,bc];
      const attempts = [];
      const original = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (cmd,args)=>{
        if(cmd!=='route_open')return original(cmd,args);
        return new Promise(resolve=>{
          attempts[args.dial?0:1]={resolve,user:args.user};
          if(attempts[0] && attempts[1])bridge(attempts[0].user,attempts[1].user).then(([a,b])=>{
            attempts[0].resolve(a);attempts[1].resolve(b);
          });
        });
      };
      for (const pc of conns) skyDesktop.prepare(pc);
      const chat=ac.createDataChannel('skylight');
      bc.ondatachannel=e=>{e.channel.onmessage=m=>window.received=m.data};
      chat.onopen=()=>chat.send('Olá pela rede SkyLight');
      const clean=d=>({type:d.type,sdp:d.sdp.replace(/^a=candidate:.*\r\n/gm,'')});
      await ac.setLocalDescription(await ac.createOffer());
      await bc.setRemoteDescription(clean(ac.localDescription));
      await bc.setLocalDescription(await bc.createAnswer());
      await ac.setRemoteDescription(clean(bc.localDescription));
      skyDesktop.pair(ac,'b'.repeat(64),true);
      skyDesktop.pair(bc,'c'.repeat(64),false);
    });
    await expect.poll(()=>page.evaluate(()=>window.received),{timeout:15000}).toBe('Olá pela rede SkyLight');
    await expect(page.locator('#assisted')).toBeVisible();
    await page.evaluate(()=>conns.forEach(pc=>{skyDesktop.forget(pc);pc.close()}));
    await expect(page.locator('#assisted')).toBeHidden();
  }finally{processBridge?.kill()}
});
