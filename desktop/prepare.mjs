// Only ship the reviewed web assets. Never copy the workspace or development server.
import {readFileSync,writeFileSync,copyFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {files} from '../qa/files.mjs';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
mkdirSync('dist',{recursive:true});
for (const f of Object.keys(files)) {
  if (!['index.html','install.js','sw.js'].includes(f)) copyFileSync('../'+f,'dist/'+f);
}
for (const f of ['desktop.css']) copyFileSync('ui/'+f,'dist/'+f);
// WebView2 may not route worklet fetches through its custom protocol handler.
// Embed the vetted, static processor once, without a network or filesystem request.
const processor = JSON.stringify(readFileSync('ui/sound.js','utf8'));
writeFileSync('dist/desktop.js','const skyProcessor = '+processor+';\n'+readFileSync('ui/desktop.js','utf8'));
let html = readFileSync('../index.html','utf8');
function replace(pattern,value) {
  const next = html.replace(pattern,value);
  if (html === next) throw Error('Revisar integração de desktop em '+pattern);
  html = next;
}
replace('src="./install.js"', 'src="./desktop.js"');
replace('<span id="shareState"', '<span id="audioWarning" role="status" hidden></span><span id="shareState"');
replace('</head>', '<link rel="stylesheet" href="./desktop.css"></head>');
replace('SkyLight P2P · v0.8.2','SkyLight Windows · v'+JSON.parse(readFileSync('tauri.conf.json')).version);
replace('<button id="install"', '<span id="assisted" class="tag" hidden>Rede SkyLight ativa</span><button id="install" hidden');
replace('<div id="choices">', `<div id="assistOption">
  <label><input type="checkbox" id="assist" checked> Rede SkyLight <span class="tag">Beta</span></label>
  <small>Se a conexão direta falhar entre dois apps Windows, tentar um canal criptografado via Iroh. Pode usar os servidores de retransmissão da n0.</small>
</div><div id="choices">`);
replace(/<fieldset>\s*<legend>Qualidade desejada/, `<div class="castGrid">
  <section class="castSource">
    <div class="castStage">
      <video muted autoplay playsinline id="sourcePreview" hidden></video>
      <div id="sourceEmpty">
        <svg class="icon" aria-hidden="true"><use href="#i-screen"/></svg>
        <strong>Prévia da transmissão</strong>
        <small>Somente você pode ver</small>
      </div>
    </div>
    <div class="castLine"><span id="sourceName" role="status"></span>
    <button id="pickSource" class="secondary">Escolher tela ou janela</button></div>
  </section>
  <fieldset><legend>Qualidade desejada`);
replace(/<label><input type="checkbox" id="includeAudio"[\s\S]*?<\/dialog>/,`
  </div>
  <label class="castAudio"><svg class="icon" aria-hidden="true"><use href="#i-sound"/></svg>
    <span>Áudio do computador<small>Inclui outros programas e notificações. Exclui a voz da chamada do SkyLight.</small></span>
    <input type="checkbox" id="includeAudio" checked>
  </label>
  <input type="checkbox" id="avoidEcho" checked hidden>
  <div class="castBottom">
    <span><svg class="icon" aria-hidden="true"><use href="#i-lock"/></svg> Só quem está na chamada</span>
    <button id="startScreen" class="primary" disabled><svg class="icon" aria-hidden="true"><use href="#i-screen"/></svg>Transmitir</button>
  </div>
</dialog>`);
replace(/Para transmitir som,\s*compartilhe a guia[\s\S]*?seleção sem áudio\./, 'Escolha a tela ou janela no Windows, confira a prévia e clique em Transmitir. O áudio inclui todos os outros programas. A captura isolada depende da versão do Windows.');
replace('Sem servidor\n        de retransmissão (TURN), algumas redes móveis ou corporativas podem impedir a conexão direta.', 'A Rede SkyLight funciona entre dois apps Windows com a opção ativa. O serviço de retransmissão pode ver endereços de rede e volume de tráfego. A disponibilidade depende da rede.');
replace('Conexão direta via WebRTC\';','WebRTC\';');
writeFileSync('dist/index.html',html);
