import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';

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
 await page.goto('/');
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
