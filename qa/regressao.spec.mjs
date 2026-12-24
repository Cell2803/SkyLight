import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';

test('regressão: convite de uso único, tentativas de sinalização e limites de mensagens',async({browser},info)=>{
 const records=new Map();let pollFailures=2,failuresObserved=0;
 const clients=[];
 async function newClient(name){
  const context=await browser.newContext();clients.push(context);
  await context.route('**/rest/v1/rpc/skylight_pair_exchange',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   const {p_action:a,p_token:t,p_payload:p}=route.request().postDataJSON();
   const r=records.get(t);let out;
   if(a==='create'){if(r)out={status:'collision'};else{records.set(t,{offer:p});out={status:'created'}}}
   else if(a==='offer')out=r&&!r.answer?{status:'ready',payload:r.offer}:{status:'unavailable'};
   else if(a==='answer'){if(r&&!r.answer){r.answer=p;out={status:'sent'}}else out={status:'unavailable'}}
   else if(a==='poll'){
    if(pollFailures>0){pollFailures--;failuresObserved++;return route.fulfill({status:503,headers,json:{}})}
    out=r?{status:r.answer?'ready':'waiting',payload:r.answer||null}:{status:'unavailable'};
   }else if(a==='close'){records.delete(t);out={status:'closed'}}
   else throw Error('unexpected action '+a);
   await route.fulfill({status:200,headers,json:out});
  });
  const page=await context.newPage();await page.goto('/');
  await page.locator('#nick').fill(name);await page.locator('#room').fill(room);
  return page;
 }
 const room='QA regressão '+randomUUID();
 try{
  const h=await newClient('Anfitrião QA'),g=await newClient('Convidado QA'),b=await newClient('Reutilização QA');
  await h.locator('#gen').click();const pw=await h.locator('#password').inputValue();
  await h.locator('#host').click();await expect(h.locator('#outgoing')).toHaveValue(/^[a-z]+-[a-z]+$/);
  const words=await h.locator('#outgoing').inputValue();
  await test.step('recuperação após dois erros HTTP 503',async()=>{
   await g.locator('#password').fill(pw);await g.locator('#guest').click();
   await g.locator('#incoming').fill(words);await g.locator('#accept').click();
   await expect(g.locator('#presence')).toHaveText('Conectado ao anfitrião');
   await expect(h.locator('#presence')).toContainText('1 convidado');
   expect(failuresObserved).toBe(2);
  });
  await test.step('convite já utilizado não permite outro ingresso',async()=>{
   await expect.poll(()=>records.size).toBe(0);
   await b.locator('#password').fill(pw);await b.locator('#guest').click();
   await b.locator('#incoming').fill(words);await b.locator('#accept').click();
   await expect(b.locator('#status')).toContainText('indisponível');
   await expect(b.locator('#send')).toBeDisabled();
  });
  await test.step('limite de frequência e mensagens inválidas',async()=>{
   await g.evaluate(()=>{
    const dc=hostPeer.dc;
    dc.send(JSON.stringify({type:'send',body:'   '}));
    dc.send(JSON.stringify({type:'send',body:'x'.repeat(4001)}));
    for(let i=0;i<26;i++)dc.send(JSON.stringify({type:'send',body:'QA limite '+i}));
   });
   await expect(g.locator('#status')).toContainText('Limite de mensagens');
   await expect(h.locator('#history .msg')).toHaveCount(25);
   await expect(h.locator('#history')).toContainText('QA limite 24');
   await expect(h.locator('#history')).not.toContainText('QA limite 25');
  });
  await test.step('limite do histórico local',async()=>{
   await h.evaluate(()=>{for(let i=0;i<310;i++)publish('QA','Histórico '+i)});
   await expect(h.locator('#history .msg')).toHaveCount(300);
   expect(await h.evaluate(()=>history.length)).toBe(300);
   await expect(h.locator('#history')).toContainText('Histórico 309');
  });
 }finally{
  for(const c of clients){for(const p of c.pages())await p.evaluate(()=>reset()).catch(()=>{});await c.close();}
 }
});

test('o convidado se apresenta uma única vez mesmo com o canal já aberto', async ({page}) => {
  await page.goto('/');
  const results = await page.evaluate(() => {
    mode = 'guest';
    nick = 'Convidado QA';
    function simulate(initialState, closed = false) {
      const sent = [];
      const channel = {
        readyState: initialState,
        bufferedAmount: 0,
        send: data => sent.push(JSON.parse(data)),
      };
      bind({closed}, channel);
      const beforeOpen = sent.length;
      channel.readyState = 'open';
      channel.onopen?.();
      channel.onopen?.();
      return {beforeOpen, sent};
    }
    return [simulate('open'), simulate('connecting'), simulate('open', true)];
  });
  const hello = {type:'hello', nick:'Convidado QA'};
  expect(results).toEqual([
    {beforeOpen:1, sent:[hello]},
    {beforeOpen:0, sent:[hello]},
    {beforeOpen:0, sent:[]},
  ]);
});

test('anfitrião aguarda o canal abrir para confirmar uma apresentação antecipada', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    mode = 'host';
    nick = 'Lua';
    room = 'Sala de teste';
    const sent = [];
    const channel = {
      readyState: 'connecting', bufferedAmount: 0,
      send: data => sent.push(JSON.parse(data).type),
    };
    const peer = {id:'guest', ready:false, closed:false};
    peers.set(peer.id, peer);
    bind(peer, channel);
    const hello = {data:JSON.stringify({type:'hello',nick:'Sol'})};
    channel.onmessage(hello);
    const before = {ready:peer.ready, count:sent.length};
    channel.readyState = 'open';
    channel.onopen?.();
    channel.onmessage(hello);
    return {before, ready:peer.ready, sent};
  });
  expect(result).toEqual({
    before:{ready:false, count:0}, ready:true, sent:['welcome','members']
  });
});

test('as tentativas são limitadas e param ao encerrar a sessão', async ({page}) => {
  await page.clock.install();
  await page.goto('/');
  await page.evaluate(() => {
    mode = 'guest';
    nick = 'Sol';
    window.attempts = [];
    const channel = {
      readyState: 'open', bufferedAmount: 0, close() {},
      send: data => attempts.push(JSON.parse(data).attempt ?? 0),
    };
    const p = {id:'guest', pc:{close(){}}, ready:false, closed:false};
    hostPeer = p;
    peers.set(p.id, p);
    bind(p, channel);
  });
  await page.clock.runFor(15000);
  expect(await page.evaluate(() => attempts)).toEqual([0,1,2,3]);
  await page.evaluate(() => {
    bind(hostPeer, hostPeer.dc);
    reset();
  });
  await page.clock.runFor(30000);
  expect(await page.evaluate(() => attempts)).toEqual([0,1,2,3,0]);
  await expect(page.locator('#send')).toBeDisabled();
  await expect(page.locator('#host')).toBeEnabled();
});

test('queda breve preserva o rascunho e uma queda longa libera nova entrada', async ({page}) => {
  await page.clock.install();
  await page.goto('/');
  await page.evaluate(() => {
    mode = 'guest';
    const p = {
      id:'guest', ready:true, closed:false, dc:{readyState:'open',close(){}},
      pc:{connectionState:'connected',close(){}},
    };
    hostPeer = p;
    peers.set(p.id, p);
    window.changeState = state => {
      p.pc.connectionState = state;
      updateConnection(p);
    };
    refresh();
  });
  await page.locator('#message').fill('rascunho local');
  await page.evaluate(() => changeState('disconnected'));
  await expect(page.locator('#presence')).toContainText('Reconectando');
  await expect(page.locator('#send')).toBeDisabled();
  await page.clock.runFor(3000);
  await page.evaluate(() => changeState('connected'));
  await page.clock.runFor(21000);
  await expect(page.locator('#message')).toHaveValue('rascunho local');
  await expect(page.locator('#send')).toBeEnabled();
  await expect(page.locator('#presence')).toHaveText('Conectado ao anfitrião');
  await page.evaluate(() => changeState('disconnected'));
  await page.clock.runFor(21000);
  await expect(page.locator('#send')).toBeDisabled();
  await expect(page.locator('#incoming')).toBeVisible();
  await expect(page.locator('#status')).toContainText('novo convite');
});
