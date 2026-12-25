'use strict';

roomTools = (() => {
  const self = () => (mode === 'host' ? 'host' : hostPeer?.id);
  function broadcast(packet, except) {
    for (const p of peers.values()) if (p.ready && !p.closed && p !== except) sendWire(p, packet);
  }
  const photos = new Map();
  const photoKey = 'skylight.photo';
  const validPhoto = (data) =>
    typeof data === 'string' &&
    data.length <= 16000 &&
    (!data || /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(data));
  let photo = '';
  try {
    const stored = localStorage.getItem(photoKey);
    if (validPhoto(stored)) photo = stored;
  } catch {}
  function decorate(el, id) {
    el.dataset.member = id;
    const url = id === 'self' || id === self() ? photo : photos.get(id);
    el.querySelector('img')?.remove();
    if (!url) return;
    const img = new Image();
    img.alt = '';
    img.onerror = () => img.remove();
    img.src = url;
    el.append(img);
  }
  function updatePhoto(id) {
    for (const el of document.querySelectorAll('.avatar[data-member]')) {
      if (el.dataset.member === id || (id === self() && el.dataset.member === 'self')) decorate(el, id);
    }
  }
  function photoLabel() {
    $('photoBefore').hidden = false;
    $('photoBefore').textContent = photo ? 'Foto salva · Alterar' : 'Adicionar foto';
  }
  photoLabel();
  $('photoBefore').onclick = $('photoEdit').onclick = () => {
    $('photoError').textContent = '';
    $('deletePhoto').hidden = $('photoPreview').hidden = !photo;
    if (photo) $('photoPreview').src = photo;
    $('photoDialog').showModal();
  };
  $('pickPhoto').onclick = () => $('photoFile').click();
  function publishPhoto(data) {
    photo = data;
    try {
      if (data) localStorage.setItem(photoKey, data);
      else localStorage.removeItem(photoKey);
    } catch {
      toast('O navegador não permitiu salvar esta alteração para o próximo uso.');
    }
    $('photoPreview').removeAttribute('src');
    $('photoDialog').close();
    photoLabel();
    updatePhoto(self());
    broadcast({ type: 'photo', id: self(), data });
  }
  $('deletePhoto').onclick = () => publishPhoto('');
  $('photoFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const generation = epoch;
    let bitmap;
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
        throw Error();
      bitmap = await createImageBitmap(file);
      if (generation !== epoch || !$('photoDialog').open) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 96;
      const { width: w, height: h } = bitmap,
        side = Math.min(w, h);
      canvas.getContext('2d').drawImage(bitmap, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 96, 96);
      const data = canvas.toDataURL('image/jpeg', 0.76);
      if (!validPhoto(data)) throw Error();
      publishPhoto(data);
    } catch {
      $('photoError').textContent = 'Escolha uma foto JPG, PNG ou WebP de até 8 MB.';
    } finally {
      bitmap?.close();
    }
  };
  // Send only metadata on announcement. Each download pulls one bounded chunk per round trip.
  const offers = new Map(),
    jobs = new Map();
  const chunk = 48 * 1024,
    maxBytes = 32 * 1024 * 1024;
  const validId = (value) => typeof value === 'string' && /^[\w-]{16}$/.test(value);
  const peer = (id) => (mode === 'host' ? peers.get(id) : hostPeer);
  const sendTo = (id, data) => sendWire(peer(id), data);
  function showOffer(f, file) {
    const member = roster.find((m) => m.id === f.owner);
    if (
      !member ||
      offers.has(f.id) ||
      !validId(f.id) ||
      typeof f.name !== 'string' ||
      !f.name.trim() ||
      f.name.length > 180 ||
      !Number.isInteger(f.size) ||
      f.size <= 0 ||
      f.size > maxBytes
    )
      return false;
    const { owner, id, size } = f;
    const name = f.name.replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_');
    const box = document.createElement('div'),
      action = document.createElement('button');
    const info = document.createElement('span');
    box.className = 'attachment';
    box.dataset.file = id;
    action.className = 'secondary';
    box.append(info, action);
    const item = { id, owner, size, name, box, action, info, file };
    offers.set(id, item);
    if (offers.size > 24) {
      const first = offers.values().next().value;
      if (first.file) broadcast({ type: 'withdraw', id: first.id });
      expire(first);
    }
    action.onclick = () => {
      if (item.job) return cancelJob(item.job);
      if (file) {
        broadcast({ type: 'withdraw', id });
        expire(item);
        return;
      }
      if ([...jobs.values()].some((j) => j.to === self())) return toast('Conclua o download atual primeiro.');
      const j = begin(item, b64(random(12)), self());
      if (j) pull(j);
    };
    render({ sender: owner, nick: member.name, time: Date.now(), body: 'Anexo · ' + name }, box);
    updateItem(item);
    return true;
  }
  function updateItem(item, status) {
    const j = item.job;
    item.info.textContent =
      status ||
      (j
        ? Math.floor((j.offset * 100) / item.size) + '%'
        : item.size < 1048576
          ? Math.ceil(item.size / 1024) + ' KB'
          : (item.size / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MB');
    item.action.textContent = j ? 'Cancelar' : item.file ? 'Retirar' : 'Baixar';
  }
  function begin(item, key, to) {
    if (!validId(key) || jobs.has(key) || item.job || to === item.owner) return;
    const job = { key, item, to, offset: 0, parts: to === self() ? [] : null };
    jobs.set(key, job);
    item.job = job;
    arm(job);
    return job;
  }
  function arm(j) {
    clearTimeout(j.timer);
    j.timer = setTimeout(() => cancelJob(j), 30000);
    updateItem(j.item);
  }
  function finish(j, status) {
    clearTimeout(j.timer);
    j.parts = null;
    jobs.delete(j.key);
    j.item.job = null;
    updateItem(j.item, status);
  }
  function cancelJob(j, from) {
    for (const id of [j.to, j.item.owner]) {
      if (id !== self() && id !== from) sendTo(id, { type: 'stopFile', key: j.key });
    }
    finish(j, 'Transferência interrompida');
  }
  function expire(item) {
    if (item.job) cancelJob(item.job);
    item.info.textContent = 'Anexo indisponível';
    item.action.remove();
    item.action.onclick = null;
    item.file = null;
    offers.delete(item.id);
  }
  function pull(j) {
    j.waiting = true;
    if (!sendTo(j.item.owner, { type: 'pull', id: j.item.id, key: j.key, to: j.to, offset: j.offset }))
      cancelJob(j);
  }
  function sendChunk(id, buffer) {
    const dc = peer(id)?.dc;
    if (dc?.readyState !== 'open' || dc.bufferedAmount > 512 * 1024) return false;
    try {
      dc.send(buffer);
      return true;
    } catch {
      return false;
    }
  }
  async function supply(j) {
    const { item, offset, key } = j;
    j.reading = true;
    try {
      const data = await item.file.slice(offset, offset + chunk).arrayBuffer();
      if (item.job !== j) return;
      if (data.byteLength !== Math.min(chunk, item.size - offset)) throw Error();
      const packet = new Uint8Array(16 + data.byteLength);
      packet.set(enc.encode(key));
      packet.set(new Uint8Array(data), 16);
      if (!sendChunk(j.to, packet)) throw Error();
      j.offset += data.byteLength;
      j.reading = false;
      if (j.offset === item.size) finish(j, 'Enviado');
      else arm(j);
    } catch {
      if (item.job === j) cancelJob(j);
    }
  }
  function binary(p, buffer) {
    if (buffer.byteLength <= 16 || buffer.byteLength > chunk + 16) return;
    const j = jobs.get(dec.decode(new Uint8Array(buffer, 0, 16)));
    if (!j || peer(j.item.owner) !== p || j.item.owner === self() || !j.waiting) return;
    const { item } = j;
    const bytes = new Uint8Array(buffer, 16);
    if (bytes.length !== Math.min(chunk, item.size - j.offset)) return cancelJob(j);
    j.waiting = false;
    if (j.parts) j.parts.push(bytes);
    else if (!sendChunk(j.to, buffer)) return cancelJob(j);
    j.offset += bytes.length;
    if (j.offset < item.size) {
      arm(j);
      if (j.parts) pull(j);
      return;
    }
    if (j.parts) {
      // Only a local click can create a receiving job. Never render a peer-supplied document.
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(j.parts, { type: 'application/octet-stream' }));
      link.download = item.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    }
    finish(j, j.parts ? 'Recebido' : 'Entregue');
  }
  function filePacket(p, x) {
    const host = mode === 'host';
    const owner = host ? p.id : x.owner;
    if (x.type === 'offerFile') {
      if (owner === self()) return;
      const meta = { type: x.type, owner, id: x.id, name: x.name, size: x.size };
      if (host) {
        const now = Date.now();
        p.fileOffers = (p.fileOffers || []).filter((time) => now - time < 10000);
        if (p.fileOffers.length >= 10) {
          sendWire(p, { type: 'withdraw', id: x.id });
          sendWire(p, { type: 'notice', text: 'Muitos anexos. Aguarde alguns segundos.' });
          return;
        }
        p.fileOffers.push(now);
      }
      if (showOffer(meta) && host) {
        broadcast(meta, p);
      }
      return;
    }
    if (x.type === 'stopFile') {
      const j = jobs.get(x.key);
      if (j && (!host || j.item.owner === p.id || j.to === p.id)) {
        if (host) cancelJob(j, p.id);
        else finish(j, 'Transferência interrompida');
      }
      return;
    }
    const item = offers.get(x.id);
    if (x.type === 'withdraw') {
      if (!item || (host && item.owner !== p.id)) return;
      expire(item);
      if (host) broadcast({ type: 'withdraw', id: x.id }, p);
      return;
    }
    const to = host ? p.id : x.to;
    if (!validId(x.key) || typeof to !== 'string' || to.length > 64) return;
    if (!item || (!host && !item.file) || !Number.isInteger(x.offset) || x.offset < 0) {
      sendWire(p, { type: 'stopFile', key: x.key });
      return;
    }
    const j = item.job || (x.offset === 0 && begin(item, x.key, to));
    if (!j || j.to !== to || j.key !== x.key || j.reading || j.waiting || j.offset !== x.offset) {
      sendWire(p, { type: 'stopFile', key: x.key });
      return;
    }
    if (item.file) supply(j);
    else pull(j);
  }
  $('attach').onclick = () => $('attachments').showModal();
  for (const [id, accept] of [
    ['sendFile', ''],
    ['sendPhoto', 'image/*'],
    ['sendVideo', 'video/*'],
  ]) {
    $(id).onclick = () => {
      $('filePicker').accept = accept;
      $('filePicker').click();
    };
  }
  $('filePicker').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !$('attachments').open) return;
    $('attachments').close();
    if (!file.size || file.size > maxBytes || file.name.length > 180)
      return toast('Escolha um arquivo de até 32 MB, com nome curto e conteúdo.');
    if (roster.length < 2) return toast('Aguarde outra pessoa entrar na sala.');
    const meta = { type: 'offerFile', id: b64(random(12)), owner: self(), name: file.name, size: file.size };
    if (showOffer(meta, file)) broadcast(meta);
  };

  function receive(p, x) {
    if (['offerFile', 'withdraw', 'stopFile', 'pull'].includes(x.type)) {
      filePacket(p, x);
      return true;
    }
    if (x.type !== 'photo') return false;
    const id = mode === 'host' ? p.id : x.id;
    if (!validPhoto(x.data) || id === self() || !roster.some((m) => m.id === id)) return true;
    if (mode === 'host') {
      const now = Date.now();
      p.photoUpdates = (p.photoUpdates || []).filter((time) => now - time < 10000);
      if (p.photoUpdates.length >= 8) return true;
      p.photoUpdates.push(now);
    }
    if (x.data) photos.set(id, x.data);
    else photos.delete(id);
    updatePhoto(id);
    if (mode === 'host') broadcast({ type: 'photo', id, data: x.data }, p);
    return true;
  }
  function welcome(p) {
    if (photo) sendWire(p, { type: 'photo', id: self(), data: photo });
    if (mode === 'host') for (const [id, data] of photos) sendWire(p, { type: 'photo', id, data });
  }
  return {
    decorate,
    receive,
    welcome,
    binary,
    refresh(active) {
      $('attach').hidden = !active;
      if (!active && $('attachments').open) $('attachments').close();
      $('photoEdit').hidden = !active;
    },
    evict(row) {
      const item = offers.get(row.querySelector('.attachment')?.dataset.file);
      if (item) {
        if (item.file) broadcast({ type: 'withdraw', id: item.id });
        expire(item);
      }
    },
    prune() {
      for (const f of offers.values()) if (!roster.some((m) => m.id === f.owner)) expire(f);
      for (const id of photos.keys()) if (!roster.some((m) => m.id === id)) photos.delete(id);
    },
    disconnect(p) {
      photos.delete(p.id);
      for (const f of offers.values()) {
        if (mode !== 'host' || f.owner === p.id) expire(f);
        else if (f.job?.to === p.id) cancelJob(f.job, p.id);
      }
    },
    reset() {
      photos.clear();
      for (const f of offers.values()) expire(f);
    },
  };
})();
refresh();
