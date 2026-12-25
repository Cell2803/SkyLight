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

test('07 tela inteira com som evita retorno e restaura as vozes', async ({ page }) => {
  await call(page);
  await page.evaluate(() => {
    const get = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      const media = await get(options);
      media.getVideoTracks()[0].getSettings = () => ({ displaySurface: 'monitor' });
      media.getAudioTracks()[0].getSettings = () => ({ restrictOwnAudio: window.separated });
      window.requested = options.audio.restrictOwnAudio;
      return media;
    };
  });
  for (const separate of [false, true]) {
    await page.evaluate((value) => {
      window.separated = value;
    }, separate);
    await page.click('#screen');
    await page.click('#startScreen');
    await expect(page.locator('#sharing')).toBeVisible();
    expect(
      await page.evaluate(() => [
        window.requested,
        voiceMuted('test'),
        localCall.tracks.screenAudio.readyState,
      ]),
    ).toEqual([true, !separate, 'live']);
    await page.click('#screen');
    expect(await page.evaluate(() => voiceMuted('test'))).toBe(false);
  }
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
