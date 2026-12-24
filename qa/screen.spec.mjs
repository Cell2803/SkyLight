import {test, expect} from '@playwright/test';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

test('chat disponível se a mídia chegar tarde ou o arquivo estiver bloqueado', async ({browser}) => {
  for (const failure of ['blocked','delayed']) {
    const ctx = await browser.newContext({serviceWorkers:'block'});
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let release;
    const deferred = new Promise(resolve => { release = resolve; });
    await ctx.route('**/call.js', async route => {
      if (failure === 'blocked') return route.abort();
      await deferred;
      await route.continue();
    });
    try {
      await page.goto('/', {waitUntil: failure === 'blocked' ? 'load' : 'commit'});
      await page.locator('#nick').fill('Lua');
      await page.locator('#room').fill('Grupo');
      await page.locator('#gen').click();
      await page.locator('#guest').click();
      await expect(page.locator('#accept')).toBeVisible();
      await expect(page.locator('#status')).toContainText('duas palavras');
      await page.locator('#stop').click();
      await page.evaluate(() => { nick = 'Lua'; room = 'Grupo'; showMode('host'); });
      await page.locator('#message').fill('Mensagem antes da mídia');
      await page.locator('#send').click();
      await expect(page.locator('#history')).toContainText('Mensagem antes da mídia');
      await expect(page.locator('#joinCall')).toBeHidden();
      release();
      if (failure === 'delayed') {
        await expect(page.locator('#joinCall')).toBeVisible();
        await page.locator('#joinCall').click();
        await expect(page.locator('#mic')).toBeEnabled();
      } else await expect(page.locator('#callsUnavailable')).toBeVisible();
      await page.locator('#stop').click();
      await expect(page.locator('#host')).toBeEnabled();
      expect(errors).toEqual([]);
    } finally {
      release();
      await ctx.close();
    }
  }
});

test('abertura do HTML extraído carrega scripts relativos e não compartilha o caminho local', async ({page}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(resolve('index.html')).href);
  await page.locator('#nick').fill('Lua');
  await page.locator('#room').fill('Grupo');
  await page.locator('#gen').click();
  await page.locator('#guest').click();
  await expect(page.locator('#accept')).toBeVisible();
  expect(await page.evaluate(() => typeof calls?.updateCallControls)).toBe('function');
  expect(await page.evaluate(() => new URL(inviteURL()).origin)).toBe('https://superb-croissant-2636e0.netlify.app');
  expect(errors).toEqual([]);
});

test('tela sem som, modo Texto e cancelamento da captura em dispositivo econômico', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'hardwareConcurrency',{value:2});
    const devices = navigator.mediaDevices;
    devices.getDisplayMedia = async options => {
      window.lastOptions = options;
      // Simula uma janela sem faixa de áudio, mesmo quando o usuário a solicitou.
      return document.createElement('canvas').captureStream();
    };
  });
  await page.goto('/');
  await page.evaluate(() => { nick = 'Lua'; room = 'Grupo'; showMode('host'); });
  await page.locator('#joinCall').click();
  await page.locator('#screen').click();
  await page.locator('#screenOptions .close').click();
  expect(await page.evaluate(() => window.lastOptions)).toBeUndefined();
  await page.locator('#screen').click();
  await page.locator('#startScreen').click();
  await expect(page.locator('#shareState')).toHaveText('Tela sem áudio');
  await expect(page.locator('#callStatus')).toContainText('só a imagem');
  expect(await page.evaluate(() => window.lastOptions)).toMatchObject({
    audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,suppressLocalAudioPlayback:false},
    systemAudio:'include',windowAudio:'window',
    video:{displaySurface:'browser',width:{ideal:1280,max:1280},height:{ideal:720,max:720},frameRate:{ideal:60,max:60}},
  });
  await expect(page.locator('#soundHelp')).toBeVisible();
  await page.locator('#soundHelp .close').click();
  await page.locator('#screen').click();
  await page.locator('#screen').click();
  await page.locator('#textMode').check();
  await page.locator('#includeAudio').uncheck();
  await page.locator('#startScreen').click();
  await expect(page.locator('#shareState')).toHaveText('Tela sem áudio');
  await expect(page.locator('#soundHelp')).not.toBeVisible();
  expect(await page.evaluate(() => window.lastOptions)).toMatchObject({
    audio:false,systemAudio:'exclude',video:{frameRate:{max:6}},
  });
  expect(await page.evaluate(() => localCall.tracks.screen.contentHint)).toBe('detail');
  await page.locator('#changeSource').click();
  await page.locator('#compactMode').check();
  await page.locator('#startScreen').click();
  expect(await page.evaluate(() => window.lastOptions.video)).toMatchObject({
    width:{max:960},height:{max:540},frameRate:{max:24},
  });
  await page.locator('#screen').click();
  await expect(page.locator('#sharing')).toBeHidden();
  await page.locator('#hangup').click();
});

test('trocar uma janela sem áudio por uma guia mantém a chamada e encerra a fonte antiga', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    nick='Lua'; room='Grupo'; showMode('host');
    const devices = navigator.mediaDevices;
    const select = devices.getDisplayMedia.bind(devices);
    let attempt = 0;
    devices.getDisplayMedia = async options => {
      if (++attempt === 1) {
        const stream = document.createElement('canvas').captureStream();
        window.oldScreen = stream.getVideoTracks()[0];
        return stream;
      }
      if (attempt === 2) throw new DOMException('Cancelado', 'NotAllowedError');
      return select(options);
    };
  });
  await page.locator('#joinCall').click();
  await page.locator('#screen').click();
  await page.locator('#startScreen').click();
  await page.locator('#chooseAgain').click();
  await expect(page.locator('#callStatus')).toContainText('cancelado');
  expect(await page.evaluate(() => localCall.tracks.screen === oldScreen && oldScreen.readyState === 'live')).toBe(true);
  await page.locator('#changeSource').click();
  await page.locator('#startScreen').click();
  await expect(page.locator('#shareState')).toHaveText('Áudio selecionado');
  expect(await page.evaluate(() => [oldScreen.readyState,localCall.tracks.screenAudio.readyState,localFlags().mic]))
    .toEqual(['ended','live',false]);
  await page.locator('#hangup').click();
});

test('uma faixa silenciosa não é anunciada como som e a detecção termina ao aparecer sinal', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => { nick='Lua'; room='Grupo'; showMode('host'); });
  await page.locator('#joinCall').click();
  await page.locator('#screen').click();
  await page.locator('#startScreen').click();
  await expect(page.locator('#shareState')).toHaveText('Áudio selecionado');
  await page.clock.install();
  await page.evaluate(() => {
    window.energy = 0;
    window.samples = 0;
    const sender = {
      track:localCall.tracks.screenAudio,
      getStats:async () => {
        window.samples++;
        return new Map([['out',{type:'outbound-rtp',kind:'audio',mediaSourceId:'source',bytesSent:3000}],
          ['source',{totalAudioEnergy:window.energy}]]);
      },
    };
    links.set('peer',{id:'peer',pc:{connectionState:'connected',close(){}},senders:{screenAudio:sender},audio:{}});
    checkSound();
  });
  await page.clock.runFor(7500);
  await expect(page.locator('#shareState')).toHaveText('Sem sinal de áudio');
  await page.evaluate(() => {window.energy = 0.05;});
  await page.clock.runFor(10000);
  await expect(page.locator('#shareState')).toHaveText('Tela com áudio');
  await page.clock.runFor(30000);
  expect(await page.evaluate(() => window.samples)).toBe(5);
  await page.locator('#hangup').click();
});

test('a tela e o áudio param se o usuário sair durante a escolha da guia', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    nick='Lua'; room='Grupo'; showMode('host');
    const devices = navigator.mediaDevices;
    const select = devices.getDisplayMedia.bind(devices);
    devices.getDisplayMedia = async options => {
      const stream = await select(options);
      window.pendingTracks = stream.getTracks();
      return new Promise(resolve => {window.confirmSelection = () => resolve(stream);});
    };
  });
  await page.locator('#joinCall').click();
  await page.locator('#screen').click();
  await page.locator('#startScreen').click();
  await page.waitForFunction(() => !!window.confirmSelection,null,{timeout:8000});
  await page.locator('#hangup').click();
  await page.evaluate(() => window.confirmSelection());
  await expect.poll(() => page.evaluate(() => window.pendingTracks.map(t => t.readyState))).toEqual(['ended','ended']);
  await expect(page.locator('#call')).toBeHidden();
});

test('a preferência de codec exige suporte, fluidez e eficiência informados pelo navegador', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    nick='Lua'; room='Grupo'; showMode('host');
    window.queries = [];
    navigator.mediaCapabilities.encodingInfo = async ({video}) => {
      window.queries.push(video.contentType);
      return {supported:true,smooth:video.contentType==='video/VP9',powerEfficient:video.contentType!=='video/VP8'};
    };
  });
  await page.locator('#joinCall').click();
  expect(await page.evaluate(() => screenCodecs?.[0]?.mimeType)).toBe('video/VP9');
  await page.locator('#hangup').click();
  await page.locator('#joinCall').click();
  expect(await page.evaluate(() => window.queries.filter(q => q === 'video/VP9').length)).toBe(1);
});

test('se o navegador encerrar só o áudio, a mesma tela continua ativa', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => { nick='Lua'; room='Grupo'; showMode('host'); });
  await page.locator('#joinCall').click();
  await page.locator('#screen').click();
  await page.locator('#startScreen').click();
  await expect(page.locator('#shareState')).toHaveText('Áudio selecionado', {timeout:8000});
  await page.evaluate(() => {
    window.sharedVideo = localCall.tracks.screen;
    const sound = localCall.tracks.screenAudio;
    sound.stop();
    sound.dispatchEvent(new Event('ended'));
  });
  await expect(page.locator('#shareState')).toHaveText('Tela sem áudio');
  expect(await page.evaluate(() => localCall.tracks.screen === window.sharedVideo &&
    window.sharedVideo.readyState === 'live' && !localFlags().screenAudio)).toBe(true);
  await page.locator('#screen').click();
  expect(await page.evaluate(() => window.sharedVideo.readyState)).toBe('ended');
});

test('negociação mantém três canais com um participante da versão anterior', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    nick='Lua'; room='Grupo'; showMode('host');
  });
  await page.locator('#joinCall').click();
  const result = await page.evaluate(() => {
    const previous = readFlags({key:'abcdefghijkl',screen:true,mic:false,camera:false});
    const current = readFlags({...previous,screenAudio:false});
    createLink({id:'zz1',call:previous});
    createLink({id:'zz2',call:current});
    const channels = [...links.values()].map(l => Object.keys(l.senders));
    leaveCall();
    return channels;
  });
  expect(result).toEqual([['mic','camera','screen'],['mic','camera','screen','screenAudio']]);
});
