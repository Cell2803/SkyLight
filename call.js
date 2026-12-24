'use strict';

// Only room members who explicitly join the call negotiate media connections.
// Each pair has a separate connection. The host routes signaling, never media.
const callLimit = 6;
const sources = ['mic', 'camera', 'screen'];
const withScreenAudio = [...sources, 'screenAudio'];
const light = (navigator.hardwareConcurrency || 2) <= 4 || navigator.deviceMemory <= 4;
const compactVideo = {width:960, height:540, fps:24};
const videoProfile = light ? compactVideo : {width:1280, height:720, fps:30};
const textProfile = light ? {width:1024, height:640, fps:6} : {width:1440, height:900, fps:12};
const transmitting = flags => flags?.mic || flags?.camera || flags?.screen;
const links = new Map();
const tiles = new Map();
let localCall = null;
const myId = () => mode === 'host' ? 'host' : hostPeer?.id;
const callers = () => roster.filter(m => m.call);
const inRoom = () => mode === 'host' || (mode === 'guest' && hostPeer?.ready && !hostPeer.interrupted);
const hasScreen = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
const hint = text => { $('callStatus').textContent = text; };
// Each additional recipient costs a separate encode. Reduce pixels first for larger calls.
const motionProfile = () => callers().length >= 4 ? compactVideo : videoProfile;

function readFlags(value) {
  if (!value || typeof value.key !== 'string' || !/^[a-zA-Z0-9_-]{12}$/.test(value.key)) return null;
  const flags = {key: value.key, mic: value.mic === true, camera: value.camera === true, screen: value.screen === true};
  // Older clients only negotiate mic/camera/screen. Preserve the distinction between absent and false.
  if (typeof value.screenAudio === 'boolean') flags.screenAudio = flags.screen && value.screenAudio;
  return flags;
}

function localFlags() {
  if (!localCall) return null;
  const {key, tracks} = localCall;
  return {key, mic: !!tracks.mic, camera: !!tracks.camera, screen: !!tracks.screen, screenAudio: !!tracks.screenAudio};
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
  $('chat').classList.toggle('calling', !!localCall);
  $('tabChat').classList.toggle('calling', !!localCall);
  const sharing = !!localCall?.tracks.screen;
  $('sharing').hidden = !sharing;
  if (!sharing && $('statsDialog').open) $('statsDialog').close();
  if (!localCall && $('screenOptions').open) $('screenOptions').close();
  if (!localCall) return;
  if (sharing) {
    const sound = localCall.tracks.screenAudio ? 'com áudio' : 'sem áudio';
    $('shareState').textContent = 'Tela ' + sound;
  }
  const labels = {mic:'microfone', camera:'câmera', screen:'compartilhamento de tela'};
  for (const key of sources) {
    const btn = $(key);
    const active = !!localCall.tracks[key];
    btn.disabled = localCall.pending.has(key) || (!active && (!localCall.accepted || !inRoom()));
    btn.setAttribute('aria-pressed', String(active));
    btn.title = (active ? 'Desativar ' : 'Ativar ') + labels[key];
    btn.setAttribute('aria-label', btn.title);
  }
  $('screen').hidden = !hasScreen;
}

$('joinCall').onclick = () => {
  if (!inRoom() || localCall || callers().length >= callLimit) return;
  localCall = {key: b64(random(9)), tracks: {}, pending: new Set(), accepted: false};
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
  const old = localCall;
  localCall = null;
  clearTimeout(old.timer);
  for (const track of Object.values(old.tracks)) track.stop();
  for (const link of links.values()) dropLink(link);
  if (notify) announce();
  drawGallery();
  updateCallControls();
  hint('');
}
$('hangup').onclick = () => leaveCall();

function setSources(changes) {
  const session = localCall;
  if (changes.screen === null) changes.screenAudio = null;
  for (const [key, track] of Object.entries(changes)) {
    session.tracks[key]?.stop();
    if (track) {
      session.tracks[key] = track;
      track.onended = () => {
        if (session !== localCall || track !== session.tracks[key]) return;
        setSources({[key]: null});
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
      $('motionHint').textContent = 'Prioriza movimento, até ' + motionProfile().fps + ' quadros/s';
      return $('screenOptions').showModal();
    }
    captureSource(key);
  };
}
$('startScreen').onclick = () => {
  $('screenOptions').close();
  captureSource('screen');
};

async function captureSource(key) {
  const session = localCall;
  if (!session?.accepted || !inRoom() || session.pending.has(key) || session.tracks[key]) return;
  session.pending.add(key);
  updateCallControls();
  const audio = key === 'screen' && $('includeAudio').checked;
  const motion = $('videoMode').checked;
  let capture;
  try {
    const devices = navigator.mediaDevices;
    if (key === 'screen') {
      const {width, height, fps} = motion ? motionProfile() : textProfile;
      capture = await devices.getDisplayMedia({
        video: {width:{max:width}, height:{max:height}, frameRate:{ideal:fps, max:fps}},
        audio, systemAudio: audio ? 'include' : 'exclude', selfBrowserSurface:'exclude',
      });
    } else {
      capture = await devices.getUserMedia(key === 'mic'
        ? {audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true}}
        : {video: {width: {ideal: light ? 320 : 640}, height: {ideal: light ? 180 : 360},
            frameRate: {ideal: light ? 12 : 18}}});
    }
    const track = key === 'mic' ? capture.getAudioTracks()[0] : capture.getVideoTracks()[0];
    if (session !== localCall || !inRoom() || !track || track.readyState !== 'live') {
      capture.getTracks().forEach(t => t.stop());
      return;
    }
    const sound = audio ? capture.getAudioTracks().find(t => t.readyState === 'live') : null;
    for (const t of capture.getTracks()) if (t !== track && t !== sound) t.stop();
    if (key === 'screen') {
      track.contentHint = motion ? 'motion' : 'detail';
      session.motion = motion;
      setSources({screen:track, screenAudio:sound || null});
      if (audio && !sound && session.tracks.screen)
        hint('O navegador enviou só a imagem. Para ter som, compartilhe uma guia e permita o áudio dela.');
    } else setSources({[key]:track});
  } catch (error) {
    capture?.getTracks().forEach(t => t.stop());
    if (session !== localCall) return;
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
  if (x.type === 'call' && mode === 'host') {
    const flags = readFlags(x.state);
    if (x.state !== null && !flags) return true;
    if (flags && !p.call && callers().length >= callLimit) {
      sendWire(p, {type:'callFull'});
      return true;
    }
    p.call = flags;
    syncRoster();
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
  link.pc.close();
  clearPlayback(link);
}
function failLink(link) {
  if (links.get(link.id) !== link || link.failed) return;
  link.failed = true;
  clearTimeout(link.timer);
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
        type:'webrtc', video:{contentType:mimeType, width, height, framerate:fps, bitrate:1800000},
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
    params.degradationPreference = localCall.motion ? 'maintain-framerate' : 'balanced';
    await sender.setParameters(params);
  } catch { /* Optional hint. The capture constraints still apply. */ }
}

function replaceSource(link, key) {
  const sender = link.senders[key];
  if (!sender || link.failed) return;
  const track = localCall.tracks[key] || null;
  sender.replaceTrack(track).then(() => {
    if (key === 'screen' && track) tuneScreen(link);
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
  const pc = new RTCPeerConnection({iceServers: [{urls:'stun:stun.l.google.com:19302'}]});
  const link = {
    id: member.id, key: member.call.key, pc, offerer: myId() < member.id,
    slots: typeof member.call.screenAudio === 'boolean' ? withScreenAudio : sources,
    tracks:{}, senders:{}, queue:Promise.resolve(), ice:[], audio:{}, displayStream:new MediaStream(),
  };
  links.set(member.id, link);
  link.timer = setTimeout(() => failLink(link), 30000);
  pc.onconnectionstatechange = () => {
    if (links.get(link.id) !== link) return;
    if (pc.connectionState === 'failed') return failLink(link);
    if (pc.connectionState === 'connected') {
      clearTimeout(link.timer);
      tuneScreen(link);
    }
    drawGallery();
  };
  pc.onicecandidate = e => {
    if (e.candidate) signal(link, {ice:e.candidate.toJSON()});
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
      const kind = key === 'mic' || key === 'screenAudio' ? 'audio' : 'video';
      setupTransceiver(link, key, pc.addTransceiver(kind, {direction:'sendrecv'}));
    }
    link.queue = pc.createOffer().then(async offer => {
      await pc.setLocalDescription(offer);
      signal(link, {type:'offer', sdp:pc.localDescription.sdp});
    }).catch(() => failLink(link));
  }
}

async function receiveSignal(link, data) {
  const pc = link.pc;
  if (link.failed || links.get(link.id) !== link || !data) return;
  if (data.ice && typeof data.ice.candidate === 'string') {
    if (pc.remoteDescription) await pc.addIceCandidate(data.ice);
    else if (link.ice.length < 64) link.ice.push(data.ice);
    return;
  }
  if (pc.remoteDescription || data.type !== (link.offerer ? 'answer' : 'offer') ||
      typeof data.sdp !== 'string' || data.sdp.length > 60000) return;
  await pc.setRemoteDescription({type:data.type, sdp:data.sdp});
  if (links.get(link.id) !== link) return;
  if (!link.offerer) {
    const transceivers = pc.getTransceivers();
    const expected = link.slots === withScreenAudio ? 'audio,video,video,audio' : 'audio,video,video';
    if (transceivers.map(t => t.receiver.track.kind).join() !== expected) return failLink(link);
    for (const [index, t] of transceivers.entries()) {
      t.direction = 'sendrecv';
      setupTransceiver(link, link.slots[index], t);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    signal(link, {type:'answer', sdp:pc.localDescription.sdp});
  }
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
  el.play().then(() => {
    el.blocked = false;
    updatePlayback();
  }).catch(error => {
    if (error.name === 'NotAllowedError' && el.srcObject) el.blocked = true;
    updatePlayback();
  });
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
  el.srcObject = new MediaStream([track]);
  playRemote(el);
}
const blockedAudio = () => [...links.values()].flatMap(l => Object.values(l.audio)).filter(el => el.blocked);
function updatePlayback() {
  $('listen').hidden = blockedAudio().length === 0;
}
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
    button.className = 'tile' + (screen ? ' presenting' : self ? ' mirror' : '');
    button.append(video, avatar(label), caption);
    button.onclick = () => {
      if (!video.srcObject) return;
      $('focusTitle').textContent = caption.textContent;
      $('focusVideo').srcObject = video.srcObject;
      $('focusDialog').showModal();
    };
    $('gallery').append(button);
    if (screen) $('gallery').scrollLeft = 0;
    item = {button, video, caption};
    tiles.set(id, item);
  }
  const {button, caption, video} = item;
  const prev = video.srcObject;
  attachVideo(video, track);
  if (prev && prev !== video.srcObject && $('focusVideo').srcObject === prev) $('focusDialog').close();
  button.disabled = !track;
  button.title = track ? 'Ampliar ' + label : label;
  video.hidden = !track;
  button.querySelector('.avatar').hidden = !!track;
  caption.textContent = label;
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
      attachAudio(link, 'screenAudio', flags.screenAudio && !link.failed ? tracks.screenAudio : undefined);
    }
    used.add(m.id);
    tile(m.id, name + state, flags.camera && !link?.failed ? tracks.camera : undefined, false, self, mic);
    if (flags.screen && !link?.failed) {
      used.add(m.id + ':screen');
      tile(m.id + ':screen', (flags.screenAudio ? 'Tela com som · ' : 'Tela · ') + name, tracks.screen, true, self, false);
    }
  }
  for (const [id, item] of tiles) {
    if (used.has(id)) continue;
    if (item.video.srcObject && $('focusVideo').srcObject === item.video.srcObject) $('focusDialog').close();
    item.video.srcObject = null;
    item.button.remove();
    tiles.delete(id);
  }
  updatePlayback();
}
$('focusDialog').onclose = () => { $('focusVideo').srcObject = null; };

// Read only on demand. No stats polling, network calls or persistent telemetry.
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
    return details.filter(Boolean).join(' · ');
  } catch {
    return name + ' · estatísticas indisponíveis';
  }
}
async function showScreenStats() {
  const track = localCall?.tracks.screen;
  if (!track) return;
  const {width,height,frameRate} = track.getSettings();
  $('captureStats').textContent = ['Captura', localCall.motion ? 'Vídeo' : 'Texto',
    width && height && width + ' × ' + height,
    frameRate && Math.round(frameRate) + ' fps configurados',
    localCall.tracks.screenAudio ? 'com áudio' : 'sem áudio'].filter(Boolean).join(' · ');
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

calls = {updateCallControls, syncCall, localFlags, readFlags, leaveCall, handleCallPacket};
refresh();
