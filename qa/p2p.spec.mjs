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
async function configure(p,n,r,pw){
 await p.locator('#nick').fill(n);await p.locator('#room').fill(r);
 if(pw)await p.locator('#password').fill(pw);else await p.locator('#gen').click();
}
async function invite(p,first=false){
 await p.locator(first?'#host':'#newInvite').click();
 await expect(p.locator('#outgoing')).toHaveValue(/^[a-z]+-[a-z]+$/);
 return p.locator('#outgoing').inputValue();
}
async function join(p,w){
 await p.locator('#guest').click();
 await p.locator('#incoming').fill(w.toUpperCase().replace('-',' '));
 await p.locator('#accept').click();
 await expect(p.locator('#presence')).toHaveText('Conectado ao anfitrião');
}
async function send(p,s){await p.locator('#message').fill(s);await p.locator('#send').click()}
test('WebRTC real: anfitrião, dois convidados, mensagens, histórico e encerramento',async({browser},info)=>{
 const f=fixture(), clients=[];
 try{
  for(let i=0;i<3;i++)clients.push(await client(browser,f));
  const [h,g,b]=clients.map(c=>c.page), room='QA '+randomUUID();
  await test.step('gerar senha e convite',async()=>{
   await configure(h,'Anfitrião QA',room);
   await expect(h.locator('#password')).toHaveValue(/^[A-Za-z0-9_-]{22}$/);
  });
  const password=await h.locator('#password').inputValue();
  const words=await invite(h,true);
  await test.step('senha incorreta recusada',async()=>{
   await configure(b,'Convidado B',room,password[0]==='A'?'B'+password.slice(1):'A'+password.slice(1));
   await b.locator('#guest').click();await b.locator('#incoming').fill(words);await b.locator('#accept').click();
   await expect(b.locator('#status')).toContainText('indisponível');
   await expect(b.locator('#send')).toBeDisabled();
   await b.locator('#stop').click();
  });
  await test.step('pareamento real e mensagens em duas direções',async()=>{
   await configure(g,'Convidado A',room,password);await join(g,words);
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
   await configure(b,'Convidado B',room,password);await join(b,await invite(h));
   await expect(h.locator('#presence')).toContainText('2 convidado');
   await expect(b.locator('#history')).toContainText('Olá, anfitrião QA');
   await send(b,'Mensagem do terceiro QA');
   for(const p of [h,g,b])await expect(p.locator('#history')).toContainText('Mensagem do terceiro QA');
  });
  await test.step('encerrar sessão desconecta os clientes',async()=>{
   await h.locator('#stop').click();
   await expect(h.locator('#password')).toHaveValue('');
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
  await expect(p.locator('#outgoing')).toHaveValue('');
  await expect(p.locator('#newInvite')).toBeVisible();
  if(!live){
   await expect.poll(()=>f.records.size).toBe(0);
   await invite(p);
   for(const v of f.records.values())v.expires=0;
   await expect(p.locator('#outgoing')).toHaveValue('');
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
    const words = await invite(h, true);
    const password = await h.locator('#password').inputValue();
    expect(password).toMatch(/^[A-Za-z0-9_-]{22}$/);
    await expect(h.locator('#password')).toHaveAttribute('type','password');
    await expect(h.locator('#remaining')).toHaveText(/^[0-5]:[0-5]\d$/);
    await h.locator('#copyLink').click();
    const link = new URL(await h.evaluate(() => window.lastCopy));
    expect(link.search).toBe('');
    expect(link.href).not.toContain(password);
    expect(Object.fromEntries(new URLSearchParams(link.hash.slice(1)))).toEqual({sala:room,convite:words});
    expect(link.origin).toBe(new URL(h.url()).origin);

    await g.goto(link.href);
    await observeConnections(g);
    expect(new URL(g.url()).hash).toBe('');
    await expect(g.locator('#room')).toHaveValue(room);
    await expect(g.locator('#password')).toHaveValue('');
    await expect(g.locator('#host')).toBeHidden();
    await g.locator('#nick').fill('Sol');
    await g.locator('#password').fill(password);
    await g.locator('#guest').click();
    await expect(g.locator('#incoming')).toHaveValue(words);
    await g.locator('#accept').click();
    await expect(g.locator('#presence')).toHaveText('Conectado ao anfitrião');
    await expect(g.locator('#chat')).toBeVisible();
    await expect(h.locator('#copyLink')).toBeHidden();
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
  await page.goto('/#sala=Teste&convite=lua-sol');
  await expect(page.locator('#room')).toHaveValue('Teste');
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
    const words = await invite(h, true);
    await send(h, 'Antes de entrar');
    await configure(g, 'Sol', room, await h.locator('#password').inputValue());
    await join(g, words);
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
    const nextWords = await invite(h);
    await g.goto(await h.evaluate(() => inviteURL()));
    await expect(g.locator('#incoming')).toHaveValue(nextWords);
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
    await page.locator('#incoming').fill('lua-sol');
    await page.locator('#accept').click();
    await expect(page.locator('#stop')).toBeEnabled();
    if (room === 'Primeira sala') {
      await page.waitForFunction(() => requests.length === 1);
      await page.locator('#stop').click();
      await expect(page.locator('#password')).toHaveValue('');
    }
  }
  await page.waitForFunction(() => requests.length === 2);
  await page.evaluate(() => requests[1]({status:'unavailable'}));
  await expect(page.locator('#status')).toContainText('indisponível');
  await page.goto('/#sala=Segunda+sala&convite=lua-cafe');
  await expect(page.locator('#incoming')).toHaveValue('lua-cafe');
  await page.evaluate(() => requests[0]({status:'unavailable'}));
  await expect(page.locator('#status')).toContainText('Novo convite recebido');
  await expect(page.locator('#sideTitle')).toHaveText('Segunda sala');
  await expect(page.locator('#accept')).toBeEnabled();
  await page.locator('#stop').click();
  await expect(page.locator('#host')).toBeEnabled();
  await expect(page.locator('#send')).toBeDisabled();
});

test('chamada em grupo, compartilhamento, correção da senha e remoção', async ({browser}) => {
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
    await invite(h,true);
    const pw = await h.locator('#password').inputValue();
    await h.locator('#shareLink').click();
    const data = await h.evaluate(() => window.shared);
    expect(Object.keys(data).sort()).toEqual(['title','url']);
    expect(JSON.stringify(data)).not.toContain(pw);
    await g.setViewportSize({width:390, height:844});
    await g.goto(data.url);
    await g.locator('#nick').fill('Sol');
    await g.locator('#password').fill((pw[0] === 'A' ? 'B' : 'A') + pw.slice(1));
    await g.locator('#guest').click();
    await g.locator('#accept').click();
    await expect(g.locator('#status')).toContainText('indisponível');
    await g.locator('#editEntry').click();
    await expect(g.locator('#room')).toHaveValue(room);
    await expect(g.locator('#password')).toHaveValue('');
    await g.locator('#password').fill(pw);
    await g.locator('#guest').click();
    await g.locator('#accept').click();
    await expect(g.locator('#presence')).toHaveText('Conectado ao anfitrião');
    await configure(b,'Estrela',room,pw);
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
