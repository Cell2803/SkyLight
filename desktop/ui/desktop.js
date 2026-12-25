'use strict';
(() => {
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const routes = new WeakMap();
  const active = new Set();
  function prepare(pc) {
    if (!$('assist').checked) return;
    const key = invoke('route_new').catch(() => undefined);
    routes.set(pc, { key });
  }
  function forget(pc) {
    const route = routes.get(pc);
    if (!route) return;
    clearTimeout(route.timer);
    routes.delete(pc);
    active.delete(route);
    $('assisted').hidden = !active.size;
    route.key.then(id => id && invoke('route_stop', { id })).catch(() => {});
  }
  function pair(pc, remote, dial) {
    const route = routes.get(pc);
    if (!route) return;
    if (typeof remote !== 'string' || !/^[0-9a-f]{64}$/.test(remote)) return forget(pc);
    // The ordinary WebRTC path gets the first chance. No relay at startup or in direct rooms.
    route.timer = setTimeout(async () => {
      if (pc.connectionState === 'connected') return forget(pc);
      try {
        const id = await route.key;
        if (!id || !routes.has(pc)) return;
        const localSDP = pc.localDescription.sdp, remoteSDP = pc.remoteDescription.sdp;
        const ufrag = s => s.match(/^a=ice-ufrag:([^\s]+)/m)[1];
        const user = ufrag(remoteSDP) + ':' + ufrag(localSDP);
        const port = await invoke('route_open', { id, remote, user, dial });
        if (!routes.has(pc) || pc.connectionState === 'connected') return forget(pc);
        const sdpMid = remoteSDP.match(/^a=mid:([^\s]+)/m)[1];
        const candidate = 'candidate:852 1 udp 16777333 127.0.0.1 ' + port + ' typ relay raddr 0.0.0.0 rport 0';
        await pc.addIceCandidate({candidate, sdpMid});
        const check = () => {
          if (pc.connectionState !== 'connected' || !routes.has(pc)) return;
          const ice = (pc.sctp?.transport || pc.getSenders()[0]?.transport)?.iceTransport;
          const selected = ice?.getSelectedCandidatePair?.()?.remote;
          if (selected && selected.port !== port && selected.address !== '127.0.0.1') return forget(pc);
          active.add(route);
          $('assisted').hidden = false;
        };
        pc.addEventListener('connectionstatechange', check);
        check();
      } catch { forget(pc); }
    }, 1600);
  }

  let next = 0;
  const streams = new WeakMap();
  function audioWarning(message) {
    $('audioWarning').textContent = message;
    $('audioWarning').hidden = !message;
  }
  async function addAudio(media) {
    const id = ++next;
    let ctx, track, stopped = false;
    function close() {
      if (stopped) return;
      stopped = true;
      invoke('audio_stop',{id}).catch(()=>{});
      ctx?.close().catch(()=>{});
    }
    try {
      ctx = new AudioContext({sampleRate:48000, latencyHint:'interactive'});
      await ctx.resume();
      const url = URL.createObjectURL(new Blob([skyProcessor], {type:'text/javascript'}));
      try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const source = new AudioWorkletNode(ctx,'sky-sound',{numberOfInputs:0,outputChannelCount:[2]});
      const output = ctx.createMediaStreamDestination();
      source.connect(output);
      track = output.stream.getAudioTracks()[0];
      if (media.getVideoTracks()[0].readyState !== 'live') throw Error();
      await invoke('audio_start',{id});
      streams.set(track, close);
      media.addTrack(track);
      (async () => {
        while (!stopped) {
          const block = await invoke('audio_read',{id});
          if (!stopped) source.port.postMessage(block,[block]);
        }
      })().catch(() => {
        if (stopped) return;
        close();
        if (localCall?.tracks.screenAudio === track) {
          setSources({screenAudio:null});
          audioWarning('Áudio do computador interrompido. Use Trocar fonte para tentar novamente.');
        } else track.stop();
      });
    } catch (e) { console.warn("Falha na captura isolada", e?.name || "Windows"); close(); track?.stop(); }
  }
  window.skyDesktop = {prepare, pair, forget, identity: pc => routes.get(pc)?.key,
    addAudio, release: track => streams.get(track)?.()};

  const dialog = $('screenOptions'), video = $('sourcePreview');
  let preview, generation = 0;
  function clearPreview() {
    generation++;
    preview?.getTracks().forEach(t => t.stop());
    preview = null;
    video.srcObject = null;
    video.hidden = true;
    $('sourceEmpty').hidden = false;
    $('sourceName').textContent = 'Nenhuma fonte selecionada';
    $('startScreen').disabled = true;
    $('pickSource').textContent = 'Escolher tela ou janela';
    $('pickSource').disabled = false;
  }
  function constraints() {
    const {width,height,fps} = screenProfile();
    return {width:{ideal:width,max:width},height:{ideal:height,max:height},frameRate:{ideal:fps,max:fps}};
  }
  dialog.onclose = () => { if (!dialog.open) clearPreview(); };
  $('pickSource').onclick = async () => {
    const attempt = ++generation;
    $('pickSource').disabled = true;
    try {
      // The OS picker retains consent. Capture no system mix or microphone here.
      const media = await navigator.mediaDevices.getDisplayMedia({
        video:constraints(), audio:false, systemAudio:'exclude', windowAudio:'exclude',
        selfBrowserSurface:'exclude', surfaceSwitching:'exclude',
      });
      if (attempt !== generation || !dialog.open || !localCall) {
        media.getTracks().forEach(t => t.stop());
        return;
      }
      clearPreview();
      preview = media;
      const track = media.getVideoTracks()[0];
      track.onended = () => { if (preview === media) clearPreview(); };
      video.srcObject = media;
      video.hidden = false;
      $('sourceEmpty').hidden = true;
      $('sourceName').textContent = track.label || 'Fonte selecionada';
      $('pickSource').textContent = 'Trocar fonte';
      $('startScreen').disabled = false;
    } catch {
      if (!preview) $('sourceName').textContent = 'Escolha uma fonte para continuar';
    } finally { $('pickSource').disabled = false; }
  };
  $('startScreen').onclick = async () => {
    if (!preview || !localCall || localCall.pending.has('screen') || !inRoom()) return;
    const stream = preview, session = localCall;
    preview = null;
    clearPreview();
    dialog.close();
    const track = stream.getVideoTracks()[0];
    track.onended = null;
    const previous = session.tracks.screen;
    try { await track.applyConstraints(constraints()); } catch { /* Keep picker settings. */ }
    if (session !== localCall || previous !== session.tracks.screen || !inRoom() || session.pending.has('screen')) {
      track.stop(); return;
    }
    await captureSource('screen', true, undefined, stream);
    if (localCall?.tracks.screen !== track) {
      stream.getTracks().forEach(stopSource);
      return;
    }
    audioWarning(session.wantSound && !session.tracks.screenAudio
      ? 'O áudio isolado depende da versão do Windows. Use Trocar fonte para tentar novamente.'
      : '');
  };
  $('chooseAgain').onclick = () => { $('soundHelp').close(); dialog.showModal(); };
  window.addEventListener('pagehide',clearPreview);
  const online = () => { $('offline').hidden = navigator.onLine; };
  window.addEventListener('offline', online);
  window.addEventListener('online', online);
  online();
  clearPreview();
  // The CI startup check never requests access to a capture device.
  if (window.__TAURI_INTERNALS__) invoke('check_startup', {ready: !!(
    calls && roomTools && window.isSecureContext && crypto.subtle && hasScreen &&
    window.RTCPeerConnection && navigator.mediaDevices.getUserMedia && $('pickSource')
  )}).catch(()=>{});
})();
