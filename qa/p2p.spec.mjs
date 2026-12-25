import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {matchesAsset} from './files.mjs';

const live=process.env.SKYLIGHT_LIVE_SIGNAL==='1';
const endpoint='**/rest/v1/rpc/skylight_pair_exchange';
function fixture(){
 const records=new Map();
 return {records,async route(route){
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  const {p_action:a,p_token:t,p_payload:p}=route.request().postDataJSON();
  let r=records.get(t),out;
  if(r&&r.expires<=Date.now()){records.delete(t);r=undefined}
  if(a==='create'){if(r)out={status:'collision'};else{records.set(t,{offer:p,expires:Date.now()+300000});out={status:'created'}}}
  else if(a==='offer')out=r?{status:r.answer?'used':'ready',payload:r.answer?null:r.offer}:{status:'unavailable'};
  else if(a==='answer'){if(r&&!r.answer){r.answer=p;out={status:'sent'}}else out={status:'unavailable'}}
  else if(a==='poll')out=r?{status:r.answer?'ready':'waiting',payload:r.answer||null}:{status:'unavailable'};
  else if(a==='close'){records.delete(t);out={status:'closed'}}
  else throw Error('invalid signaling action: '+a);
  await route.fulfill({status:200,headers,json:out});
 }};
}
async function client(browser,f){
 const context=await browser.newContext();
 if(!live)await context.route(endpoint,r=>f.route(r));
 const page=await context.newPage();
 const res=await page.goto('/');
 if(process.env.SKYLIGHT_PUBLIC_SITE==='1'){
  expect(res.ok()).toBeTruthy();
  expect(matchesAsset('index.html',await res.body(),readFileSync('index.html'))).toBeTruthy();
  expect(res.headers()['permissions-policy']).toContain('microphone=(self)');
 }
 return {context,page};
}
async function configure(p,n,r){
 await p.locator('#nick').fill(n);
 if(r)await p.locator('#room').fill(r);
}
async function invite(p,first=false){
 await p.locator(first?'#host':'#newInvite').click();
 await expect(p.locator('#copyLink')).toBeVisible();
 return p.evaluate(()=>inviteURL());
}
async function join(p,link){
 await p.goto(link);
 await p.locator('#accept').click();
 await expect(p.locator('#presence')).toHaveText('Conectado ao anfitrião');
}
async function send(p,s){await p.locator('#message').fill(s);await p.locator('#send').click()}
test('WebRTC real: anfitrião, dois convidados, mensagens, histórico e encerramento',async({browser},info)=>{
 const f=fixture(), clients=[];
 try{
  for(let i=0;i<3;i++)clients.push(await client(browser,f));
  const [h,g,b]=clients.map(c=>c.page), room='QA '+randomUUID();
  await configure(h,'Anfitrião QA',room);
  await expect(h.locator('#direct')).toBeChecked();
  await expect(h.locator('input[type=password]')).toHaveCount(0);
  const link=await invite(h,true);
  await test.step('link alterado recusado',async()=>{
   await configure(b,'Convidado B');
   await b.goto(link.replace(/convite=(.)/,(_,first)=>'convite='+(first==='A'?'B':'A')));
   await b.locator('#accept').click();
   await expect(b.locator('#status')).toContainText('indisponível');
   await expect(b.locator('#send')).toBeDisabled();
   await b.locator('#stop').click();
  });
  await test.step('pareamento real e mensagens em duas direções',async()=>{
   await configure(g,'Convidado A');await join(g,link);
   await expect(h.locator('#presence')).toContainText('1 convidado');
   const stats=await g.evaluate(async()=>{
    const report=await hostPeer.pc.getStats();
    const transport=[...report.values()].find(x=>x.type==='transport'&&x.selectedCandidatePairId);
    const pair=transport&&report.get(transport.selectedCandidatePairId);
    return {state:hostPeer.pc.connectionState,channel:hostPeer.dc.readyState,pairState:pair?.state??null,local:pair?report.get(pair.localCandidateId)?.candidateType:null,remote:pair?report.get(pair.remoteCandidateId)?.candidateType:null};
   });
   expect(stats.state).toBe('connected');expect(stats.channel).toBe('open');
   expect(stats.pairState).toBe('succeeded');
   await info.attach('webrtc-stats',{body:JSON.stringify(stats,null,2),contentType:'application/json'});
   await send(h,'Olá, convidado QA');await expect(g.locator('#history')).toContainText('Olá, convidado QA');
   await send(g,'Olá, anfitrião QA');await expect(h.locator('#history')).toContainText('Olá, anfitrião QA');
   await expect(g.locator('#history')).toContainText('Olá, anfitrião QA');
   const literal='<img src=x onerror=alert(1)>';
   await send(g,literal);await expect(h.locator('#history')).toContainText(literal);
   await expect(h.locator('#history img')).toHaveCount(0);
  });
  await test.step('segundo convidado e histórico',async()=>{
   await configure(b,'Convidado B');await join(b,await invite(h));
   await expect(h.locator('#presence')).toContainText('2 convidado');
   await expect(b.locator('#history')).toContainText('Olá, anfitrião QA');
   await send(b,'Mensagem do terceiro QA');
   for(const p of [h,g,b])await expect(p.locator('#history')).toContainText('Mensagem do terceiro QA');
  });
  await test.step('encerrar sessão desconecta os clientes',async()=>{
   await h.locator('#stop').click();
   expect(await h.evaluate(()=>secret)).toBe('');
   for(const p of [h,g,b])await expect(p.locator('#send')).toBeDisabled();
  });
 }finally{
  for(const c of clients){await c.page.evaluate(()=>{if(typeof reset==='function')reset()}).catch(()=>{});await c.context.close();}
 }
});
test('formulário, cancelamento, expiração e criptografia',async({browser})=>{
 const f=fixture(), c=await client(browser,f),p=c.page;
 try{
  await p.locator('#host').click();await expect(p.locator('#status')).toContainText('Preencha');
  await configure(p,'QA', 'QA '+randomUUID());await invite(p,true);
  const tamperRejected=await p.evaluate(async()=>{
   const s=await seal({room,id:'qa',sdp:{sdp:'qa'}});
   const parts=s.split('.');parts[3]=(parts[3][0]==='A'?'B':'A')+parts[3].slice(1);
   try{await openCode(parts.join('.'));return false}catch{return true}
  });
  expect(tamperRejected).toBe(true);
  await p.locator('#cancelInvite').click();
  await expect(p.locator('#copyLink')).toBeHidden();
   expect(await p.evaluate(()=>secret)).toBe('');
  await expect(p.locator('#newInvite')).toBeVisible();
  if(!live){
   await expect.poll(()=>f.records.size).toBe(0);
   await invite(p);
   for(const v of f.records.values())v.expires=0;
   await expect(p.locator('#copyLink')).toBeHidden();
   expect(await p.evaluate(()=>secret)).toBe('');
   await expect(p.locator('#status')).toContainText('indisponível');
  }
 }finally{await p.evaluate(()=>reset()).catch(()=>{});await c.context.close()}
});

async function observeConnections(page) {
  await page.evaluate(() => {
    window.connectionLog = [];
    const seen = new WeakSet();
    const started = performance.now();
    setInterval(() => {
      for (const {pc} of peers.values()) {
        if (seen.has(pc)) continue;
        seen.add(pc);
        const record = () => {
          const candidates = description => (description?.sdp.match(/^a=candidate:/gm) || []).length;
          window.connectionLog.push({
            ms: Math.round(performance.now() - started),
            signaling: pc.signalingState, ice: pc.iceConnectionState,
            connection: pc.connectionState, gathering: pc.iceGatheringState,
            local: candidates(pc.localDescription), remote: candidates(pc.remoteDescription)
          });
        };
        record();
        for (const event of ['signalingstatechange','iceconnectionstatechange','connectionstatechange','icegatheringstatechange']) {
          pc.addEventListener(event, record);
        }
      }
    }, 100);
  });
}

test('convite por link no celular, participantes e mensagens não lidas', async ({browser}, info) => {
  test.skip(live, 'Este teste usa sinalização local e não cria convites no serviço ao vivo.');
  const f = fixture();
  const host = await client(browser, f);
  const guest = await client(browser, f);
  const h = host.page, g = guest.page;
  const room = 'Céu & mar #1 + amigos';
  try {
    for (const p of [h, g]) await p.setViewportSize({width: 390, height: 844});
    await observeConnections(h);
    await h.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      value: {writeText: async text => { window.lastCopy = text; }}
    }));
    await h.locator('#nick').fill('Lua');
    await h.locator('#room').fill(room);
    const invitation = await invite(h, true);
    await expect(h.locator('input[type=password]')).toHaveCount(0);
    await expect(h.locator('#remaining')).toHaveText(/^[0-5]:[0-5]\d$/);
    await h.locator('#copyLink').click();
    const link = new URL(await h.evaluate(() => window.lastCopy));
    expect(link.search).toBe('');
    expect(link.href).toEqual(invitation);
    expect(link.hash).toMatch(/^#convite=[\w-]{43}$/);
    const record = JSON.stringify([...f.records]);
    expect(record).not.toContain(link.hash.slice(9));
    expect(record).not.toContain(room);
    expect(decodeURIComponent(link.href)).not.toContain(room);
    expect(link.origin).toBe(new URL(h.url()).origin);

    await g.goto(link.href);
    await observeConnections(g);
    expect(new URL(g.url()).hash).toBe('');
    await expect(g.locator('#room')).toBeHidden();
    await expect(g.locator('#instructions')).toContainText('P2P direto');
    await expect(g.locator('#host')).toBeHidden();
    await g.locator('#nick').fill('Sol');
    await g.locator('#accept').click();
    await expect(g.locator('#presence')).toHaveText('Conectado ao anfitrião');
    await expect(g.locator('#chat')).toBeVisible();
    await expect(h.locator('#copyLink')).toBeHidden();
    await expect(g.locator('#title')).toContainText(room);
    for(const p of [h,g])expect(await p.evaluate(()=>secret)).toBe('');
    await expect(h.locator('#remaining')).toHaveText('');
    await expect(g.locator('#count')).toHaveText('2');
    await g.locator('#members').click();
    await expect(g.locator('#membersList li')).toHaveCount(2);
    await expect(g.locator('#membersList li').first()).toContainText('Lua');
    await expect(g.locator('#membersList li').last()).toContainText('Você');
    await g.locator('#roster .close').click();
    await send(g, 'Olá pelo celular');
    await expect(h.locator('#unread')).toHaveText('1');
    await h.locator('#tabChat').click();
    await expect(h.locator('#unread')).toBeHidden();
    await expect(h.locator('#history')).toContainText('Olá pelo celular');
    await expect(h.locator('#count')).toHaveText('2');
    await g.locator('#tabRoom').click();
    await g.locator('#stop').click();
    await expect(h.locator('#count')).toHaveText('1');
    await expect(h.locator('#membersList')).not.toContainText('Sol');
    await expect(g.locator('#history .msg')).toHaveCount(0);
    await expect(g.locator('#host')).toBeVisible();
    for (const p of [h, g]) {
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  } finally {
    const events = await Promise.all([h,g].map(p => p.evaluate(() => window.connectionLog).catch(() => [])));
    await info.attach('conexoes', {body:JSON.stringify({host:events[0],guest:events[1]}),contentType:'application/json'});
    await host.context.close();
    await guest.context.close();
  }
});

test('link inválido não inicia sessão e pode ser descartado com segurança', async ({page}) => {
  await page.goto('/#sala=Teste&convite=lua-lua-lua');
  await expect(page.locator('#status')).toContainText('Link inválido');
  await expect(page.locator('#room')).toHaveValue('');
  await expect(page.locator('#send')).toBeDisabled();
  await page.goto('/#convite=' + 'A'.repeat(43));
  await expect(page.locator('#accept')).toBeVisible();
  await page.locator('#dismiss').click();
  await expect(page.locator('#room')).toHaveValue('');
  await expect(page.locator('#incoming')).toHaveValue('');
  await expect(page.locator('#host')).toBeVisible();
});

test('entrada volta a funcionar após perder a apresentação e a confirmação', async ({browser}) => {
  const f = fixture();
  const contexts = [];
  const room = 'QA recuperação ' + randomUUID();
  try {
    // A interrupção afeta só os dois sinais escolhidos. O restante passa pelo WebRTC real.
    for (const drop of ['welcome', 'hello']) {
      const context = await browser.newContext();
      contexts.push(context);
      await context.route(endpoint, r => f.route(r));
      const page = await context.newPage();
      await page.goto('/');
      await page.evaluate(type => {
        window.attempts = 0;
        const send = sendWire;
        sendWire = (peer, message) => {
          if (message.type === type && ++window.attempts === 1) return true;
          return send(peer, message);
        };
      }, drop);
    }
    const [h, g] = contexts.map(c => c.pages()[0]);
    await configure(h, 'Lua', room);
    const link = await invite(h, true);
    await send(h, 'Antes de entrar');
    await configure(g, 'Sol');
    await join(g, link);
    await expect(g.locator('#count')).toHaveText('2');
    await expect(h.locator('#count')).toHaveText('2');
    await expect(g.locator('#history .msg p')).toHaveText(['Antes de entrar']);
    expect(await g.evaluate(() => window.attempts)).toBeGreaterThanOrEqual(3);
    expect(await h.evaluate(() => window.attempts)).toBeGreaterThanOrEqual(2);
    await send(g, 'Depois de entrar');
    for (const p of [h, g]) {
      await expect(p.locator('#history .msg p')).toHaveText(['Antes de entrar', 'Depois de entrar']);
    }
    await expect.poll(() => f.records.size).toBe(0);

    // Após a perda definitiva do canal, é necessário um convite novo, sem repetir o histórico.
    await g.evaluate(() => hostPeer.dc.close());
    await expect(g.locator('#send')).toBeDisabled();
    await expect(h.locator('#count')).toHaveText('1');
    await expect(g.locator('#incoming')).toHaveValue('');
    const nextLink = await invite(h);
    expect(nextLink).not.toBe(link);
    await g.goto(nextLink);
    await expect(g.locator('#incoming')).toBeHidden();
    await g.locator('#accept').click();
    await expect(g.locator('#presence')).toHaveText('Conectado ao anfitrião');
    await expect(h.locator('#count')).toHaveText('2');
    await send(h, 'De volta');
    await expect(g.locator('#history .msg p')).toHaveText(['Antes de entrar', 'Depois de entrar', 'De volta']);
  } finally {
    for (const context of contexts) await context.close();
  }
});

test('sair enquanto o serviço responde não altera a próxima sessão', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    // O segundo pedido termina primeiro. Nenhum dos pedidos sai do navegador.
    window.requests = [];
    exchange = () => new Promise(resolve => requests.push(resolve));
  });
  for (const room of ['Primeira sala', 'Segunda sala']) {
    await configure(page, 'Lua', room);
    await page.locator('#guest').click();
    await page.locator('#incoming').fill(new URL('/#convite=' + 'A'.repeat(43), page.url()).href);
    await page.locator('#accept').click();
    await expect(page.locator('#stop')).toBeEnabled();
    if (room === 'Primeira sala') {
      await page.waitForFunction(() => requests.length === 1);
      await page.locator('#stop').click();
      expect(await page.evaluate(()=>secret)).toBe('');
    }
  }
  await page.waitForFunction(() => requests.length === 2);
  await page.evaluate(() => requests[1]({status:'unavailable'}));
  await expect(page.locator('#status')).toContainText('indisponível');
  await page.goto('/#convite=' + 'A'.repeat(42) + 'Q');
  await expect(page.locator('#incoming')).toBeHidden();
  await page.evaluate(() => requests[0]({status:'unavailable'}));
  await expect(page.locator('#status')).toHaveText('');
  await expect(page.locator('#sideTitle')).toHaveText('Entrar por link');
  await expect(page.locator('#accept')).toBeEnabled();
  await page.locator('#dismiss').click();
  await expect(page.locator('#host')).toBeEnabled();
  await expect(page.locator('#send')).toBeDisabled();
});

test('chamada em grupo, compartilhamento, troca de link e remoção', async ({browser}) => {
  const f = fixture(), clients = [], errors = [];
  try {
    for (let i = 0; i < 3; i++) clients.push(await client(browser, f));
    const [h, g, b] = clients.map(c => c.page);
    for (const p of [h,g,b]) p.on('pageerror', e => errors.push(e.message));
    const room = 'QA chamada ' + randomUUID();
    await h.addInitScript(() => Object.defineProperty(navigator,'share',{
      value: async data => { window.shared = data; },
    }));
    await h.reload();
    await configure(h,'Lua',room);
    const link = await invite(h,true);
    await h.locator('#shareLink').click();
    const data = await h.evaluate(() => window.shared);
    expect(Object.keys(data).sort()).toEqual(['title','url']);
    expect(data.url).toBe(link);
    await g.setViewportSize({width:390, height:844});
    await g.locator('#nick').fill('Sol');
    await g.locator('#guest').click();
    await g.locator('#incoming').fill('https://example.com/' + new URL(link).hash);
    await g.locator('#accept').click();
    await expect(g.locator('#status')).toContainText('Link inválido');
    await g.locator('#incoming').fill(data.url);
    await g.locator('#accept').click();
    await expect(g.locator('#presence')).toHaveText('Conectado ao anfitrião');
    await configure(b,'Estrela');
    await join(b,await invite(h));
    for (const p of [h,g,b]) {
      await p.locator('#joinCall').click();
      await expect(p.locator('#mic')).toBeEnabled({timeout:10000});
      await expect(p.locator('#mic')).toHaveAttribute('aria-pressed','false');
      await expect(p.locator('#camera')).toHaveAttribute('aria-pressed','false');
    }
    for (const p of [h,g,b]) {
      await expect(p.locator('.tile')).toHaveCount(3);
      expect(await p.evaluate(() => links.size)).toBe(0);
    }
    await test.step('áudio e câmera simultâneos entre convidados', async () => {
      for (const key of ['mic','camera']) {
        await g.locator('#' + key).click();
        await expect(g.locator('#' + key)).toHaveAttribute('aria-pressed','true',{timeout:8000});
      }
      await expect.poll(() => g.evaluate(() => [...links.values()].map(l => l.pc.connectionState)),
        {timeout:30000}).toEqual(['connected','connected']);
      for (const p of [h,b]) {
        await expect.poll(() => p.evaluate(async () => {
          const link = links.get(roster.find(m => m.name === 'Sol').id);
          const stats = [...(await link.pc.getStats()).values()].filter(s => s.type === 'inbound-rtp');
          return [stats.some(s => s.kind === 'audio' && s.bytesReceived > 0),
            stats.some(s => s.kind === 'video' && s.framesDecoded > 0)];
        }), {timeout:18000}).toEqual([true,true]);
      }
      await g.locator('#mic').click();
      await expect(b.locator('#gallery .audible')).toHaveCount(0);
      await g.locator('#camera').click();
      for (const p of [h,g,b]) await expect.poll(() => p.evaluate(() => links.size)).toBe(0);
    });
    await test.step('vídeo e som da tela separados da câmera e do microfone', async () => {
      for (const key of ['camera','screen']) {
        await h.locator('#' + key).click();
        if (key === 'screen') await h.locator('#startScreen').click();
        await expect(h.locator('#callStatus')).not.toContainText(/indisponível|sem permissão/);
        await expect(h.locator('#' + key)).toHaveAttribute('aria-pressed','true',{timeout:9000});
      }
      await expect.poll(() => g.locator('#gallery video:visible').evaluateAll(v => v.filter(x => x.videoWidth > 0).length),
        {timeout:18000}).toBe(2);
      await expect(h.locator('#shareState')).toHaveText('Tela com áudio', {timeout:10000});
      await expect(h.locator('#mic')).toHaveAttribute('aria-pressed','false');
      await expect(h.locator('audio')).toHaveCount(0);
      expect(await h.evaluate(() => localCall.tracks.screen.contentHint)).toBe('motion');
      for (const settings of await h.evaluate(() => [...links.values()].map(l => {
        const p = l.senders.screen.getParameters();
        return [p.degradationPreference,p.encodings[0].maxFramerate];
      }))) expect(settings).toEqual(['maintain-resolution',60]);
      for (const p of [g,b]) {
        await expect.poll(() => p.evaluate(async () => {
          const link = links.get('host');
          if (!link?.audio.screenAudio || link.audio.mic) return false;
          const receiver = link.pc.getReceivers().find(r => r.track === link.tracks.screenAudio);
          const stats = [...(await receiver.getStats()).values()];
          return stats.some(s => s.type === 'inbound-rtp' && s.kind === 'audio' && s.totalAudioEnergy > 0)
            && link.audio.screenAudio.currentTime > 0 && !link.tracks.screenAudio.muted
            && !link.audio.screenAudio.paused && !link.audio.screenAudio.muted;
        }),{timeout:12000}).toBe(true);
      }
      await h.locator('#shareStats').click();
      await expect(h.locator('#outboundStats')).toContainText('Codificador',{timeout:5000});
      await h.locator('#refreshStats').click();
      await expect(h.locator('#outboundStats')).toContainText('Sol');
      console.log('Envio WebRTC', await h.locator('#outboundStats p').allTextContents());
      await h.locator('#statsDialog .close').click();
      await h.locator('#mic').click();
      await expect(g.locator('audio')).toHaveCount(2);
      await g.locator('.presenting').click();
      await expect(g.locator('#focusDialog')).toBeVisible();
      await g.locator('#focusSound').click();
      expect(await g.evaluate(() => [links.get('host').audio.screenAudio.muted,links.get('host').audio.mic.muted]))
        .toEqual([true,false]);
      await g.locator('#focusSound').click();
      await expect(g.locator('#focusSound')).toHaveText('Silenciar tela');
      await g.evaluate(() => links.get('host').audio.screenAudio.pause());
      await expect(g.locator('#focusSound')).toHaveText('Ativar som da tela');
      await g.locator('#focusSound').click();
      await expect.poll(() => g.evaluate(() => links.get('host').audio.screenAudio.paused)).toBe(false);
      await h.evaluate(() => {
        window.testAudio = localCall.tracks.screenAudio;
        const t = localCall.tracks.screen;
        t.stop();
        t.dispatchEvent(new Event('ended'));
      });
      await expect(g.locator('#focusDialog')).not.toBeVisible();
      await expect(g.locator('audio')).toHaveCount(1);
      expect(await g.evaluate(() => Object.keys(links.get('host').audio))).toEqual(['mic']);
      expect(await h.evaluate(() => [window.testAudio.readyState,localCall.tracks.mic.readyState]))
        .toEqual(['ended','live']);
      await h.locator('#mic').click();
      await expect(g.locator('audio')).toHaveCount(0);
      await expect(g.locator('#gallery video:visible')).toHaveCount(1);
      await send(h,'Mensagem durante a chamada');
      await expect(g.locator('#history')).toContainText('Mensagem durante a chamada');
    });
    await g.locator('#members').click();
    await expect(g.locator('.removeGuest')).toHaveCount(0);
    await g.locator('#roster .close').click();
    await h.locator('#members').click();
    await h.getByRole('button',{name:'Remover Estrela'}).click();
    await h.locator('#removeDialog .close').click();
    await expect(h.locator('#count')).toHaveText('3');
    await h.getByRole('button',{name:'Remover Estrela'}).click();
    await h.locator('#confirmRemove').click();
    await expect(b.locator('#call')).toBeHidden();
    await expect(b.locator('#send')).toBeDisabled();
    await expect(g.locator('.tile')).toHaveCount(2);
    await h.locator('#roster .close').click();
    await h.evaluate(() => { window.testCamera = localCall.tracks.camera; });
    await h.locator('#hangup').click();
    expect(await h.evaluate(() => window.testCamera.readyState)).toBe('ended');
    await expect(g.locator('.tile')).toHaveCount(1);
    await send(g,'Só texto');
    await expect(h.locator('#history')).toContainText('Só texto');
    await h.locator('#stop').click();
    await expect(g.locator('#call')).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    for (const {page,context} of clients) {
      await page.evaluate(() => reset()).catch(() => {});
      await context.close();
    }
  }
});

test('13 anexos sob demanda, controles locais e foto ao vivo entre três participantes',async({browser})=>{
  const f=fixture(),clients=[];
  try{
    for(let i=0;i<3;i++)clients.push(await client(browser,f));
    const [h,a,b]=clients.map(c=>c.page);
    const errors=[];
    for(const p of [h,a,b]) p.on('pageerror',e=>errors.push(e.message));
    await configure(h,'Lua','QA '+randomUUID());
    await configure(a,'Sol');
    await configure(b,'Mar');
    await join(a,await invite(h,true));
    await join(b,await invite(h));
    for(const p of [h,a,b])await p.click('#joinCall');
    await h.click('#screen');
    await h.click('#startScreen');
    await expect(a.locator('.presenting video')).toBeVisible();
    await a.click('#mic');
    await h.click('#mic');
    await expect(b.locator('audio')).toHaveCount(3,{timeout:18000});
    await b.locator('.voiceToggle').first().click();
    const states=p=>p.evaluate(()=>[links.get('host').audio.mic.muted,links.get('host').audio.screenAudio.muted]);
    expect(await states(b)).toEqual([true,false]);
    expect(await states(a)).toEqual([false,false]);
    await b.click('#muteAll');
    expect(await b.evaluate(()=>[...links.values()].every(l=>l.audio.mic.muted))).toBe(true);
    await b.click('#muteAll');
    expect(await states(b)).toEqual([true,false]);
    await h.click('#photoEdit');
    await h.setInputFiles('#photoFile','icon-192.png');
    for(const p of [a,b])await expect(p.locator('.avatar[data-member=host] img').first()).toBeAttached();
    await a.setViewportSize({width:390,height:844});
    const video=Buffer.from(await h.evaluate(async()=>{
      const rec=new MediaRecorder(new MediaStream([localCall.tracks.screen]));
      const blob=new Promise(resolve=>rec.ondataavailable=e=>resolve(e.data));
      rec.start();
      await new Promise(r=>setTimeout(r,350));
      rec.stop();
      return [...new Uint8Array(await (await blob).arrayBuffer())];
    }));
    async function share(p,key,name,mimeType,buffer){
      await p.click('#attach');
      const pick=p.waitForEvent('filechooser');
      await p.click('#'+key);
      await (await pick).setFiles({name,mimeType,buffer});
    }
    for(const [source,target,key,name,mime,data] of [
      [h,a,'sendPhoto','foto.png','image/png',readFileSync('icon-192.png')],
      [a,b,'sendVideo','tela.webm','video/webm',video],
      [b,h,'sendFile','dados.bin','application/octet-stream',Buffer.alloc(256001,77)],
    ]){
      await share(source,key,name,mime,data);
      const received=target.waitForEvent('download',{timeout:12000});
      await target.locator('.msg').filter({hasText:name}).getByRole('button',{name:'Baixar'}).click();
      const download=await received;
      expect(download.suggestedFilename()).toBe(name);
      expect(readFileSync(await download.path()).equals(data)).toBe(true);
    }
    await share(h,'sendFile','cancelar.bin','application/octet-stream',Buffer.alloc(4000000,1));
    const button=a.locator('.attachment button').last();
    await expect(a.locator('#history')).toContainText('cancelar.bin');
    await button.evaluate(el=>{el.click();el.click()});
    await expect(a.locator('.attachment').last()).toContainText('interrompida');
    await expect(h.locator('.attachment button').last()).toHaveText('Retirar');
    await h.locator('.attachment button').last().click();
    await expect(a.locator('.attachment').last()).toContainText('indisponível');
    await send(b,'Conversando após transferência');
    await expect(a.locator('#history')).toContainText('Conversando após transferência');
    await share(b,'sendFile','desconectar.bin','application/octet-stream',Buffer.alloc(700000,2));
    await expect(a.locator('#history')).toContainText('desconectar.bin');
    await b.evaluate(()=>{
      // Simula leitura lenta para provocar uma desconexão em meio à transferência.
      File.prototype.slice=()=>({arrayBuffer:()=>new Promise(()=>{})});
    });
    await a.locator('.attachment button').last().click();
    await expect(b.locator('.attachment button').last()).toHaveText('Cancelar');
    await b.click('#stop');
    await expect(a.locator('.attachment').last()).toContainText('indisponível');
    expect(errors).toEqual([]);
  }finally{
    for(const c of clients){await c.page.evaluate(()=>reset()).catch(()=>{});await c.context.close();}
  }
});

test('14 fila de links e transmissão de áudio local sem ativar o microfone',async({browser})=>{
  const f=fixture(), clients=[];
  try{
    for(let i=0;i<2;i++)clients.push(await client(browser,f));
    const [h,g]=clients.map(c=>c.page);
    await configure(h,'Lua','QA '+randomUUID());
    await configure(g,'Sol');
    await join(g,await invite(h,true));
    for(const p of [h,g]){await p.click('#joinCall');await p.click('#music');}
    for(const link of ['https://youtu.be/TEST_ONLY_1','https://open.spotify.com/track/test123',
      'https://soundcloud.com/test/example','https://music.apple.com/br/album/test/123?i=445']){
      await h.fill('#songLink',link);await h.click('#addLink');
    }
    await expect(g.locator('#queue a')).toHaveCount(4);
    await h.fill('#songLink','https://youtube.com.example.com/watch?v=TEST_ONLY_1');
    await h.click('#addLink');
    await expect(h.locator('#musicError')).not.toBeEmpty();
    await h.click('#clearMusic');
    await expect(g.locator('#queue li')).toHaveCount(0);
    // A short recording of the test browser's virtual microphone, never a physical input.
    const audio=await h.evaluate(async()=>{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const rec=new MediaRecorder(stream);
      const ready=new Promise(resolve=>rec.ondataavailable=e=>resolve(e.data));
      rec.start();await new Promise(r=>setTimeout(r,4200));rec.stop();
      const blob=await ready;
      stream.getTracks().forEach(t=>t.stop());
      return [...new Uint8Array(await blob.arrayBuffer())];
    });
    await h.setInputFiles('#songFile',{name:'Teste.webm',mimeType:'audio/webm',buffer:Buffer.from(audio)});
    await h.click('#playMusic');
    await expect(g.locator('#musicStatus')).toContainText('Tocando');
    await expect.poll(()=>g.evaluate(async()=>{
      const l=links.get('host');
      if (!l?.audio.music) return false;
      const stats=[...(await l.pc.getStats()).values()];
      return !l.audio.mic && stats.some(s=>s.type==='inbound-rtp' && s.trackIdentifier===l.tracks.music.id && s.totalAudioEnergy>0);
    }),{timeout:9000}).toBe(true);
    await g.click('#muteMusic');
    expect(await g.evaluate(()=>links.get('host').audio.music.muted)).toBe(true);
    await h.click('#playMusic');
    await expect(g.locator('#musicStatus')).toContainText('Na fila');
    await h.click('#playMusic');
    await expect(g.locator('#musicStatus')).toContainText('Tocando');
    await h.click('#clearMusic');
    await expect.poll(()=>g.evaluate(()=>links.size)).toBe(0);
    expect(await h.evaluate(()=>!player&&!localCall.tracks.mic&&!localCall.tracks.music)).toBe(true);
  }finally{
    for(const c of clients){await c.page.evaluate(()=>reset()).catch(()=>{});await c.context.close();}
  }
});

test('WebRTC real: tela inteira mantém a chamada audível, com som da guia e troca de microfone', async ({browser}) => {
  const f = fixture(), clients = [];
  try {
    for (let i = 0; i < 2; i++) clients.push(await client(browser, f));
    const [h, g] = clients.map(c => c.page);
    await configure(h, 'Lua', 'QA ' + randomUUID());
    await configure(g, 'Sol');
    await join(g, await invite(h, true));
    for (const p of [h, g]) {
      await p.click('#joinCall');
      await p.click('#mic');
    }
    const playing = (p, key) => p.evaluate(async key => {
      const link = [...links.values()][0], sound = link?.audio[key];
      if (!sound || sound.muted || sound.paused || !sound.currentTime) return false;
      const stats = [...(await link.pc.getStats()).values()];
      return stats.some(s => s.type === 'inbound-rtp' && s.trackIdentifier === link.tracks[key].id && s.totalAudioEnergy > 0);
    }, key);
    for (const p of [h, g]) await expect.poll(() => playing(p, 'mic')).toBe(true);
    await h.evaluate(() => {
      const devices = navigator.mediaDevices;
      const get = devices.getDisplayMedia.bind(devices);
      devices.getDisplayMedia = async options => {
        const stream = await get(options);
        if (options.systemAudio === 'include') {
          stream.getVideoTracks()[0].getSettings = () => ({displaySurface:'monitor'});
          window.mix = stream.getAudioTracks()[0];
          mix.getSettings = () => ({restrictOwnAudio:false});
        }
        return stream;
      };
    });
    await h.click('#screen');
    await h.click('#startScreen');
    await expect(h.locator('#echoNotice')).toBeVisible();
    await expect(g.locator('.presenting video')).toBeVisible();
    expect(await h.evaluate(() => [mix.readyState, [...links.values()][0].senders.screenAudio.track])).toEqual(['ended', null]);
    expect(await playing(h, 'mic')).toBe(true);
    await h.click('#tabSound');
    await expect.poll(() => playing(g, 'screenAudio')).toBe(true);
    await h.click('#micOptions');
    await expect(h.locator('#micDevice')).toBeEnabled();
    const newId = await h.locator('#micDevice option').last().getAttribute('value');
    await h.selectOption('#micDevice', newId);
    await h.click('#micApply');
    await expect.poll(() => h.evaluate(() => [...links.values()][0].senders.mic.track?.getSettings().deviceId)).toBe(newId);
    for (const p of [h, g]) await expect.poll(() => playing(p, 'mic')).toBe(true);
    expect(await playing(g, 'screenAudio')).toBe(true);
    await h.click('#screen');
    await expect(g.locator('.presenting')).toHaveCount(0);
    expect(await playing(h, 'mic')).toBe(true);
  } finally {
    for (const c of clients) {
      await c.page.evaluate(() => reset()).catch(() => {});
      await c.context.close();
    }
  }
});
