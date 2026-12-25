'use strict';

// Only room members who explicitly join the call negotiate media connections.
// Each pair has a separate connection. The host routes signaling, never media.
const callLimit = 6;
const sources = ['mic', 'camera', 'screen'];
const withScreenAudio = [...sources, 'screenAudio'];
const withMusic = [...withScreenAudio, 'music'];
const mediaKind = key => key === 'camera' || key === 'screen' ? 'video' : 'audio';
const light = (navigator.hardwareConcurrency || 2) <= 4 || navigator.deviceMemory <= 4;
const videoProfile = {width:1280, height:720, fps:60};
const fullVideo = {width:1920, height:1080, fps:30};
const compactVideo = {width:960, height:540, fps:24};
const textProfile = light ? {width:1024, height:640, fps:6} : {width:1440, height:900, fps:12};
const transmitting = flags => flags?.mic || flags?.camera || flags?.screen || flags?.music;
const links = new Map();
const tiles = new Map();
let localCall = null;
const myId = () => mode === 'host' ? 'host' : hostPeer?.id;
const callers = () => roster.filter(m => m.call);
const inRoom = () => mode === 'host' || (mode === 'guest' && hostPeer?.ready && !hostPeer.interrupted);
const hasScreen = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
const hint = text => { $('callStatus').textContent = text; };
const screenProfile = () => $('videoMode').checked ? videoProfile : $('fullHD').checked ? fullVideo : $('compactMode').checked ? compactVideo : textProfile;

function readFlags(value) {
  if (!value || typeof value.key !== 'string' || !/^[a-zA-Z0-9_-]{12}$/.test(value.key)) return null;
  const flags = {key: value.key, mic: value.mic === true, camera: value.camera === true, screen: value.screen === true};
  // Older clients only negotiate mic/camera/screen. Preserve the distinction between absent and false.
  if (typeof value.screenAudio === 'boolean') flags.screenAudio = flags.screen && value.screenAudio;
  if (typeof value.music === 'boolean') flags.music = value.music;
  return flags;
}

function localFlags() {
  if (!localCall) return null;
  const {key, tracks} = localCall;
  return {key, mic: !!tracks.mic, camera: !!tracks.camera, screen: !!tracks.screen, screenAudio: !!tracks.screenAudio, music: !!tracks.music};
}

function announce() {
  if (mode === 'host') {
    syncRoster();
    return true;
  }
  return hostPeer?.ready && sendWire(hostPeer, {type: 'call', state: localFlags()});
}

function updateCallControls() {
  const count = callers().length;
  $('joinCall').hidden = !inRoom() || !!localCall;
  $('joinCall').disabled = count >= callLimit;
  $('joinCall').title = count >= callLimit ? 'Chamada lotada' : 'Entrar com microfone e câmera desligados';
  $('callCount').textContent = count || '';
  $('call').hidden = !localCall;
  $('music').hidden = !localCall;
  $('chat').classList.toggle('calling', !!localCall);
  $('tabChat').classList.toggle('calling', !!localCall);
  const sharing = !!localCall?.tracks.screen;
  $('sharing').hidden = !sharing;
  $('echoNotice').hidden = !sharing || !localCall.blockedMix || !!localCall.tracks.screenAudio;
  $('tabSound').hidden = !sharing || !localCall.wantSound || (!!localCall.tracks.screenAudio && !localCall.tabAudio);
  $('tabSound').textContent = localCall?.tabAudio ? 'Parar áudio da guia' : 'Adicionar áudio de uma guia';
  if (!sharing && $('soundHelp').open) $('soundHelp').close();
  if (!sharing && $('statsDialog').open) $('statsDialog').close();
  if (!localCall && $('screenOptions').open) $('screenOptions').close();
  if (!localCall) return;
  if (sharing) {
    const sound = localCall.tracks.screenAudio;
    $('shareState').textContent = !sound ? 'Tela sem áudio' : sound.muted ? 'Áudio suspenso'
      : localCall.silent ? 'Sem sinal de áudio' : localCall.audible ? 'Tela com áudio' : 'Áudio selecionado';
    $('shareState').classList.toggle('warning', !!(sound?.muted || localCall.silent || (!sound && localCall.wantSound)));
    $('tabSound').disabled = $('changeSource').disabled = localCall.pending.has('screen') || !inRoom();
  }
  const labels = {mic:'microfone', camera:'câmera', screen:'compartilhamento de tela'};
  for (const key of sources) {
    const btn = $(key);
    const active = !!localCall.tracks[key];
    btn.disabled = (localCall.pending.has(key) && !active) || (!active && (!localCall.accepted || !inRoom()));
    if (key === 'mic') btn.querySelector('span').textContent = active ? 'Silenciar' : 'Falar';
    btn.setAttribute('aria-pressed', String(active));
    btn.title = (active ? 'Desativar ' : 'Ativar ') + labels[key] + (key === 'mic' ? ' (Alt+M)' : '');
    btn.setAttribute('aria-label', btn.title);
  }
  const all = $('muteAll');
  $('micOptions').disabled = localCall.pending.has('mic') || !inRoom() || !localCall.accepted;
  all.title = localCall.deaf ? 'Voltar a ouvir a chamada' : 'Silenciar todas as vozes recebidas';
  all.setAttribute('aria-label', all.title);
  all.setAttribute('aria-pressed', String(!!(localCall.deaf)));
  all.querySelector('span').textContent = localCall.deaf ? 'Ouvir' : 'Vozes';
  $('screen').hidden = !hasScreen;
}

$('joinCall').onclick = () => {
  if (!inRoom() || localCall || callers().length >= callLimit) return;
  localCall = {key: b64(random(9)), micId: preferredMic(), tracks: {}, muted: new Set(), pending: new Set(), accepted: false};
  checkScreenCodecs();
  localCall.timer = setTimeout(() => {
    if (localCall && !localCall.accepted) {
      leaveCall();
      toast('Sem resposta do anfitrião. Tente entrar novamente.');
    }
  }, 12000);
  hint('Microfone e câmera desligados' + (hasScreen ? '.' : '. Este navegador não permite transmitir a tela.'));
  if (!announce()) {
    leaveCall(false);
    toast('Não foi possível entrar na chamada.');
  }
  updateCallControls();
  scrollToLatest();
};

function leaveCall(notify = true) {
  if (!localCall) return;
  if (micDialog.open) micDialog.close();
  resetMusic();
  if ($('musicDialog').open) $('musicDialog').close();
  const old = localCall;
  localCall = null;
  clearTimeout(old.timer);
  clearTimeout(old.soundCheck);
  for (const track of Object.values(old.tracks)) stopSource(track);
  for (const link of links.values()) dropLink(link);
  if (notify) announce();
  drawGallery();
  updateCallControls();
  hint('');
}
$('hangup').onclick = () => leaveCall();
$('mic').setAttribute('aria-keyshortcuts','Alt+M');
document.addEventListener('keydown', event => {
  if (!localCall || event.repeat || event.isComposing || event.defaultPrevented ||
      event.code !== 'KeyM' || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.target.closest('input, textarea, select, [contenteditable]') ||
      document.querySelector('dialog[open]:not(#focusDialog)')) return;
  event.preventDefault();
  $('mic').click();
});

// Store only the device ID scoped by this browser to this origin. Never send it to peers.
function preferredMic() {
  try { return localStorage.getItem('skylight.mic') || ''; } catch { return ''; }
}
function selectMic(session, id) {
  session.micId = id;
  hint(session.tracks.mic ? 'Microfone alterado.' : 'Entrada escolhida. Clique em Falar para ativar.');
  try {
    if (id) localStorage.setItem('skylight.mic', id);
    else localStorage.removeItem('skylight.mic');
  } catch { hint('Microfone escolhido apenas para esta chamada.'); }
}

const micDialog = $('micDialog');
const micDevice = $('micDevice');
let micScan = 0;
async function listMics(requestAccess = false) {
  const scan = ++micScan;
  const session = localCall;
  const devices = navigator.mediaDevices;
  const info = $('micInfo');
  const selected = micDevice.value;
  $('micApply').disabled = micDevice.disabled = true;
  $('micAccess').hidden = true;
  info.classList.remove('warning');
  info.textContent = 'Procurando microfones…';
  try {
    // Some browsers hide names until permission is granted. This stream never enters the call.
    if (requestAccess && !session.tracks.mic) {
      const test = await devices.getUserMedia({audio:true});
      test.getTracks().forEach(track => track.stop());
    }
    const inputs = (await devices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId);
    if (scan !== micScan || session !== localCall || !micDialog.open) return;
    const standard = inputs.find(d => d.deviceId === 'default');
    micDevice.replaceChildren(new Option(standard?.label || 'Padrão do sistema', ''));
    for (const d of inputs) {
      if (d !== standard) micDevice.add(new Option(d.label || 'Microfone ' + micDevice.length, d.deviceId));
    }
    const missing = selected && !inputs.some(d => d.deviceId === selected);
    if (missing) {
      const item = new Option('Microfone escolhido indisponível', selected);
      item.disabled = true;
      micDevice.add(item);
    }
    micDevice.value = selected;
    const hidden = !inputs.some(d => d.label);
    $('micAccess').hidden = !hidden || !!session.tracks.mic;
    info.classList.toggle('warning', !!missing);
    info.textContent = hidden ? 'Para mostrar os nomes, permita um acesso breve ao microfone. Nada será enviado à chamada.'
      : missing ? 'Conecte o microfone ou escolha outra entrada.'
      : session.tracks.mic ? 'Em uso agora · ' + session.tracks.mic.label : 'Seu microfone está desligado.';
  } catch {
    if (scan !== micScan || session !== localCall || !micDialog.open) return;
    info.classList.add('warning');
    info.textContent = 'Não foi possível listar os microfones. Confira a permissão do navegador.';
    $('micAccess').hidden = !devices?.getUserMedia || !!session.tracks.mic;
  } finally {
    if (scan === micScan) {
      micDevice.disabled = false;
      micDevice.onchange();
    }
  }
}
micDevice.onchange = () => {
  $('micApply').disabled = !micDevice.selectedOptions.length || micDevice.selectedOptions[0].disabled;
};
const refreshMics = () => { if (micDialog.open) listMics(); };
$('micOptions').onclick = () => {
  micDevice.replaceChildren(new Option('Entrada atual', localCall.micId));
  micDialog.showModal();
  navigator.mediaDevices?.addEventListener('devicechange', refreshMics);
  listMics();
};
micDialog.onclose = () => {
  if (micDialog.open) return;
  ++micScan;
  navigator.mediaDevices?.removeEventListener('devicechange', refreshMics);
  micDevice.replaceChildren();
};
$('micAccess').onclick = () => listMics(true);
$('micApply').onclick = async () => {
  const session = localCall;
  const id = micDevice.value;
  micDialog.close();
  if (id === session.micId) return;
  if (session.tracks.mic && !await captureSource('mic', true, id)) return;
  if (session === localCall) selectMic(session, id);
};

function stopSource(track) {
  if (!track) return;
  window.skyDesktop?.release(track);
  track.stop();
}

function setSources(changes) {
  const session = localCall;
  if (changes.screen === null) changes.screenAudio = null;
  if ('screenAudio' in changes) {
    session.tabAudio = !!changes.screenAudio && !('screen' in changes);
    clearTimeout(session.soundCheck);
    session.audible = session.silent = false;
  }
  for (const [key, track] of Object.entries(changes)) {
    stopSource(session.tracks[key]);
    if (track) {
      session.tracks[key] = track;
      if (key === 'screenAudio') {
        track.onmute = track.onunmute = () => {
          if (session !== localCall || track !== session.tracks.screenAudio) return;
          session.audible = session.silent = false;
          updateCallControls();
          if (!track.muted) checkSound();
        };
      }
      track.onended = () => {
        if (session !== localCall || track !== session.tracks[key]) return;
        setSources({[key]: null});
        if (key === 'mic') hint('Microfone desconectado. Escolha uma entrada na seta ao lado de Falar.');
        if (key === 'screenAudio') hint('O áudio da tela foi encerrado. A imagem continua sendo enviada.');
      };
    } else delete session.tracks[key];
    for (const link of links.values()) replaceSource(link, key);
  }
  if (!announce() && Object.values(changes).some(Boolean)) {
    setSources(Object.fromEntries(Object.keys(changes).map(key => [key,null])));
    hint('Não foi possível avisar a sala. Tente novamente.');
    return;
  }
  updateCallControls();
  drawGallery();
  hint('');
}

for (const key of sources) {
  $(key).onclick = () => {
    if (localCall?.tracks[key]) return setSources({[key]:null});
    if (key === 'screen') {
      return $('screenOptions').showModal();
    }
    captureSource(key);
  };
}
$('startScreen').onclick = () => {
  $('screenOptions').close();
  captureSource('screen', true);
};
$('changeSource').onclick = () => $('screenOptions').showModal();
$('chooseAgain').onclick = () => {
  $('soundHelp').close();
  captureSource('screen', true);
};

// Keep playback on the source device. Voice processing can suppress the very audio being shared.
const displayAudio = {echoCancellation:false, autoGainControl:false, noiseSuppression:false,
  voiceIsolation:false, suppressLocalAudioPlayback:false};
// When the system mix contains the call, keep the monitor video and get only
// the audio of another tab. A display picker always requires a video request.
$('addTabSound').onclick = () => {
  $('soundHelp').close();
  $('tabSound').click();
};
$('tabSound').onclick = async () => {
  const session = localCall;
  const screen = session?.tracks.screen;
  if (!screen || session.pending.has('screen') || !inRoom()) return;
  if (session.tabAudio) return setSources({screenAudio:null});
  session.pending.add('screen');
  updateCallControls();
  let media, keep;
  try {
    media = await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:'browser', frameRate:{max:1}}, audio:{...displayAudio, restrictOwnAudio:true},
      systemAudio:'exclude', windowAudio:'exclude', selfBrowserSurface:'exclude', surfaceSwitching:'exclude',
    });
    if (localCall !== session || session.tracks.screen !== screen || !inRoom()) return;
    const tab = media.getVideoTracks()[0];
    const audio = media.getAudioTracks().find(t => t.readyState === 'live');
    if (tab?.getSettings().displaySurface !== 'browser' || !audio) {
      hint('Escolha uma guia de vídeo e marque Compartilhar áudio da guia. A imagem continua igual.');
      return;
    }
    setSources({screenAudio:audio});
    keep = audio;
  } catch {
    if (localCall === session && session.tracks.screen === screen)
      hint('Nenhum áudio adicionado. A transmissão continua com a mesma imagem.');
  } finally {
    for (const track of media?.getTracks() || []) if (track !== keep) track.stop();
    session.pending.delete('screen');
    if (session === localCall) updateCallControls();
  }
};

async function captureSource(key, replace = false, micId = localCall?.micId, preview = null) {
  const session = localCall;
  if (!session?.accepted || !inRoom() || session.pending.has(key) || (!replace && session.tracks[key])) return;
  const previous = session.tracks[key];
  session.pending.add(key);
  updateCallControls();
  const audio = key === 'screen' && $('includeAudio').checked;
  const profile = screenProfile();
  const avoidEcho = $('avoidEcho').checked;
  let capture;
  try {
    const devices = navigator.mediaDevices;
    if (key === 'screen') {
      const {width, height, fps} = profile;
      if (preview) {
        capture = preview;
        if (audio) await window.skyDesktop.addAudio(preview);
      } else capture = await devices.getDisplayMedia({
        video: {width:{ideal:width,max:width}, height:{ideal:height,max:height}, frameRate:{ideal:fps,max:fps},
          ...(audio ? {displaySurface:'browser'} : {})},
        audio: audio ? {...displayAudio, restrictOwnAudio:avoidEcho} : false, systemAudio: audio ? 'include' : 'exclude',
        windowAudio: audio ? 'window' : 'exclude', selfBrowserSurface:'exclude',
      });
    } else {
      capture = await devices.getUserMedia(key === 'mic'
        ? {audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true,
            ...(micId ? {deviceId:{exact:micId}} : {})}}
        : {video: {width: {ideal: light ? 320 : 640}, height: {ideal: light ? 180 : 360},
            frameRate: {ideal: light ? 12 : 18}}});
    }
    const track = key === 'mic' ? capture.getAudioTracks()[0] : capture.getVideoTracks()[0];
    if (session !== localCall || session.tracks[key] !== previous || !inRoom() || !track || track.readyState !== 'live') {
      capture.getTracks().forEach(stopSource);
      return;
    }
    if (key === 'mic' && micId && track.getSettings().deviceId !== micId) {
      throw new DOMException('Entrada diferente da escolhida', 'NotFoundError');
    }
    let sound = audio ? capture.getAudioTracks().find(t => t.readyState === 'live') : null;
    if (key === 'screen' && !preview) {
      // Filter the outbound mix before attaching a sender. Incoming playback is independent.
      session.blockedMix = !!sound && avoidEcho && track.getSettings().displaySurface !== 'browser'
        && sound.getSettings().restrictOwnAudio !== true;
      if (session.blockedMix) sound = null;
    }
    for (const t of capture.getTracks()) if (t !== track && t !== sound) t.stop();
    if (key === 'screen') {
      if (preview) session.blockedMix = false;
      session.profile = profile;
      session.wantSound = audio;
      session.motion = profile !== textProfile;
      track.contentHint = session.motion ? 'motion' : 'detail';
      setSources({screen:track, screenAudio:sound || null});
      if (preview && audio && !sound) {
        hint('O Windows não conseguiu isolar o áudio. A imagem e a chamada continuam ativas.');
      } else if (audio && !sound && !session.blockedMix && session.tracks.screen) {
        hint('O navegador enviou só a imagem. Para ter som, compartilhe uma guia e permita o áudio dela.');
        $('soundHelp').showModal();
      }
    } else setSources({[key]:track});
    return session.tracks[key] === track;
  } catch (error) {
    capture?.getTracks().forEach(stopSource);
    if (session !== localCall) return;
    if (key === 'mic' && (micId || previous)) {
      hint((session.tracks.mic ? 'O microfone anterior continua ativo.' : 'Microfone desligado.') +
        (error.name === 'NotAllowedError' ? ' Confira a permissão do navegador.' :
        ' Entrada indisponível. Escolha outro microfone na seta ao lado do botão.'));
      return;
    }
    const label = {mic:'Microfone', camera:'Câmera', screen:'Compartilhamento'}[key];
    hint(label + (error.name === 'NotAllowedError' ? ' sem permissão ou cancelado. Confira as permissões do navegador.'
      : error.name === 'NotFoundError' ? ' indisponível. Confira o dispositivo.'
      : ' indisponível. Feche outros aplicativos e tente novamente.'));
  } finally {
    session.pending.delete(key);
    if (session === localCall) updateCallControls();
  }
}

// Route only signaling for this pair of active call sessions. Never trust a sender ID from a guest.
function routeSignal(from, packet) {
  const sender = roster.find(m => m.id === from);
  const target = roster.find(m => m.id === packet.to);
  if (!sender?.call || !target?.call || from === packet.to ||
      sender.call.key !== packet.key || target.call.key !== packet.target) return;
  if (mode === 'host' && packet.to !== 'host') {
    const peer = peers.get(packet.to);
    if (peer?.ready) sendWire(peer, {
      type:'signal', from, to:packet.to, key:packet.key, target:packet.target, data:packet.data,
    });
    return;
  }
  const link = links.get(from);
  if (packet.to !== myId() || !link || link.key !== packet.key || packet.target !== localCall?.key) return;
  link.queue = link.queue.then(() => receiveSignal(link, packet.data)).catch(() => failLink(link));
}

function handleCallPacket(p, x) {
  if (x.type === 'musicQueue') {
    if (mode === 'guest' && localCall) receiveQueue(x);
    return true;
  }
  if (x.type === 'call' && mode === 'host') {
    const flags = readFlags(x.state);
    if (x.state !== null && !flags) return true;
    if (flags && !p.call && callers().length >= callLimit) {
      sendWire(p, {type:'callFull'});
      return true;
    }
    if (flags) flags.music = typeof flags.music === 'boolean' ? false : undefined;
    const joining = flags && !p.call;
    p.call = flags;
    syncRoster();
    if (joining) musicWelcome(p);
    return true;
  }
  if (x.type === 'callFull' && mode === 'guest') {
    leaveCall(false);
    toast('A chamada já tem seis pessoas.');
    return true;
  }
  if (x.type !== 'signal') return false;
  routeSignal(mode === 'host' ? p.id : x.from, x);
  return true;
}

function signal(link, data) {
  if (links.get(link.id) !== link || !localCall) return;
  const message = {type:'signal', to:link.id, key:localCall.key, target:link.key, data};
  if (mode === 'host') routeSignal('host', message);
  else if (!sendWire(hostPeer, message)) failLink(link);
}

function syncCall() {
  updateCallControls();
  if (!localCall) return;
  const members = callers();
  const me = members.find(m => m.id === myId() && m.call.key === localCall.key);
  if (!me) return;
  localCall.accepted = true;
  clearTimeout(localCall.timer);
  // A fully silent pair needs no additional ICE, codecs, timers or media traffic.
  const others = members.filter(m => m.id !== me.id && (transmitting(me.call) || transmitting(m.call)))
    .slice(0, callLimit - 1);
  for (const link of links.values()) {
    if (!others.some(m => m.id === link.id && m.call.key === link.key)) dropLink(link);
  }
  for (const member of others) {
    if (!links.has(member.id)) createLink(member);
  }
  updateCallControls();
  drawGallery();
}

function dropLink(link) {
  links.delete(link.id);
  clearTimeout(link.timer);
  window.skyDesktop?.forget(link.pc);
  link.pc.close();
  clearPlayback(link);
}
function failLink(link) {
  if (links.get(link.id) !== link || link.failed) return;
  link.failed = true;
  clearTimeout(link.timer);
  window.skyDesktop?.forget(link.pc);
  link.pc.close();
  clearPlayback(link);
  hint('Falha na mídia. Saia da chamada e entre novamente. O chat continua disponível.');
  drawGallery();
}

// Query the browser once per page, only after joining. Preserve normal codec negotiation
// unless the browser explicitly reports a smooth, power-efficient WebRTC encoder.
let checkedCodecs = false;
let screenCodecs;
async function checkScreenCodecs() {
  if (checkedCodecs || !navigator.mediaCapabilities?.encodingInfo) return;
  checkedCodecs = true;
  const codecs = window.RTCRtpSender?.getCapabilities?.('video')?.codecs || [];
  for (const mimeType of ['video/H264','video/VP8','video/VP9']) {
    if (!codecs.some(c => c.mimeType === mimeType)) continue;
    const {width,height,fps} = videoProfile;
    try {
      const result = await navigator.mediaCapabilities.encodingInfo({
        type:'webrtc', video:{contentType:mimeType, width, height, framerate:fps, bitrate:5000000},
      });
      if (result.supported && result.smooth && result.powerEfficient) {
        screenCodecs = [...codecs].sort((a,b) => Number(b.mimeType === mimeType) - Number(a.mimeType === mimeType));
        return;
      }
    } catch { /* Unsupported WebRTC capability query. Keep the browser defaults. */ }
  }
}

async function tuneScreen(link) {
  const sender = link.senders.screen;
  if (!sender?.track || link.pc.connectionState !== 'connected') return;
  try {
    const params = sender.getParameters();
    const hd = localCall.profile === videoProfile || localCall.profile === fullVideo;
    // In motion mode a low initial bandwidth estimate can otherwise lock tab capture at 180p.
    params.degradationPreference = hd ? 'maintain-resolution' : localCall.motion ? 'maintain-framerate' : 'balanced';
    // An explicit sender target also covers a track switched in after text sharing.
    for (const encoding of params.encodings) {
      encoding.maxFramerate = localCall.profile.fps;
      if (hd) encoding.maxBitrate = 6000000;
      else delete encoding.maxBitrate;
      encoding.scaleResolutionDownBy = 1;
    }
    await sender.setParameters(params);
  } catch { /* Optional hint. The capture constraints still apply. */ }
}

function replaceSource(link, key) {
  const sender = link.senders[key];
  if (!sender || link.failed) return;
  const track = localCall.tracks[key] || null;
  sender.replaceTrack(track).then(() => {
    if (key === 'screen' && track) tuneScreen(link);
    // A call may already be connected before the screen audio sender owns its new track.
    if (key === 'screenAudio' && track && sender.track === track) checkSound();
  }).catch(() => failLink(link));
}

function setupTransceiver(link, key, transceiver) {
  const sender = transceiver.sender;
  link.senders[key] = sender;
  if (key === 'screen' && screenCodecs) {
    try { transceiver.setCodecPreferences(screenCodecs); } catch { /* Native order is safe. */ }
  }
  // Use a common stream ID for the shared picture and its audio, independent of the mic.
  if (key === 'screen' || key === 'screenAudio') {
    try { sender.setStreams?.(link.displayStream); } catch { /* Streamless tracks still work. */ }
  }
  replaceSource(link, key);
}

function createLink(member) {
  const pc = newConnection();
  const link = {
    id: member.id, key: member.call.key, pc, offerer: myId() < member.id,
    slots: (mode === 'host' || member.id === 'host') && typeof member.call.music === 'boolean' ? withMusic :
      typeof member.call.screenAudio === 'boolean' ? withScreenAudio : sources,
    tracks:{}, senders:{}, queue:Promise.resolve(), ice:[], audio:{}, displayStream:new MediaStream(),
  };
  links.set(member.id, link);
  link.timer = setTimeout(() => failLink(link), 30000);
  pc.onconnectionstatechange = () => {
    if (links.get(link.id) !== link) return;
    if (pc.connectionState === 'failed') return failLink(link);
    if (pc.connectionState === 'connected') {
      if (network === 'radmin') {
        guardVPN(pc.getSenders()[0]?.transport?.iceTransport, () => failLink(link));
        if (link.failed) return;
      }
      clearTimeout(link.timer);
      tuneScreen(link);
      checkSound();
    }
    drawGallery();
  };
  pc.onicecandidate = e => {
    if (e.candidate && (network !== 'radmin' || vpnCandidate(e.candidate.candidate)))
      signal(link, {ice:e.candidate.toJSON()});
  };
  pc.ontrack = e => {
    if (links.get(link.id) !== link) return;
    const key = link.slots[pc.getTransceivers().indexOf(e.transceiver)];
    if (!key) return;
    link.tracks[key] = e.track;
    e.track.onunmute = drawGallery;
    drawGallery();
  };
  if (link.offerer) {
    // A fixed transceiver per source keeps camera and screen independent without renegotiation.
    for (const key of link.slots) {
      const kind = mediaKind(key);
      setupTransceiver(link, key, pc.addTransceiver(kind, {direction:'sendrecv'}));
    }
    link.queue = pc.createOffer().then(async offer => {
      await pc.setLocalDescription(offer);
      signal(link, {type:'offer', assist:await window.skyDesktop?.identity(pc), sdp:routeSDP(pc.localDescription.sdp)});
    }).catch(() => failLink(link));
  }
}

async function receiveSignal(link, data) {
  const pc = link.pc;
  if (link.failed || links.get(link.id) !== link || !data) return;
  if (data.ice && typeof data.ice.candidate === 'string') {
    if (network === 'radmin' && !vpnCandidate(data.ice.candidate)) return;
    if (pc.remoteDescription) await pc.addIceCandidate(data.ice);
    else if (link.ice.length < 64) link.ice.push(data.ice);
    return;
  }
  if (pc.remoteDescription || data.type !== (link.offerer ? 'answer' : 'offer') ||
      typeof data.sdp !== 'string' || data.sdp.length > 60000) return;
  await pc.setRemoteDescription({type:data.type, sdp:routeSDP(data.sdp)});
  if (links.get(link.id) !== link) return;
  if (!link.offerer) {
    const transceivers = pc.getTransceivers();
    const expected = link.slots.map(mediaKind).join();
    if (transceivers.map(t => t.receiver.track.kind).join() !== expected) return failLink(link);
    for (const [index, t] of transceivers.entries()) {
      t.direction = 'sendrecv';
      setupTransceiver(link, link.slots[index], t);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    signal(link, {type:'answer', assist:await window.skyDesktop?.identity(pc), sdp:routeSDP(pc.localDescription.sdp)});
  }
  window.skyDesktop?.pair(pc, data.assist, link.offerer);
  for (const candidate of link.ice.splice(0)) await pc.addIceCandidate(candidate);
}

function clearPlayback(link) {
  for (const el of Object.values(link.audio)) {
    el.srcObject = null;
    el.remove();
  }
  link.audio = {};
}
function playRemote(el) {
  const stream = el.srcObject;
  el.play().then(() => {
    if (el.srcObject !== stream) return;
    el.blocked = false;
    updatePlayback();
  }).catch(() => {
    if (el.srcObject !== stream) return;
    el.blocked = true;
    updatePlayback();
  });
}
function voiceMuted(id) {
  return !!(localCall?.deaf || localCall?.muted?.has(id));
}
$('muteAll').onclick = () => {
  localCall.deaf = !localCall.deaf;
  applyVoiceMute();
  updateCallControls();
};
function applyVoiceMute() {
  for (const link of links.values()) if (link.audio.mic) link.audio.mic.muted = voiceMuted(link.id);
}
function attachAudio(link, key, track) {
  const current = link.audio[key];
  if (current?.srcObject?.getAudioTracks()[0] === track) return;
  if (!track) {
    current.srcObject = null;
    current.remove();
    delete link.audio[key];
    return;
  }
  const el = current || new Audio();
  if (!current) document.body.append(el);
  link.audio[key] = el;
  if (key === 'music') el.muted = musicMuted;
  if (key === 'mic') el.muted = voiceMuted(link.id);
  el.onpause = el.onplaying = () => {
    if (!el.srcObject) return;
    el.blocked = el.paused;
    updatePlayback();
  };
  el.autoplay = true;
  el.srcObject = new MediaStream([track]);
  playRemote(el);
}
const blockedAudio = () => [...links.values()].flatMap(l => Object.values(l.audio)).filter(el => el.blocked);
let focusedLink, thumbnail;
function updatePlayback() {
  $('listen').hidden = blockedAudio().length === 0;
  const el = focusedLink?.audio.screenAudio;
  $('focusSound').hidden = !el;
  if (el) $('focusSound').textContent = el.paused || el.blocked || el.muted ? 'Ativar som da tela' : 'Silenciar tela';
}
$('focusSound').onclick = () => {
  const el = focusedLink?.audio.screenAudio;
  if (!el) return;
  if (el.paused || el.blocked || el.muted) {
    el.muted = false;
    playRemote(el);
  } else el.muted = true;
  updatePlayback();
};
$('listen').onclick = () => {
  for (const el of blockedAudio()) playRemote(el);
};

function attachVideo(el, track) {
  if (el.srcObject?.getVideoTracks()[0] === track) return;
  el.srcObject = track ? new MediaStream([track]) : null;
  if (track) el.play().catch(() => {});
}
function tile(id, label, track, screen, self, mic) {
  let item = tiles.get(id);
  if (!item) {
    const button = document.createElement('button');
    const video = document.createElement('video');
    const caption = document.createElement('span');
    video.autoplay = video.muted = video.playsInline = true;
    const container = document.createElement('div');
    container.className = 'tile' + (screen ? ' presenting' : self ? ' mirror' : '');
    container.append(button);
    button.className = 'openTile';
    if (screen) {
      const expand = document.createElement('button');
      expand.className = 'expandTile';
      expand.title = 'Maximizar transmissão';
      expand.setAttribute('aria-label',expand.title);
      expand.innerHTML = '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6"/></svg>';
      expand.onclick = () => openVideo(true);
      container.append(expand);
    }
    let volume;
    if (!screen && !self) {
      volume = document.createElement('button');
      volume.className = 'voiceToggle';
      volume.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-sound"/><path class="slash" d="M3 3L21 21"/></svg>';
      container.append(volume);
      volume.onclick = () => {
        const muted = localCall.muted;
        if (muted.has(id)) muted.delete(id);
        else muted.add(id);
        applyVoiceMute();
        drawGallery();
      };
    }
    const muted = $('mic').querySelector('svg').cloneNode(true);
    muted.classList.add('micOff');
    muted.setAttribute('aria-hidden','false');
    muted.setAttribute('role','img');
    muted.setAttribute('aria-label','Microfone desligado');
    button.append(video, avatar(label, screen ? null : id), muted, caption);
    function openVideo(full) {
      if (!video.srcObject || !button.isConnected) return;
      $('focusTitle').textContent = caption.textContent;
      focusedLink = screen && !self ? links.get(id.split(':')[0]) : null;
      updatePlayback();
      thumbnail = video;
      video.pause();
      $('focusVideo').srcObject = video.srcObject;
      $('focusDialog').showModal();
      if (full) maximize();
    }
    button.onclick = event => {
      clearTimeout(item.openTimer);
      if (screen && event.detail && event.pointerType !== 'touch') {
        if (event.detail === 1) item.openTimer = setTimeout(() => openVideo(false), 300);
      } else openVideo(false);
    };
    button.ondblclick = () => {
      clearTimeout(item.openTimer);
      openVideo(true);
    };
    $('gallery').append(container);
    if (screen) $('gallery').scrollLeft = 0;
    item = {button, video, caption, muted, container, volume};
    tiles.set(id, item);
  }
  const {button, caption, video} = item;
  const prev = video.srcObject;
  attachVideo(video, track);
  if (prev && prev !== video.srcObject && $('focusVideo').srcObject === prev) $('focusDialog').close();
  if (item.volume) {
    const off = localCall.muted.has(id);
    item.volume.setAttribute('aria-pressed',String(off));
    item.volume.title = (off ? 'Voltar a ouvir ' : 'Silenciar ') + label + ' só para mim';
    item.volume.setAttribute('aria-label',item.volume.title);
  }
  if (screen) item.container.querySelector('.expandTile').disabled = !track;
  button.disabled = !track;
  button.title = track ? 'Ampliar ' + label : label;
  video.hidden = !track;
  button.querySelector('.avatar').hidden = !!track;
  caption.textContent = label;
  item.muted.toggleAttribute('hidden', !!(mic || screen));
  caption.classList.toggle('audible', !!mic);
}

function drawGallery() {
  const used = new Set();
  for (const m of localCall ? callers() : []) {
    const self = m.id === myId();
    const link = links.get(m.id);
    const tracks = self ? localCall.tracks : (link?.tracks || {});
    const flags = self ? localFlags() : m.call;
    const name = self ? 'Você' : m.name;
    const state = !link || link.pc.connectionState === 'connected' ? '' : link.failed ? ' · sem conexão' : ' · conectando…';
    const mic = flags.mic && !link?.failed;
    if (link) {
      attachAudio(link, 'mic', mic ? tracks.mic : undefined);
      if (m.id === 'host') attachAudio(link, 'music', flags.music && !link.failed ? tracks.music : undefined);
      attachAudio(link, 'screenAudio', flags.screenAudio && !link.failed ? tracks.screenAudio : undefined);
    }
    used.add(m.id);
    tile(m.id, name + state, flags.camera && !link?.failed ? tracks.camera : undefined, false, self, mic);
    if (flags.screen && !link?.failed) {
      used.add(m.id + ':screen');
      tile(m.id + ':screen', 'Tela · ' + name, tracks.screen, true, self, false);
    }
  }
  for (const [id, item] of tiles) {
    if (used.has(id)) continue;
    if (item.video.srcObject && $('focusVideo').srcObject === item.video.srcObject) $('focusDialog').close();
    item.video.srcObject = null;
    clearTimeout(item.openTimer);
    item.container.remove();
    localCall?.muted.delete(id);
    tiles.delete(id);
  }
  updatePlayback();
}
const viewer = $('viewer');
function syncViewer() {
  const large = document.fullscreenElement === viewer || viewer.classList.contains('expanded');
  $('maximize').textContent = large ? 'Restaurar' : 'Maximizar';
  $('maximize').setAttribute('aria-pressed', String(large));
}
function restoreViewer() {
  viewer.classList.remove('expanded');
  if (document.fullscreenElement === viewer) document.exitFullscreen().catch(() => {});
  syncViewer();
}
async function maximize() {
  if (document.fullscreenElement === viewer || viewer.classList.contains('expanded')) return restoreViewer();
  try {
    await viewer.requestFullscreen();
    if (!$('focusDialog').open) restoreViewer();
  } catch {
    if ($('focusDialog').open) viewer.classList.add('expanded');
  }
  syncViewer();
}
$('maximize').onclick = maximize;
$('focusVideo').ondblclick = maximize;
document.addEventListener('fullscreenchange', syncViewer);
$('focusDialog').oncancel = e => {
  if (viewer.classList.contains('expanded')) {
    e.preventDefault();
    restoreViewer();
  }
};
$('focusDialog').onclose = () => {
  restoreViewer();
  if ($('focusDialog').open) return;
  if (thumbnail?.isConnected && thumbnail.srcObject) thumbnail.play().catch(() => {});
  thumbnail = null;
  focusedLink = null;
  $('focusVideo').srcObject = null;
};

// RTP bytes can represent silence. Check only during startup and on a manual refresh.
function checkSound() {
  const session = localCall;
  const track = session?.tracks.screenAudio;
  if (!track || track.muted) return;
  const link = [...links.values()].find(l => l.pc.connectionState === 'connected' && l.senders.screenAudio?.track === track);
  if (!link) return;
  clearTimeout(session.soundCheck);
  const sender = link.senders.screenAudio;
  const probe = session.probe = {};
  const valid = () => session === localCall && probe === session.probe && track === session.tracks.screenAudio && !track.muted &&
    links.get(link.id) === link && link.pc.connectionState === 'connected';
  async function sample(attempt) {
    if (!valid()) return;
    try {
      const report = await sender.getStats();
      if (!valid()) return;
      const out = [...report.values()].find(s => s.type === 'outbound-rtp' && s.kind === 'audio');
      const energy = report.get(out?.mediaSourceId)?.totalAudioEnergy;
      if (energy > 0 && out.bytesSent > 0) {
        session.audible = true;
        session.silent = false;
      } else if (attempt < 3) {
        session.soundCheck = setTimeout(() => sample(attempt + 1), 2000);
        return;
      } else if (energy === 0) {
        session.silent = true;
        session.audible = false;
        // A paused video can start later. Stop sampling as soon as audio has been observed.
        session.soundCheck = setTimeout(() => sample(attempt), 10000);
      }
      updateCallControls();
    } catch { /* This browser may not expose audio source stats. */ }
  }
  session.soundCheck = setTimeout(() => sample(0), 900);
}

// Detailed video stats are read on demand only.
async function screenReport(link) {
  const name = roster.find(m => m.id === link.id)?.name || 'Participante';
  const sender = link.senders.screen;
  if (link.failed) return name + ' · conexão indisponível';
  if (!sender?.track || link.pc.connectionState !== 'connected') return name + ' · conectando…';
  try {
    const report = await sender.getStats();
    const out = [...report.values()].find(s => s.type === 'outbound-rtp' && s.kind === 'video');
    if (!out) return name + ' · aguardando dados';
    const codec = report.get(out.codecId)?.mimeType?.split('/')[1];
    const reason = {cpu:'limite de CPU', bandwidth:'limite de rede', other:'outra limitação',
      none:'sem limitação informada'}[out.qualityLimitationReason];
    const encoder = out.encoderImplementation;
    const software = /^(libvpx|openh264|libaom|libx264)$/i.test(encoder);
    const details = [name, codec, out.frameWidth && out.frameHeight && out.frameWidth + ' × ' + out.frameHeight,
      Number.isFinite(out.framesPerSecond) && Math.round(out.framesPerSecond) + ' fps',
      reason, 'Codificador ' + (encoder || 'não informado') + (software ? ' (software)' : '')];
    if (typeof out.powerEfficientEncoder === 'boolean')
      details.push(out.powerEfficientEncoder ? 'alta eficiência energética' : 'eficiência energética padrão');
    if (localCall?.tracks.screenAudio && !link.senders.screenAudio)
      details.push('sem som da tela para esta pessoa, atualize o app');
    else if (link.senders.screenAudio?.track) {
      const audio = await link.senders.screenAudio.getStats();
      const sent = [...audio.values()].find(s => s.type === 'outbound-rtp' && s.kind === 'audio');
      const energy = audio.get(sent?.mediaSourceId)?.totalAudioEnergy;
      details.push(!sent?.bytesSent ? 'áudio aguardando envio' : energy === 0 ? 'fonte em silêncio'
        : energy > 0 ? 'sinal de áudio enviado' : 'áudio enviado, nível indisponível');
    }
    return details.filter(Boolean).join(' · ');
  } catch {
    return name + ' · estatísticas indisponíveis';
  }
}
async function showScreenStats() {
  const track = localCall?.tracks.screen;
  if (!track) return;
  const {width,height,frameRate} = track.getSettings();
  checkSound();
  $('captureStats').textContent = ['Captura', localCall.profile === videoProfile ? '720p · 60 fps' : localCall.profile === fullVideo ? '1080p · 30 fps' : localCall.motion ? 'Econômico' : 'Texto',
    width && height && width + ' × ' + height,
    frameRate && Math.round(frameRate) + ' fps configurados',
    $('shareState').textContent].filter(Boolean).join(' · ');
  $('outboundStats').textContent = 'Consultando o navegador…';
  const reports = await Promise.all([...links.values()].map(screenReport));
  if (track !== localCall?.tracks.screen || !$('statsDialog').open) return;
  if (!reports.length) reports.push('Quando alguém entrar na chamada, os dados de envio aparecerão aqui.');
  $('outboundStats').replaceChildren(...reports.map(text => {
    const row = document.createElement('p');
    row.textContent = text;
    return row;
  }));
}
$('shareStats').onclick = () => {
  $('statsDialog').showModal();
  showScreenStats();
};
$('refreshStats').onclick = showScreenStats;

// Service links are shared as text. Only a file chosen on this device enters Web Audio.
let queue = [], player = null, musicMuted = false, playing = false;
function serviceLink(raw) {
  if (typeof raw !== 'string' || raw.length > 512) return;
  let url;
  try { url = new URL(raw); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  const host = url.hostname, path = url.pathname;
  if (['youtube.com','www.youtube.com','music.youtube.com','youtu.be'].includes(host)) {
    const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' && url.searchParams.get('v');
    if (/^[\w-]{11}$/.test(id)) return {name:'YouTube · '+id,url:'https://www.youtube.com/watch?v='+id};
  }
  if (host==='open.spotify.com' && /^\/(?:intl-[\w-]+\/)?(?:track|album|playlist)\/\w+$/.test(path))
    return {name:'Spotify · '+path.split('/').pop(),url:url.origin+path};
  if (['soundcloud.com','www.soundcloud.com'].includes(host) && /^\/[\w-]+\/[\w-]+\/?$/.test(path))
    return {name:'SoundCloud · '+path.slice(1),url:url.origin+path};
  if (host==='music.apple.com' && /^\/[a-z]{2}\/(song|album|playlist)\/[^/]+\/[\w.-]+$/.test(path)) {
    const id = url.searchParams.get('i');
    return {name:'Apple Music · '+path.split('/')[3],url:url.origin+path+(/^\d+$/.test(id)?'?i='+id:'')};
  }
}
function musicWelcome(p) {
  if (p.call && queue.length) sendWire(p,queueMessage());
}
function queueMessage() {
  return {type:'musicQueue',playing,items:queue.map(({name,url})=>({name,url}))};
}
function receiveQueue(x) {
  if (!Array.isArray(x.items) || x.items.length>20) return;
  const items = x.items.map(i=>i?.url ? serviceLink(i.url) :
    typeof i?.name==='string' && i.name.length<=160 && {name:i.name});
  if (!items.every(Boolean)) return;
  queue = items;
  playing = !!x.playing;
  showQueue();
}
function showQueue(notify=false) {
  const song = queue[0];
  $('music').classList.toggle('playing',playing);
  $('musicStatus').textContent = !song ? 'Fila vazia' : playing ? 'Tocando · '+song.name :
    song.url ? 'Abra o link para ouvir no serviço de origem.' : 'Na fila · '+song.name;
  $('musicOwner').hidden = mode !== 'host';
  $('muteMusic').hidden = mode !== 'guest' || !song || !!song.url;
  $('muteMusic').textContent = musicMuted ? 'Voltar a ouvir música' : 'Silenciar música para mim';
  $('playMusic').hidden = !song || !!song.url;
  $('playMusic').textContent = playing ? 'Pausar' : 'Reproduzir';
  $('nextMusic').hidden = $('clearMusic').hidden = !song;
  $('queue').replaceChildren(...queue.map(entry=>{
    const li = document.createElement('li');
    if (entry.url) {
      const a=document.createElement('a');
      a.href=entry.url;
      a.target='_blank';
      a.rel='noopener noreferrer';
      a.textContent=entry.name+' ↗';
      li.append(a);
    } else li.textContent=entry.name;
    return li;
  }));
  if (notify && mode==='host') {
    const packet=queueMessage();
    for(const p of peers.values()) if (p.ready && p.call) sendWire(p,packet);
  }
}
function stopPlayer() {
  const active = player;
  player = null;
  playing = false;
  if (active) {
    active.audio.onended = active.audio.onerror = null;
    active.output?.stream.getTracks().forEach(track=>track.stop());
    active.audio.pause();
    active.audio.removeAttribute('src');
    active.audio.load();
    URL.revokeObjectURL(active.url);
    active.context.close().catch(()=>{});
  }
  if (localCall?.tracks.music) setSources({music:null});
}
function resetMusic() {
  const hadItems = !!queue.length;
  stopPlayer();
  musicMuted=false;
  queue=[];
  $('songLink').value='';
  $('musicError').textContent='';
  showQueue(hadItems);
}
async function playSong() {
  const file = queue[0]?.file;
  if (!file || !localCall || mode!=='host') return;
  let current=player;
  $('musicError').textContent='';
  try {
    if (!current) {
      const context=new AudioContext();
      const audio=new Audio(), url=URL.createObjectURL(file);
      current=player={audio,context,url};
      const source=context.createMediaElementSource(audio);
      const output=context.createMediaStreamDestination();
      current.source=source;
      current.output=output;
      source.connect(output);
      source.connect(context.destination);
      audio.src=url;
      audio.onended=()=>nextSong();
      audio.onerror=()=>{
        if (player!==current) return;
        stopPlayer();
        $('musicError').textContent='Formato de áudio incompatível.';
        showQueue(true);
      };
    }
    if (current.output.stream.getAudioTracks()[0].readyState==='ended') {
      current.source.disconnect(current.output);
      current.output=current.context.createMediaStreamDestination();
      current.source.connect(current.output);
    }
    await Promise.all([current.context.resume(),current.audio.play()]);
    if (player!==current) return;
    if (!localCall.tracks.music) setSources({music:current.output.stream.getAudioTracks()[0]});
    playing=true;
    showQueue(true);
  } catch {
    if (player!==current) return;
    stopPlayer();
    $('musicError').textContent='Não foi possível tocar este arquivo. Confira o formato e tente novamente.';
    showQueue(true);
  }
}
function nextSong() {
  const resume=playing;
  stopPlayer();
  queue.shift();
  showQueue(true);
  if (resume && queue[0]?.file) playSong();
}
$('music').onclick=()=>{
  showQueue();
  $('musicDialog').showModal();
};
$('playMusic').onclick=()=>{
  if (!playing) return playSong();
  player.audio.pause();
  player.context.suspend().catch(()=>{});
  // Keep the audio element's position, freeing the outgoing connection when otherwise idle.
  if (localCall.tracks.music) setSources({music:null});
  playing=false;
  showQueue(true);
};
$('nextMusic').onclick=nextSong;
$('clearMusic').onclick=resetMusic;
$('muteMusic').onclick=()=>{
  musicMuted=!musicMuted;
  const el=links.get('host')?.audio.music;
  if (el) el.muted=musicMuted;
  showQueue();
};
$('addLink').onclick=()=>{
  const entry=serviceLink($('songLink').value.trim());
  if (!entry || queue.length>=20) {
    $('musicError').textContent=queue.length>=20?'Fila cheia. Limite de 20 itens.':'Cole o endereço oficial de uma faixa ou vídeo compatível.';
    return;
  }
  queue.push(entry);
  $('songLink').value=$('musicError').textContent='';
  showQueue(true);
};
$('addLocal').onclick=()=>$('songFile').click();
$('songFile').onchange=e=>{
  if (localCall && mode==='host') {
    const files=[...e.target.files].filter(f=>f.type.startsWith('audio/')).slice(0,20-queue.length);
    for(const file of files) queue.push({file,name:file.name.slice(0,160)});
    $('musicError').textContent=files.length===e.target.files.length?'':'Use arquivos de áudio. A fila aceita até 20 itens.';
    showQueue(true);
  }
  e.target.value='';
};

calls = {resetMusic, updateCallControls, syncCall, localFlags, readFlags, leaveCall, handleCallPacket};
refresh();
