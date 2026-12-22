/* Bản web tĩnh: làm thay phần server của booth trong trình duyệt. kiosk.js gọi qua window.PB_HOST.
   Ảnh chỉ nằm trong bộ nhớ của tab này. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const FRAMES = JSON.parse($('web-frames').textContent);
  const EXTRA_SHOTS = 2;
  const TIMERS = [5, 10, 3];
  const KEEP_PEERS = 3;    // số lượt gần nhất còn gửi được qua mã QR
  const RECONNECT_MS = 5000;
  const touch = matchMedia('(pointer: coarse)').matches;
  const phone = touch && Math.min(screen.width, screen.height) < 600;
  const { ios, canShare, share, save, PEER } = window.PB_SAVE;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* chế độ riêng tư */ } },
  };

  let ui = null;
  let hooks = null;
  let live = false;        // camera đang có hình
  let blocked = false;     // iPhone đã chặn camera: tải lại trang thì Safari mới hỏi lại
  let waiting = null;      // lệnh chụp đang chờ khung hình
  let turn = null;         // { frame, shots: [url] }
  let result = null;       // { blob, url, name, frame, saved }
  let seconds = TIMERS.includes(Number(store.get('pb-dem'))) ? Number(store.get('pb-dem')) : TIMERS[0];
  const cam = { id: store.get('pb-cam') || '', facing: 'user', count: 0 };

  const fail = (status, code, message) => Object.assign(new Error(message || code), { status, code });

  /* ---------- API ---------- */
  async function api(method, url, body) {
    if (url === '/api/config') {
      return { event_name: 'Tinh hoa làng nghề Việt', countdown_s: seconds, extra_shots: EXTRA_SHOTS, price_note: 'Ảnh chỉ lưu trên máy này.',
        liveview_kind: 'webcam', capture_kind: 'webcam', webcam_names: [] };
    }
    if (url === '/api/frames') return FRAMES;
    if (url === '/api/session') {
      const frame = FRAMES.find((f) => f.file === body.frame);
      if (!frame) throw fail(400, 'BAD_FRAME');
      forget();
      turn = { frame, shots: [] };
      return { id: 'web', shots_needed: frame.slots + EXTRA_SHOTS };
    }
    if (url.endsWith('/shoot')) return new Promise((resolve, reject) => { waiting = { resolve, reject }; });
    if (url.endsWith('/finish')) return finish(body.picks);
    return {};
  }

  function shot(blob) {
    const w = waiting;
    waiting = null;
    if (!w) return;
    if (!blob) {
      live = false;
      w.reject(fail(503, 'CAMERA', 'Camera bị ngắt.\nBấm Thử lại để mở lại.'));
      return;
    }
    const url = URL.createObjectURL(blob);
    turn.shots.push(url);
    w.resolve({ index: turn.shots.length - 1, url });
  }

  function forget() {
    if (turn) turn.shots.forEach((u) => URL.revokeObjectURL(u));
    if (result) URL.revokeObjectURL(result.url);
    turn = null;
    result = null;
    waiting = null;
  }

  // Cắt giữa như booth/compose.py, ghép ở cỡ in 600 dpi.
  async function finish(picks) {
    const f = turn.frame;
    const load = (src) => new Promise((ok, no) => {  // không dùng decode(): tab bị ẩn thì nó treo
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => no(fail(500, 'COMPOSE'));
      im.src = src;
    });
    const [top, ...pics] = await Promise.all([load(f.url), ...picks.map((i) => load(turn.shots[i]))]);
    const c = document.createElement('canvas');
    c.width = f.width;
    c.height = f.height;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    f.boxes.forEach(([x, y, w, h], n) => {
      const im = pics[n];
      const sw = im.naturalWidth;
      const sh = im.naturalHeight;
      const wide = sw * h > sh * w;
      const cw = wide ? Math.round((sh * w) / h) : sw;
      const ch = wide ? sh : Math.round((sw * h) / w);
      g.drawImage(im, Math.floor((sw - cw) / 2), Math.floor((sh - ch) / 2), cw, ch, x, y, w, h);
    });
    g.drawImage(top, 0, 0, f.width, f.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
    c.width = c.height = 0;  // Safari giữ bộ nhớ canvas tới khi thu về 0
    if (!blob) throw fail(500, 'COMPOSE');
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const name = 'photobooth-' + d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) + '.jpg';
    result = { blob, url: URL.createObjectURL(blob), name, frame: f, mau: document.documentElement.dataset.mau, saved: false };
    return { final_url: result.url };
  }

  /* ---------- camera ---------- */
  async function openCamera(open) {
    const size = { width: { ideal: 1920 }, height: { ideal: 1440 } };
    let stream = null;
    if (touch) {
      stream = await open({ ...size, facingMode: { ideal: cam.facing } });
    } else if (cam.id) {
      try {
        stream = await open({ ...size, deviceId: { exact: cam.id } });
      } catch (e) {
        if (e.name === 'NotAllowedError') throw e;
        cam.id = '';  // camera lần trước không còn cắm
      }
    }
    if (!stream) stream = await open(size);
    const track = stream.getVideoTracks()[0];
    const info = track.getSettings();
    cam.id = info.deviceId || '';
    store.set('pb-cam', cam.id);
    cam.count = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length;
    track.addEventListener('ended', () => { live = false; });
    return { stream, mirror: info.facingMode !== 'environment' };
  }

  async function nextCamera() {
    $('ready-cam').disabled = true;
    if (touch) {
      cam.facing = cam.facing === 'user' ? 'environment' : 'user';
    } else {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const at = all.findIndex((d) => d.deviceId === cam.id);
      if (all.length) cam.id = all[(at + 1) % all.length].deviceId;
    }
    openLive();
  }

  function cameraText(e) {
    const n = (e && e.name) || '';
    if (!navigator.mediaDevices) return 'Trình duyệt này không mở được camera.\nMở trang bằng Chrome hoặc Safari bản mới.';
    if (n === 'NotAllowedError' || n === 'SecurityError') {
      return ios ? 'Camera đang bị chặn.\nBấm Thử lại rồi chọn Cho phép. Nếu vẫn bị chặn, mở Cài đặt của máy, vào Safari và cho phép Camera.'
        : 'Camera đang bị chặn.\nBấm biểu tượng bên trái địa chỉ trang, cho phép Camera, rồi bấm Thử lại.';
    }
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Không tìm thấy camera.\nCắm camera rồi bấm Thử lại.';
    if (n === 'NotReadableError' || n === 'AbortError') return 'Ứng dụng khác đang dùng camera.\nTắt ứng dụng đó rồi bấm Thử lại.';
    return 'Chưa mở được camera.\nBấm Thử lại.';
  }

  async function askedBefore() {
    try {
      return (await navigator.permissions.query({ name: 'camera' })).state !== 'prompt';
    } catch (e) {
      return true;  // trình duyệt không cho hỏi
    }
  }

  async function openLive() {
    live = false;
    $('ready').hidden = false;
    $('ready-go').disabled = true;
    $('ready-cam').disabled = true;
    ui.say('live-note', 'Đang mở camera…');
    askedBefore().then((yes) => { if (!yes && !live) ui.say('live-note', 'Bấm Cho phép để mở camera'); });
    const res = await hooks.relive();
    if (res === undefined) return;  // đã rời màn chụp
    ui.say('live-note', '');
    if (res !== true) {
      blocked = ios && res.name === 'NotAllowedError';
      $('ready').hidden = true;
      ui.shootError(cameraText(res));
      return;
    }
    live = true;
    $('ready-go').disabled = false;
    $('ready-cam').disabled = false;
    $('ready-cam').hidden = cam.count < 2;
  }

  // Tấm trước hỏng mà camera vẫn chạy thì chụp tiếp luôn, không phải mở lại.
  function retry() {
    if (live) return false;
    if (blocked) {
      location.reload();
      return true;
    }
    $('shoot-error').hidden = true;
    openLive();
    return true;
  }

  function drawTimer() {
    $('ready-dem').textContent = 'Đếm ' + seconds + ' giây';
  }

  /* ---------- giữ màn hình sáng khi chụp ---------- */
  let lock = null;
  async function keepAwake(on) {
    try {
      if (on && !lock && navigator.wakeLock) lock = await navigator.wakeLock.request('screen');
      else if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  }

  /* ---------- mã QR ---------- */
  function drawQr(canvas, text) {
    const { size, modules } = window.QR.encode(text, 'M');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#000';
    modules.forEach((row, y) => row.forEach((on, x) => { if (on) g.fillRect(x, y, 1, 1); }));
  }

  /* ---------- gửi ảnh sang điện thoại: WebRTC, máy chủ PeerJS chỉ giúp hai máy tìm nhau ---------- */
  const peers = [];
  let peerLib = null;

  function loadPeer() {
    if (!peerLib) {
      peerLib = new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = $('send').dataset.lib;
        s.onload = ok;
        s.onerror = () => { peerLib = null; no(new Error('peerjs')); };
        document.head.append(s);
      });
    }
    return peerLib;
  }

  async function offer(res) {
    const box = $('send');
    box.hidden = true;
    if (phone || !window.RTCPeerConnection) return;
    try {
      await loadPeer();
    } catch (e) {
      return;  // không có mạng: khách vẫn lưu được ngay trên máy này
    }
    if (res !== result) return;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => (b % 36).toString(36)).join('');
    const peer = new window.Peer(id, PEER);
    const state = (text) => { if (res === result) $('send-state').textContent = text; };
    peers.push(peer);
    while (peers.length > KEEP_PEERS) peers.shift().destroy();
    peer.on('open', () => {
      if (res !== result) return;
      drawQr($('send-qr'), new URL('nhan/#' + id, location.href.split('#')[0]).href);
      state('');
      box.hidden = false;
    });
    peer.on('connection', (conn) => {
      conn.on('open', async () => {
        state('Đang gửi ảnh…');
        conn.send({ name: res.name, mau: res.mau, data: await res.blob.arrayBuffer() });
      });
      conn.on('data', (d) => {
        if (d !== 'ok') return;
        res.saved = true;
        state('Điện thoại đã nhận ảnh.');
      });
    });
    peer.on('disconnected', () => setTimeout(() => {
      if (peer.disconnected && !peer.destroyed) peer.reconnect();
    }, RECONNECT_MS));
    peer.on('error', () => { if (!peer.open && res === result) box.hidden = true; });
  }

  /* ---------- in: giấy 4×6, dải thì hai bản cạnh nhau ---------- */
  async function print() {
    const button = $('web-print');
    button.disabled = true;
    const { frame, url } = result;
    const strip = frame.height / frame.width >= 2.5;
    const sheet = ui.el('div', strip ? 'to-in strip' : 'to-in');
    for (let i = 0; i < (strip ? 2 : 1); i++) {
      const im = ui.el('img');
      im.alt = '';
      im.src = url;
      sheet.append(im);
    }
    document.querySelectorAll('.to-in').forEach((e) => e.remove());
    document.body.append(sheet);
    await Promise.all([...sheet.children].map((im) => im.decode().catch(() => {})));  // ảnh lỗi thì hộp thoại in vẫn mở
    window.print();
    button.disabled = false;
  }

  /* ---------- theo màn ---------- */
  function enter(screen, data) {
    if (screen === 'start') {
      keepAwake(false);
      forget();
    } else if (screen === 'shoot') {
      hooks = data;
      keepAwake(true);
      openLive();
    } else if (screen === 'collect') {
      $('save-state').hidden = true;
      $('web-share').hidden = ios || !touch || !canShare(result.blob, result.name);
      offer(result);
    }
  }

  // Trình duyệt trong Zalo, Messenger… thường chặn camera và tải file.
  function inApp() {
    const m = navigator.userAgent.match(/Zalo|FBAN|FBAV|Messenger|Instagram|TikTok|musical_ly|Line\//i);
    if (!m) return;
    const app = { zalo: 'Zalo', fban: 'Facebook', fbav: 'Facebook', messenger: 'Messenger', instagram: 'Instagram', tiktok: 'TikTok', musical_ly: 'TikTok', 'line/': 'LINE' }[m[0].toLowerCase()];
    $('app-title').textContent = 'Mở bằng ' + (ios ? 'Safari' : 'Chrome') + ' để chụp';
    $('app-text').textContent = app + ' có thể chặn camera và chặn lưu ảnh.' + (ios ? ' Chép link rồi dán vào Safari.' : '');
    if (/Android/.test(navigator.userAgent)) {
      $('app-open').href = 'intent://' + location.host + location.pathname + '#Intent;scheme=https;package=com.android.chrome;end';
      $('app-open').hidden = false;
    } else {
      $('app-copy').hidden = false;
    }
    $('app').hidden = false;
  }

  function ready(kiosk) {
    ui = kiosk;
    drawTimer();
    inApp();
    $('app-copy').addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(location.href);
        e.target.textContent = 'Đã chép';
      } catch (err) {
        e.target.textContent = location.href;
      }
    });
    $('app-stay').addEventListener('click', () => { $('app').hidden = true; });
    $('ready-go').addEventListener('click', () => {
      $('ready').hidden = true;
      hooks.begin(seconds);
    });
    $('ready-cam').addEventListener('click', nextCamera);
    $('ready-dem').addEventListener('click', () => {
      seconds = TIMERS[(TIMERS.indexOf(seconds) + 1) % TIMERS.length];
      store.set('pb-dem', String(seconds));
      drawTimer();
    });
    $('web-save').addEventListener('click', async () => {
      const res = result;
      const text = await save(res.blob, res.name).catch(() => 'Chưa lưu được. Nhấn giữ vào ảnh để lưu.');
      if (text) res.saved = true;
      ui.say('save-state', text);
    });
    $('web-share').addEventListener('click', () => {
      const res = result;
      share(res.blob, res.name).then((done) => { if (done) res.saved = true; }).catch(() => ui.say('save-state', 'Máy này không chia sẻ được. Bấm Lưu ảnh.'));
    });
    $('web-print').addEventListener('click', print);

    if (!phone) {
      $('web-print').hidden = false;
      const full = $('start-full');
      const draw = () => { full.hidden = !document.fullscreenEnabled || Boolean(document.fullscreenElement); };
      full.addEventListener('click', () => document.documentElement.requestFullscreen().catch(() => {}));  // bị từ chối thì dùng như thường
      document.addEventListener('fullscreenchange', draw);
      draw();
    }
    window.addEventListener('beforeunload', (e) => {
      if ((result && !result.saved) || (!result && turn && turn.shots.length)) e.preventDefault();
    });
  }

  window.PB_HOST = { ready, api, shot, openCamera, enter, retry };
})();
