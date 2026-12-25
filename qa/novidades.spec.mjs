import { test, expect } from '@playwright/test';

async function call(page) {
  await page.goto('/');
  await page.evaluate(() => {
    nick = 'Lua';
    room = 'Grupo';
    showMode('host');
  });
  await page.click('#joinCall');
  await expect(page.locator('#mic')).toBeEnabled();
}
async function screen(page) {
  await call(page);
  await page.click('#screen');
  await page.click('#startScreen');
  await expect(page.locator('.presenting')).toBeVisible();
}

test('01 maximizar e restaurar no desktop e em tela pequena', async ({ page }) => {
  await screen(page);
  await page.click('.expandTile');
  await expect(page.locator('#maximize')).toHaveText('Restaurar');
  await page.click('#maximize');
  await expect(page.locator('#maximize')).toHaveText('Maximizar');
  for (const small of [false, true]) {
    if (small) {
      await page.setViewportSize({ width: 360, height: 720 });
      await page.evaluate(() => {
        document.querySelector('#viewer').requestFullscreen = undefined;
      });
    }
    await page.click('#maximize');
    await expect(page.locator('#maximize')).toHaveText('Restaurar');
    await expect
      .poll(() => page.evaluate(() => document.getElementById('viewer').clientWidth >= innerWidth - 2))
      .toBe(true);
    await page.click('#maximize');
    await expect(page.locator('#maximize')).toHaveText('Maximizar');
    expect(await page.evaluate(() => localCall.tracks.screen.readyState)).toBe('live');
  }
  await page.click('#focusDialog .close');
  await expect(page.locator('#focusDialog')).toBeHidden();
});

test('02 duplo clique na transmissão e no vídeo maximizado', async ({ page }) => {
  await screen(page);
  await page.dblclick('.presenting video');
  await expect(page.locator('#maximize')).toHaveText('Restaurar');
  await page.dblclick('#focusVideo');
  await expect(page.locator('#maximize')).toHaveText('Maximizar');
  await page.click('#focusDialog .close');
  await page.click('.presenting');
  await expect(page.locator('#focusDialog')).toBeVisible();
  await expect(page.locator('#maximize')).toHaveText('Maximizar');
});

test('03 histórico em lote mantém posição durante a chamada', async ({ page, context }) => {
  await call(page);
  const client = await context.newCDPSession(page);
  await client.send('Performance.enable');
  const sample = async () =>
    Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const before = await sample();
  await page.evaluate(async () => {
    for (let i = 0; i < 300; i++) publish('Lua', 'Linha ' + i);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const after = await sample();
  const layouts = after.LayoutCount - before.LayoutCount;
  console.log(
    'Chat 300',
    layouts,
    'layouts',
    Math.round((after.TaskDuration - before.TaskDuration) * 1000),
    'ms',
  );
  expect(layouts).toBeLessThan(15);
  const log = page.locator('#history');
  expect(await log.evaluate((l) => l.scrollHeight - l.clientHeight - l.scrollTop)).toBeLessThan(3);
  await log.evaluate((l) => (l.scrollTop = 0));
  await page.evaluate(() => publish('Sol', 'Mais uma', 'guest'));
  await expect(page.locator('#latest')).toBeVisible();
  await page.click('#latest');
  await expect(page.locator('#latest')).toBeHidden();
});

test('04 alternar as quatro qualidades preserva o som da tela', async ({ page }) => {
  await call(page);
  for (const [id, width, height, fps] of [
    ['videoMode', 1280, 720, 60],
    ['fullHD', 1920, 1080, 30],
    ['compactMode', 960, 540, 24],
    ['textMode'],
  ]) {
    await page.click(id === 'videoMode' ? '#screen' : '#changeSource');
    await page.check('#' + id);
    await page.click('#startScreen');
    await page.waitForFunction(() => !localCall.pending.has('screen'));
    const result = await page.evaluate(() => ({
      target: localCall.profile,
      live: localCall.tracks.screenAudio.readyState,
      actual: localCall.tracks.screen.getSettings(),
    }));
    expect(result.live).toBe('live');
    if (width) expect(result.target).toEqual({ width, height, fps });
    console.log(id, result.actual.width, result.actual.height, result.actual.frameRate);
  }
});

test('05 Alt+M funciona na chamada sem interromper a digitação', async ({ page }) => {
  await call(page);
  await page.keyboard.press('Alt+m');
  await expect(page.locator('#mic')).toHaveAttribute('aria-pressed', 'true');
  await page.fill('#message', 'Teste');
  await page.keyboard.press('Alt+m');
  await expect(page.locator('#mic')).toHaveAttribute('aria-pressed', 'true');
  await page.focus('#mic');
  await page.keyboard.press('Alt+m');
  await expect(page.locator('#mic')).toHaveAttribute('aria-pressed', 'false');
});

test('06 trocar foto durante a transmissão e remover após reabrir', async ({ page }) => {
  await screen(page);
  await page.click('#photoEdit');
  await page.setInputFiles('#photoFile', 'icon-192.png');
  await expect(page.locator('.tile:not(.presenting) .avatar img')).toBeVisible();
  await expect(page.locator('#myAvatar img')).toBeVisible();
  expect(await page.evaluate(() => localCall.tracks.screen.readyState)).toBe('live');
  await page.reload();
  await page.click('#photoBefore');
  await expect(page.locator('#photoPreview')).toBeVisible();
  expect(await page.locator('#photoPreview').evaluate((i) => i.naturalWidth)).toBe(96);
  await page.click('#deletePhoto');
  expect(await page.evaluate(() => localStorage.getItem('skylight.photo'))).toBeNull();
});

test('07 tela inteira preserva as vozes e bloqueia apenas o áudio de sistema não isolado', async ({ page }) => {
  await call(page);
  await page.evaluate(() => {
    const get = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      const media = await get(options);
      const [video] = media.getVideoTracks();
      const [audio] = media.getAudioTracks();
      if (options.systemAudio === 'exclude') {
        window.extra = media;
        video.getSettings = () => ({ displaySurface: window.surface });
      } else {
        window.original = media;
        video.getSettings = () => ({ displaySurface: 'monitor' });
        audio.getSettings = () => ({ restrictOwnAudio: window.separated });
        window.requested = options.audio.restrictOwnAudio;
      }
      return media;
    };
  });
  for (const separate of [false, true]) {
    await page.evaluate((value) => { window.separated = value; }, separate);
    await page.click('#screen');
    await page.click('#startScreen');
    await expect(page.locator('#sharing')).toBeVisible();
    await expect(page.locator('#muteAll')).toBeEnabled();
    expect(await page.evaluate(() => [
      window.requested, voiceMuted('test'), localFlags().screenAudio, original.getAudioTracks()[0].readyState,
    ])).toEqual([true, false, separate, separate ? 'live' : 'ended']);
    if (!separate) {
      await expect(page.locator('#echoNotice')).toBeVisible();
      await page.click('#muteAll');
      expect(await page.evaluate(() => voiceMuted('test'))).toBe(true);
      await page.click('#muteAll');
      await page.evaluate(() => { window.surface = 'monitor'; });
      await page.click('#tabSound');
      await expect(page.locator('#callStatus')).toContainText('Escolha uma guia');
      expect(await page.evaluate(() => extra.getTracks().every(t => t.readyState === 'ended'))).toBe(true);
      await page.evaluate(() => { window.surface = 'browser'; });
      await page.click('#tabSound');
      await expect(page.locator('#echoNotice')).toBeHidden();
      expect(await page.evaluate(() => [
        localCall.tracks.screen === original.getVideoTracks()[0],
        localCall.tracks.screenAudio === extra.getAudioTracks()[0],
        extra.getVideoTracks()[0].readyState, localCall.tracks.screenAudio.readyState, voiceMuted('test'),
      ])).toEqual([true, true, 'ended', 'live', false]);
      await page.click('#tabSound');
      expect(await page.evaluate(() => [localFlags().screenAudio, original.getVideoTracks()[0].readyState]))
        .toEqual([false, 'live']);
    }
    await page.click('#screen');
    expect(await page.evaluate(() => voiceMuted('test'))).toBe(false);
    expect(await page.evaluate(() => extra.getTracks().every(t => t.readyState === 'ended'))).toBe(true);
  }
});

test('microfone selecionado em silêncio, troca ao vivo, falha, reabertura e padrão', async ({ page }) => {
  await call(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.click('#tabChat');
  expect(await page.locator('#controls').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.click('#micOptions');
  const picker = page.locator('#micDevice');
  await expect(picker).toBeEnabled();
  const ids = await picker.locator('option').evaluateAll(options => options.map(o => o.value).filter(Boolean));
  expect(ids.length).toBeGreaterThanOrEqual(2);
  await picker.selectOption(ids[0]);
  await page.click('#micApply');
  expect(await page.evaluate(() => localFlags().mic)).toBe(false);
  await page.click('#mic');
  const current = () => page.evaluate(() => localCall.tracks.mic?.getSettings().deviceId);
  await expect.poll(current).toBe(ids[0]);
  await page.evaluate(() => { window.firstMic = localCall.tracks.mic; });
  await page.click('#micOptions');
  await picker.selectOption(ids[1]);
  await page.click('#micApply');
  await expect.poll(current).toBe(ids[1]);
  expect(await page.evaluate(() => firstMic.readyState)).toBe('ended');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Ausente', 'NotFoundError'); };
  });
  await page.click('#micOptions');
  await picker.selectOption(ids[0]);
  await page.click('#micApply');
  await expect(page.locator('#callStatus')).toContainText('anterior continua ativo');
  expect(await current()).toBe(ids[1]);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.click('#hangup');
  await call(page);
  expect(await page.evaluate(() => preferredMic())).toBe(ids[1]);
  // Private contexts may rotate device IDs between documents.
  const known = await page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices())
    .some(d => d.kind === 'audioinput' && d.deviceId === preferredMic()));
  await page.click('#mic');
  if (known) {
    await expect.poll(current).toBe(ids[1]);
    await page.click('#mic');
  } else {
    await expect(page.locator('#callStatus')).toContainText('Entrada indisponível');
    expect(await current()).toBeUndefined();
  }
  await page.click('#micOptions');
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue(ids[1]);
  if (!known) await expect(page.locator('#micApply')).toBeDisabled();
  await picker.selectOption('');
  await page.click('#micApply');
  expect(await page.evaluate(() => [preferredMic(), localFlags().mic])).toEqual(['', false]);
});

test('nomes de microfones ocultos só pedem acesso ao clicar e a amostra não entra na sala', async ({ page }) => {
  await call(page);
  await page.evaluate(() => {
    const d = navigator.mediaDevices, get = d.getUserMedia.bind(d), list = d.enumerateDevices.bind(d);
    d.enumerateDevices = () => window.probe ? list() : Promise.resolve([{kind:'audioinput', deviceId:'', label:''}]);
    d.getUserMedia = async (options) => window.probe = await get(options);
  });
  await page.click('#micOptions');
  await expect(page.locator('#micAccess')).toBeVisible();
  expect(await page.evaluate(() => !!window.probe)).toBe(false);
  await page.click('#micAccess');
  await expect(page.locator('#micDevice option')).toHaveCount(3);
  expect(await page.evaluate(() => [probe.getAudioTracks()[0].readyState,localFlags().mic])).toEqual(['ended',false]);
});

test('08 contorno verde indica presença mesmo em silêncio', async ({ page }) => {
  await call(page);
  await expect(page.locator('.tile')).toHaveCSS('border-top-color', 'rgb(66, 219, 147)');
  await expect(page.locator('#membersList .inCall')).toHaveCount(1);
  await page.click('#hangup');
  await expect(page.locator('#membersList .inCall')).toHaveCount(0);
});

test('09 microfone riscado acompanha o estado de voz', async ({ page }) => {
  await call(page);
  await expect(page.locator('.micOff')).toBeVisible();
  await expect(page.locator('.micOff .slash')).toBeVisible();
  await page.click('#mic');
  await expect(page.locator('.micOff')).toBeHidden();
  await expect(page.locator('#mic .slash')).toBeHidden();
});

async function speakers(page) {
  await call(page);
  await page.evaluate(() => {
    for (const id of ['A', 'B']) {
      roster.push({ id, name: id, call: { key: id, mic: true, screen: false } });
      links.set(id, {
        id,
        pc: { connectionState: 'connected' },
        tracks: {},
        audio: { screenAudio: new Audio() },
      });
    }
    drawGallery();
    for (const l of links.values()) l.audio.mic = new Audio();
  });
}
test('10 silenciar uma pessoa localmente preserva as demais', async ({ page }) => {
  await speakers(page);
  await page.locator('.voiceToggle').first().click();
  expect(
    await page.evaluate(() => [voiceMuted('A'), voiceMuted('B'), links.get('A').audio.screenAudio.muted]),
  ).toEqual([true, false, false]);
  await page.locator('.voiceToggle').first().click();
  expect(await page.evaluate(() => voiceMuted('A'))).toBe(false);
});

test('11 silenciar meu microfone mantém a transmissão e o áudio dela', async ({ page }) => {
  await screen(page);
  await page.click('#mic');
  await expect(page.locator('#mic')).toHaveText('Silenciar');
  await page.evaluate(() => {
    window.ownMic = localCall.tracks.mic;
  });
  await page.click('#mic');
  await expect(page.locator('#mic')).toHaveText('Falar');
  expect(
    await page.evaluate(() => [
      ownMic.readyState,
      localCall.tracks.screen.readyState,
      localCall.tracks.screenAudio.readyState,
    ]),
  ).toEqual(['ended', 'live', 'live']);
});

test('12 desligar vozes e restaurar preserva preferências individuais', async ({ page }) => {
  await speakers(page);
  await page.locator('.voiceToggle').first().click();
  await page.click('#muteAll');
  expect(
    await page.evaluate(() => [
      links.get('B').audio.mic.muted,
      voiceMuted('C'),
      links.get('A').audio.screenAudio.muted,
    ]),
  ).toEqual([true, true, false]);
  await page.click('#muteAll');
  expect(
    await page.evaluate(() => [voiceMuted('A'), links.get('B').audio.mic.muted, voiceMuted('C')]),
  ).toEqual([true, false, false]);
});
