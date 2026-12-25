import {test, expect} from '@playwright/test';

test('Radmin VPN é opcional, o link seleciona a rede e a chave não fica na barra de endereços', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('#direct')).toBeChecked();
  await expect(page.locator('#vpnHint')).toBeHidden();
  const getSettings = () => page.evaluate(async () => {
    const pc = newConnection();
    try {
      const servers = pc.getConfiguration().iceServers.flatMap(s => s.urls);
      return {servers, token:await tokenFor('A'.repeat(43))};
    } finally { pc.close(); }
  });
  const direct = await getSettings();
  expect(direct.servers).toContain('stun:stun.l.google.com:19302');
  await page.locator('#radmin').check();
  await expect(page.locator('#vpnHint')).toBeVisible();
  const vpn = await getSettings();
  expect(vpn.servers).toEqual([]);
  expect(vpn.token).not.toBe(direct.token);
  await page.locator('#direct').check();
  await page.goto('/#convite=' + 'A'.repeat(43) + '&rede=radmin');
  await expect(page.locator('#instructions')).toContainText('Radmin VPN');
  expect(new URL(page.url()).hash).toBe('');
  expect(await getSettings()).toEqual(vpn);
  await expect(page.locator('#room')).toBeHidden();
  await expect(page.locator('#incoming')).toBeHidden();
  await expect(page.locator('#accept')).toBeEnabled();
  await page.locator('#dismiss').click();
  await expect(page.locator('#direct')).toBeChecked();
  expect(await getSettings()).toEqual(direct);
  for (const suffix of ['&rede=outra', '&rede=radmin&rede=radmin', '&convite=duplicado']) {
    await page.goto('/#convite=' + 'A'.repeat(43) + suffix);
    await expect(page.locator('#status')).toContainText('Link inválido');
    await expect(page.locator('#accept')).toBeHidden();
    expect(await page.evaluate(() => secret)).toBe('');
  }
});

test('Radmin VPN sem adaptador interrompe a entrada antes da sinalização e pede autorização só por clique', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.probes = {offers:0, captures:0, stopped:0, closed:0};
    exchange = async () => { probes.offers++; throw Error('Sinalização inesperada'); };
    newConnection = () => ({
      iceGatheringState:'complete',
      createDataChannel(){}, async createOffer(){}, async setLocalDescription(){},
      localDescription:{sdp:'a=candidate:1 1 udp 1234 hidden.local 45678 typ host\r\n'},
      close(){ probes.closed++; },
    });
    navigator.permissions.query = async () => ({state:'prompt'});
    navigator.mediaDevices.getUserMedia = async () => {
      probes.captures++;
      return {getTracks:() => [{stop(){ probes.stopped++; }}]};
    };
  });
  await page.locator('#nick').fill('Lua');
  await page.locator('#room').fill('Teste');
  await page.locator('#radmin').check();
  await page.locator('#host').click();
  await expect(page.locator('#status')).toContainText('26.x.x.x');
  await expect(page.locator('#copyLink')).toBeHidden();
  await expect(page.locator('#detect')).toBeEnabled();
  expect(await page.evaluate(() => probes)).toEqual({offers:0,captures:0,stopped:0,closed:1});
  await page.locator('#detect').click();
  await expect(page.locator('#vpnAccess')).toBeHidden();
  expect(await page.evaluate(() => probes)).toEqual({offers:0,captures:1,stopped:1,closed:2});
  await page.locator('#direct').check();
  await expect(page.locator('#status')).toBeEmpty();
  await page.goto('/#convite=' + 'A'.repeat(43) + '&rede=radmin');
  await page.locator('#accept').click();
  await expect(page.locator('#status')).toContainText('26.x.x.x');
  expect(await page.evaluate(() => probes)).toEqual({offers:0,captures:1,stopped:1,closed:3});
  await expect(page.locator('#accept')).toBeEnabled();
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw Error(); }; });
  await page.locator('#detect').click();
  await expect(page.locator('#status')).toContainText('permissão');
  await expect(page.locator('#dismiss')).toBeEnabled();
});

test('Radmin VPN restringe ofertas, respostas e candidatos de mídia e encerra se a rota mudar', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const vpn = 'candidate:12 1 UDP 1234 26.10.0.2 49821 typ host generation 0';
    const other = vpn.replace('26.10.0.2','192.0.2.1');
    const lines = [vpn, other, vpn.replace('UDP','tcp'), vpn.replace('host','srflx'),
      vpn.replace('host','relay'), vpn.replace('26.10.0.2','abc.local'), vpn.replace('26.10','26.999')];
    const sdp = ['v=0','c=IN IP4 192.0.2.1','a=rtcp:9 IN IP4 192.0.2.1', ...lines.map(l=>'a='+l),''].join('\r\n');
    const untouched = routeSDP(sdp) === sdp;
    network = 'radmin';
    const routed = chatDescription({type:'answer',sdp});
    let rejected = false;
    try { chatDescription({type:'offer',sdp:'a='+other}); } catch { rejected = true; }
    const received = [];
    const link = {id:'mock', pc:{remoteDescription:{},addIceCandidate:async c=>received.push(c.candidate)}};
    links.set(link.id,link);
    for (const candidate of lines) await receiveSignal(link,{ice:{candidate}});
    links.delete(link.id);
    let failures = 0;
    const pair = {local:{address:'26.10.0.1'},remote:{address:'26.10.0.2'}};
    const ice = {getSelectedCandidatePair:()=>pair};
    guardVPN(ice,()=>failures++);
    const valid = failures === 0;
    pair.remote.address = '192.0.2.2';
    ice.onselectedcandidatepairchange();
    return {untouched,routed,rejected,received,vpn,valid,failures};
  });
  expect(result.untouched && result.valid && result.rejected).toBe(true);
  expect(result.routed.sdp).not.toContain('192.0.2.1');
  expect(result.routed.sdp.split('\r\n').filter(l=>l.startsWith('a=candidate:'))).toEqual(['a='+result.vpn]);
  expect(result.received).toEqual([result.vpn]);
  expect(result.failures).toBe(1);
});
