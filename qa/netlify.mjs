import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {securityHeaders} from './headers.mjs';
import {createHash} from 'node:crypto';
import {siteFiles as files,installer,installerHash,matchesAsset} from './files.mjs';

const site = 'https://superb-croissant-2636e0.netlify.app';
const siteId = '8f8fd6da-a786-4d08-b351-4dbdbcfb200b';
const repo = 'Cell2803/SkyLight';
const token = process.env.NETLIFY_AUTH_TOKEN;
const action = process.argv[2];
assert(['package','publish','verify'].includes(action), 'Escolha package, publish ou verify');
const assets = Object.entries(files).map(([path]) => [path,readFileSync(path)]);
const headers = securityHeaders(assets[0][1]);
const binary = assets.find(([name]) => name === installer)[1];
assert.equal(createHash('sha256').update(binary).digest('hex'),installerHash,'Instalador diferente do validado');

function pack() {
  const dir = mkdtempSync(join(tmpdir(), 'skylight-'));
  try {
    mkdirSync(join(dir,'downloads'));
    for (const [path,bytes] of assets) writeFileSync(join(dir,path),bytes);
    const rules = Object.entries(headers).map(([k,v]) => '  '+k+': '+v);
    writeFileSync(join(dir,'_headers'), ['/*', ...rules, '/sw.js','  Cache-Control: no-cache',
      '/'+installer,'  Content-Disposition: attachment','  Content-Type: application/octet-stream',''].join('\n'));
    execFileSync('zip',['-X','-q','site.zip',...Object.keys(files),'_headers'],{cwd:dir});
    return readFileSync(join(dir,'site.zip'));
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

function github(path) {
  return JSON.parse(execFileSync('gh',['api','repos/'+repo+'/'+path],{encoding:'utf8'}));
}
async function netlify(path,body) {
  const response = await fetch('https://api.netlify.com/api/v1/'+path,{
    method: body ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(45000),
    headers:{Authorization:'Bearer '+token,...(body ? {'Content-Type':'application/zip'} : {})}, body,
  });
  if (!response.ok) throw Error('Netlify HTTP '+response.status);
  return response.json();
}
async function publish() {
  assert(token, 'Defina NETLIFY_AUTH_TOKEN no ambiente');
  const sha = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  execFileSync('git',['diff','--exit-code','--quiet','HEAD','--',...Object.keys(files),'qa','package.json']);
  const {workflow_runs} = github('actions/workflows/qa.yml/runs?branch=main&event=push&head_sha='+sha);
  const run = workflow_runs.find(r => r.head_sha === sha && r.head_branch === 'main' && r.event === 'push');
  assert.equal(run?.conclusion,'success','A suíte da main ainda não foi aprovada para este commit');
  const target = await netlify('sites/'+siteId);
  assert.equal(target.id,siteId);
  assert.equal(target.ssl_url,site);
  assert(!target.published_deploy?.locked,'Publicação bloqueada pelo projeto');
  console.log('Destino:',site,'Publicação anterior:',target.published_deploy?.id);
  const archive = pack();
  assert.equal(github('commits/main').sha,sha,'A main mudou. Valide a nova versão.');
  const {id} = await netlify('sites/'+siteId+'/deploys?title=SkyLight%20'+sha.slice(0,12), archive);
  assert.match(id,/^[a-z0-9]+$/i);
  console.log('Publicação:',id);
  for (let i=0;i<48;i++) {
    const deploy = await netlify('deploys/'+id);
    if (deploy.state === 'error') throw Error('O Netlify recusou o pacote.');
    if (deploy.state === 'ready' && deploy.published_at) {
      assert.equal((await netlify('sites/'+siteId)).published_deploy.id,id);
      return;
    }
    await wait(2500);
  }
  throw Error('A publicação não ficou pronta no prazo. Consulte o painel antes de repetir.');
}
async function verify() {
  for (const [path,bytes] of assets) {
    const response = await fetch(site+'/'+(path === 'index.html' ? '' : path),{
      redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(18000),
    });
    assert(response.ok && matchesAsset(path,Buffer.from(await response.arrayBuffer()),bytes),'Diferença em '+path);
    if (path === 'index.html') {
      for (const [k,v] of Object.entries(headers)) assert.equal(response.headers.get(k),v,k);
    }
  }
  console.log('Conteúdo e cabeçalhos validados em',site);
}
if (action === 'package') {
  const out = process.argv[3] || 'SkyLight-candidate.zip';
  writeFileSync(out,pack());
  console.log(out);
} else {
  if (action === 'publish') await publish();
  for (let i=0;;i++) {
    try { await verify(); break; }
    catch(error) {
      if (i >= (action === 'publish' ? 6 : 0)) throw error;
      await wait(3000);
    }
  }
}
