'use strict';

// Only room members who explicitly join the call negotiate media connections.
// Each pair has a separate connection. The host routes signaling, never media.
const callLimit = 6;
const sources = ['mic', 'camera', 'screen'];
const light = (navigator.hardwareConcurrency || 2) <= 4 || (navigator.deviceMemory || 4) <= 4;
const transmitting = flags => flags?.mic || flags?.camera || flags?.screen;
const links = new Map();
const tiles = new Map();
let localCall = null;
const myId = () => mode === 'host' ? 'host' : hostPeer?.id;
const callers = () => roster.filter(m => m.call);
const inRoom = () => mode === 'host' || (mode === 'guest' && hostPeer?.ready && !hostPeer.interrupted);
const hasScreen = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
const hint = text => { $('callStatus').textContent = text; };

function readFlags(value) {
  if (!value || typeof value.key !== 'string' || !/^[a-zA-Z0-9_-]{12}$/.test(value.key)) return null;
  return {key: value.key, mic: value.mic === true, camera: value.camera === true, screen: value.screen === true};
}

function localFlags() {
  if (!localCall) return null;
  const {key, tracks} = localCall;
  return {key, mic: !!tracks.mic, camera: !!tracks.camera, screen: !!tracks.screen};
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
  if (!localCall) return;
  const labels = {mic:'microfone', camera:'câmera', screen:'compartilhamento de tela'};
  for (const key of sources) {
    const btn = $(key);
    const active = !!localCall.tracks[key];
    btn.disabled = localCall.pending.has(key) || !localCall.accepted || !inRoom();
    btn.setAttribute('aria-pressed', String(active));
    btn.title = (active ? 'Desativar ' : 'Ativar ') + labels[key];
    btn.setAttribute('aria-label', btn.title);
  }
  $('screen').hidden = !hasScreen;
}

$('joinCall').onclick = () => {
  if (!inRoom() || localCall || callers().length >= callLimit) return;
  localCall = {key: b64(random(9)), tracks: {}, pending: new Set(), accepted: false};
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

function setSource(key, track) {
  const session = localCall;
  session.tracks[key]?.stop();
  if (track) {
    session.tracks[key] = track;
    track.onended = () => {
      if (session === localCall && track === session.tracks[key]) setSource(key, null);
    };
  } else delete session.tracks[key];
  for (const link of links.values()) replaceSource(link, key);
  if (!announce() && track) {
    setSource(key, null);
    hint('Não foi possível avisar a sala. Tente novamente.');
    return;
  }
  updateCallControls();
  drawGallery();
  hint(session.tracks.screen ? 'Você está compartilhando a tela.' : '');
}

for (const key of sources) {
  $(key).onclick = async () => {
    const session = localCall;
    if (!session?.accepted || !inRoom() || session.pending.has(key)) return;
    if (session.tracks[key]) return setSource(key, null);
    session.pending.add(key);
    updateCallControls();
    let capture;
    try {
      const devices = navigator.mediaDevices;
      if (key === 'screen') {
        capture = await devices.getDisplayMedia({
          video: {width: {max: light ? 1024 : 1440}, height: {max: light ? 640 : 900},
            frameRate: {max: light ? 6 : 12}}, audio: false,
        });
      } else {
        capture = await devices.getUserMedia(key === 'mic'
          ? {audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true}}
          : {video: {width: {ideal: light ? 320 : 640}, height: {ideal: light ? 180 : 360},
              frameRate: {ideal: light ? 12 : 18}}});
      }
      const track = capture.getTracks()[0];
      if (session !== localCall || !inRoom() || !track || track.readyState !== 'live') {
        capture.getTracks().forEach(t => t.stop());
        return;
      }
      if (key === 'screen') track.contentHint = 'detail';
      setSource(key, track);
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
  };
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
  link.audio.srcObject = null;
  link.audio.remove();
}
function failLink(link) {
  if (links.get(link.id) !== link || link.failed) return;
  link.failed = true;
  clearTimeout(link.timer);
  link.pc.close();
  link.audio.srcObject = null;
  hint('Falha na mídia. Saia da chamada e entre novamente. O chat continua disponível.');
  drawGallery();
}

function replaceSource(link, key) {
  const sender = link.senders[key];
  if (sender && !link.failed) sender.replaceTrack(localCall.tracks[key] || null).catch(() => failLink(link));
}

function createLink(member) {
  const pc = new RTCPeerConnection({iceServers: [{urls:'stun:stun.l.google.com:19302'}]});
  const link = {
    id: member.id, key: member.call.key, pc, offerer: myId() < member.id,
    tracks:{}, senders:{}, queue:Promise.resolve(), ice:[], audio: new Audio(),
  };
  links.set(member.id, link);
  document.body.append(link.audio);
  link.timer = setTimeout(() => failLink(link), 30000);
  pc.onconnectionstatechange = () => {
    if (links.get(link.id) !== link) return;
    if (pc.connectionState === 'failed') return failLink(link);
    if (pc.connectionState === 'connected') clearTimeout(link.timer);
    drawGallery();
  };
  pc.onicecandidate = e => {
    if (e.candidate) signal(link, {ice:e.candidate.toJSON()});
  };
  pc.ontrack = e => {
    if (links.get(link.id) !== link) return;
    const key = sources[pc.getTransceivers().indexOf(e.transceiver)];
    if (!key) return;
    link.tracks[key] = e.track;
    e.track.onunmute = drawGallery;
    drawGallery();
  };
  if (link.offerer) {
    // A fixed transceiver per source keeps camera and screen independent without renegotiation.
    for (const key of sources) {
      const transceiver = pc.addTransceiver(key === 'mic' ? 'audio' : 'video', {direction:'sendrecv'});
      link.senders[key] = transceiver.sender;
      replaceSource(link, key);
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
    if (transceivers.map(t => t.receiver.track.kind).join() !== 'audio,video,video') return failLink(link);
    for (const [index, t] of transceivers.entries()) {
      t.direction = 'sendrecv';
      link.senders[sources[index]] = t.sender;
      replaceSource(link, sources[index]);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    signal(link, {type:'answer', sdp:pc.localDescription.sdp});
  }
  for (const candidate of link.ice.splice(0)) await pc.addIceCandidate(candidate);
}

function playRemote(link) {
  link.audio.play().then(() => {
    link.blocked = false;
    updatePlayback();
  }).catch(error => {
    if (error.name === 'NotAllowedError' && link.audio.srcObject) link.blocked = true;
    updatePlayback();
  });
}
function updatePlayback() {
  $('listen').hidden = ![...links.values()].some(link => link.blocked && link.audio.srcObject);
}
$('listen').onclick = () => {
  for (const link of links.values()) if (link.blocked) playRemote(link);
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
      const track = mic ? tracks.mic : undefined;
      if (link.audio.srcObject?.getAudioTracks()[0] !== track) {
        link.audio.srcObject = track ? new MediaStream([track]) : null;
        if (track) playRemote(link);
        else link.blocked = false;
      }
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
    item.button.remove();
    tiles.delete(id);
  }
  updatePlayback();
}
$('focusDialog').onclose = () => { $('focusVideo').srcObject = null; };
