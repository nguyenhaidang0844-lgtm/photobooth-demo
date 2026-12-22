/* Bốn màn: chọn khung → chụp → đổi ảnh → nhận ảnh. Đổi màn thì huỷ hết hẹn giờ, live view và request của màn cũ.
   Bản web tĩnh nạp web.js trước file này; web.js đặt window.PB_HOST và làm thay phần server. */
(() => {
  'use strict';

  const host = window.PB_HOST || null;

  const IDLE_MS = 120000;  // không ai chạm 120 giây thì về màn chờ
  const IDLE_WARN_MS = 15000;  // báo trước khi về
  const REVIEW_MS = 1500;  // hiện tấm vừa chụp
  const LIVE_MS = 83;      // live view khoảng 12 khung/giây
  const POLL_MS = 2000;    // hỏi trạng thái đơn ở màn nhận ảnh
  const COLLECT_RETRY_MS = 5000; // màn nhận ảnh chưa có link tunnel: hỏi lại mỗi 5 giây
  const COMMAND_MS = 2000; // màn chờ hỏi lệnh từ bảng điều khiển ("Hiện lại QR")
  const RETRY_MS = 3000;   // tải lại cấu hình khi chưa kết nối được
  const BUSY_MS = 1000;    // máy ảnh còn bận chụp nốt: chờ rồi thử lại
  const BUSY_TRIES = 20;   // một lần chụp chậm nhất khoảng 15 giây
  const SHOOT_TIMEOUT_MS = 30000;  // lệnh chụp treo quá lâu thì coi như máy ảnh lỗi, cho bấm "Thử lại"
  const GUARD_MS = 1500;   // vừa vào màn nhận ảnh: bỏ qua cú chạm dư từ nút "Xong"

  const TEN = 'Tinh hoa làng nghề Việt';  // trùng tên này thì dùng static/img/ten.svg
  const MAU = { chàm: 'cham', lục: 'luc', lá: 'la', tím: 'tim', đỏ: 'do' };  // chữ cuối tên khung → bộ màu trong tokens.css

  const MSG = {
    loading: 'Chưa kết nối được với máy booth. Đang thử lại…',
    noFrames: 'Chưa có khung ảnh nào.',
    offline: 'Mất kết nối với máy booth. Bấm lại lần nữa.',
    busy: 'Máy ảnh đang bận. Chờ một chút rồi bấm lại.',
    badFrame: 'Khung này không còn nữa. Chọn khung khác.',
    startFail: 'Chưa bắt đầu được. Bấm lại lần nữa.',
    noLive: 'Chưa có hình xem trước. Máy vẫn chụp bình thường.',
    opening: 'Đang mở webcam…',
    noWebcam: 'Chưa mở được webcam.\nKiểm tra dây cắm rồi bấm Thử lại.',
    camLost: 'Camera bị ngắt.\nBấm Thử lại để mở lại.',
    shootOffline: 'Mất kết nối với máy booth.\nBấm Thử lại để chụp tiếp.',
    shootFail: 'Chưa chụp được tấm này.\nBấm Thử lại để chụp tiếp.',
    composeOffline: 'Mất kết nối với máy booth. Bấm Xong để thử lại.',
    composeFail: 'Chưa ghép được ảnh. Bấm Xong để thử lại.',
    swapHint: 'Chạm hai ảnh để đổi chỗ',
    swapNext: 'Chạm ảnh thứ hai',
  };

  const S = {
    screen: '',
    cfg: null,      // /api/config
    frames: [],     // /api/frames
    group: '',      // kiểu khung đang chọn (dọc, ngang…)
    mau: 'cham',    // màu đang chọn
    frame: null,    // khung khách chọn
    session: null,  // { id, shotsNeeded }
    shots: [],      // url ảnh theo số thứ tự tấm
    picks: [],      // số thứ tự tấm nằm trong từng ô
    picked: null,   // { slot } hoặc { shot }: ảnh khách vừa chạm, chờ ảnh thứ hai
    order: null,    // { code, amount_label, final_url, collect_url }
    idle: false,    // màn hiện tại có tự về màn chờ khi không ai chạm không
    busy: false,    // đang chờ server: nút chính không nhận thêm cú bấm
    enteredAt: 0,
    lastInput: 0,
    liveVideo: null,
  };

  const $ = (id) => document.getElementById(id);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function image(src, alt) {
    const img = el('img');
    img.src = src;
    img.alt = alt;
    img.draggable = false;
    return img;
  }

  function say(id, text) {
    const p = $(id);
    p.textContent = text;
    p.hidden = !text;
  }

  const pct = (v, total) => (v / total) * 100 + '%';

  /* ---------- phạm vi của một màn: hẹn giờ, request, vòng lặp ---------- */
  let run = newScope();

  function newScope() {
    return { timers: new Set(), aborts: new Set(), stops: new Set() };
  }

  function endScope() {
    run.timers.forEach(clearTimeout);
    run.aborts.forEach((c) => c.abort());
    run.stops.forEach((stop) => stop());
    run = newScope();
  }

  // Hẹn giờ thuộc phạm vi r; phạm vi đã hết thì không hẹn, không chạy.
  function later(ms, fn, r = run) {
    if (r !== run) return;
    const id = setTimeout(() => {
      r.timers.delete(id);
      if (r === run) fn();
    }, ms);
    r.timers.add(id);
  }

  // Phạm vi hết trước khi tới giờ thì promise không bao giờ xong: hàm async đang chờ dừng luôn.
  function wait(ms, r = run) {
    return new Promise((resolve) => later(ms, resolve, r));
  }

  /* ---------- API: server cục bộ của booth, hoặc web.js ---------- */
  class ApiError extends Error {
    constructor(status, code, serverMessage) {
      super(code);
      this.status = status;  // 0: mất kết nối hoặc quá giờ
      this.code = code;      // mã lỗi của server, hoặc NETWORK / TIMEOUT
      this.serverMessage = typeof serverMessage === 'string' ? serverMessage.trim() : '';  // chữ tiếng Việt để hiện nguyên
    }
  }

  async function api(method, url, body, timeoutMs = 0) {
    if (host) {
      try {
        return await host.api(method, url, body);
      } catch (e) {
        throw new ApiError(e.status || 500, e.code || 'HTTP', e.message);
      }
    }
    const r = run;
    const ctrl = new AbortController();
    r.aborts.add(ctrl);
    let timedOut = false;
    const timer = timeoutMs ? setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs) : 0;
    try {
      let res;
      let data = null;
      try {
        res = await fetch(url, {
          method,
          cache: 'no-store',
          signal: ctrl.signal,
          headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        try {
          data = await res.json();
        } catch (e) {
          data = null;  // không phải JSON
        }
      } catch (e) {
        throw new ApiError(0, timedOut ? 'TIMEOUT' : 'NETWORK');
      }
      if (timedOut) throw new ApiError(0, 'TIMEOUT');
      if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'HTTP', data && data.message);
      if (data === null) throw new ApiError(0, 'NETWORK');
      return data;
    } finally {
      clearTimeout(timer);
      r.aborts.delete(ctrl);
    }
  }

  /* ---------- đổi màn và tự về màn chờ ---------- */
  const SCREENS = { start: enterStart, shoot: enterShoot, pick: enterPick, collect: enterCollect };

  function go(name) {
    endScope();
    S.screen = name;
    S.busy = false;
    S.idle = name !== 'shoot';  // đang chụp thì không tự về; lỗi máy ảnh bật lại (shootError)
    S.enteredAt = S.lastInput = Date.now();
    $('idle').hidden = true;
    for (const n of Object.keys(SCREENS)) $('screen-' + n).hidden = n !== name;
    SCREENS[name]();
  }

  const touched = () => { S.lastInput = Date.now(); };
  document.addEventListener('pointerdown', touched, true);
  document.addEventListener('keydown', touched, true);
  document.addEventListener('contextmenu', (e) => {  // nhấn giữ trên màn cảm ứng; bản web để khách giữ ảnh mà lưu
    if (!host || e.target.id !== 'collect-img') e.preventDefault();
  });
  document.addEventListener('dragstart', (e) => e.preventDefault());

  // Bản web chỉ tự về khi mở toàn màn hình (dùng làm booth), để người chụp bằng máy mình không bị mất ảnh.
  setInterval(() => {
    const quiet = Date.now() - S.lastInput;
    if (!S.idle || (host && !document.fullscreenElement) || quiet < IDLE_MS - IDLE_WARN_MS) {
      $('idle').hidden = true;
      return;
    }
    if (S.screen === 'start') {
      if (quiet >= IDLE_MS && S.cfg && S.frames.length) resetChoice();
      return;
    }
    if (quiet >= IDLE_MS) return go('start');  // bỏ phiên, server tự dọn
    $('idle-n').textContent = String(Math.ceil((IDLE_MS - quiet) / 1000));
    $('idle').hidden = false;
  }, 500);

  /* ---------- âm thanh: AudioContext chỉ chạy sau một cú chạm (chính sách tự phát của trình duyệt) ---------- */
  let audio = null;

  function unlockAudio() {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state !== 'running') audio.resume();
    } catch (e) {
      audio = null;  // không có âm thanh vẫn chụp được
    }
  }

  function beep(freq, seconds) {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }

  /* ---------- khung ảnh ---------- */
  function fillBoard(board, f, tag, url) {
    board.style.setProperty('--ratio', f.width / f.height);
    const cells = f.boxes.map(([x, y, w, h], n) => {
      const o = el(tag, tag === 'button' ? 'o slot' : 'o');
      if (tag === 'button') o.type = 'button';
      o.dataset.n = n;
      Object.assign(o.style, { left: pct(x, f.width), top: pct(y, f.height), width: pct(w, f.width), height: pct(h, f.height) });
      o.append(el('b', '', String(n + 1)));
      return o;
    });
    const top = image(url || f.url, '');
    top.className = 'khung';
    board.replaceChildren(...cells, top);
    return cells;
  }

  function putPhoto(cell, url) {
    const img = cell.querySelector('img');
    if (!url) {
      if (img) img.remove();
    } else if (!img) {
      cell.append(image(url, ''));
    } else if (img.getAttribute('src') !== url) {
      img.src = url;
    }
  }

  function fitBoard(board, f) {
    const box = board.parentElement;
    const h = Math.min(box.clientHeight, box.clientWidth / (f.width / f.height));
    board.style.height = Math.floor(h) + 'px';
    board.style.width = Math.floor(h * (f.width / f.height)) + 'px';
  }

  /* ---------- chọn khung ---------- */
  const lastWord = (f) => (f.name.normalize('NFC').split(' ').pop() || '').toLowerCase();
  const mauOf = (f) => MAU[lastWord(f)] || '';

  // "Dọc Chàm", "Dọc Lục"… là một kiểu nhiều màu. Khung tên khác đứng riêng thành một kiểu.
  function groups() {
    const out = new Map();
    for (const f of S.frames) {
      const mau = f.name.includes(' ') ? mauOf(f) : '';
      const key = mau ? f.name.slice(0, f.name.lastIndexOf(' ')) : f.file;
      if (!out.has(key)) out.set(key, { key, label: mau ? 'Khung ' + key.toLowerCase() : f.name, frames: [] });
      out.get(key).frames.push(f);
    }
    const order = Object.values(MAU);
    for (const g of out.values()) g.frames.sort((a, b) => order.indexOf(mauOf(a)) - order.indexOf(mauOf(b)));
    return [...out.values()];
  }

  const inColor = (g) => g.frames.find((f) => mauOf(f) === S.mau) || g.frames[0];

  function paint(f) {
    document.documentElement.dataset.mau = (f && mauOf(f)) || 'cham';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--toi').trim();
  }

  function resetChoice() {
    const gs = groups();
    S.group = gs.length ? gs[0].key : '';
    S.mau = 'cham';
    S.lastInput = Date.now();
    renderChoice();
  }

  async function enterStart() {
    Object.assign(S, { session: null, shots: [], picks: [], picked: null, order: null, frame: null });
    if (host) host.enter('start');
    renderStart();
    const r = run;
    if (!host) pollCommand(r);
    for (;;) {
      try {
        const [cfg, frames] = await Promise.all([api('GET', '/api/config'), api('GET', '/api/frames')]);
        if (r !== run) return;
        const changed = JSON.stringify(frames) !== JSON.stringify(S.frames);
        S.cfg = cfg;
        S.frames = frames;
        if (changed || !S.group) resetChoice();
        renderStart();
        if (frames.length) return;
      } catch (e) {
        if (r !== run) return;
        if (!S.cfg) say('start-notice', MSG.loading);
        else if (S.frames.length) return;  // dữ liệu lần trước vẫn dùng được
      }
      await wait(RETRY_MS, r);
    }
  }

  // Nhân viên bấm "Hiện lại QR" ở /booth: mở lại màn nhận ảnh của đơn đó. Chỉ hỏi khi đang ở màn chờ.
  function pollCommand(r) {
    api('GET', '/api/kiosk/command')
      .then(async (cmd) => {
        if (r !== run || !cmd.show_order) return;
        const order = await api('GET', '/api/orders/' + encodeURIComponent(cmd.show_order) + '/collect');
        if (r !== run) return;
        S.order = order;
        go('collect');
      })
      .catch(() => {})  // lỗi mạng hoặc đơn không còn: lần sau hỏi lại
      .finally(() => later(COMMAND_MS, () => pollCommand(r), r));
  }

  function renderStart() {
    const cfg = S.cfg;
    if (!cfg) {
      $('start-go').disabled = true;
      return;
    }
    document.title = cfg.event_name;
    const h = $('start-title');
    if (h.dataset.name !== cfg.event_name) {
      h.dataset.name = cfg.event_name;
      if (cfg.event_name.normalize('NFC').toLowerCase() === TEN.toLowerCase()) {
        const ten = el('span', 'ten');
        ten.setAttribute('role', 'img');
        ten.setAttribute('aria-label', TEN);
        h.replaceChildren(ten);
      } else {
        h.textContent = cfg.event_name;
        h.classList.toggle('dai', cfg.event_name.length > 30);
      }
    }
    $('start-price').textContent = cfg.price_note || cfg.price_label + ' một lượt, trả sau khi chụp';
    say('start-notice', S.frames.length ? '' : MSG.noFrames);
    renderChoice();
  }

  const samples = [...document.querySelectorAll('#screen-start .sample')];  // ảnh mẫu BTC tự bỏ vào static/img/samples

  function renderChoice() {
    const gs = groups();
    const box = $('start-frames');
    const chosen = gs.find((g) => g.key === S.group) || gs[0];
    const f = chosen ? inColor(chosen) : null;
    S.frame = f;
    paint(f);
    $('start-go').disabled = !f || S.busy;
    if (!f) {
      box.replaceChildren();
      $('start-colors').replaceChildren();
      return;
    }
    const n = f.slots;
    const total = shotsFor(f);
    $('start-lead').textContent = total > n ? 'Chụp ' + total + ' tấm, chọn ' + n + '.' : 'Chụp ' + n + ' tấm.';

    const key = gs.map((g) => g.key).join('|');
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.classList.toggle('many', gs.length > 3);
      box.replaceChildren(...gs.map((g) => {
        const b = el('button', 'fopt');
        const board = el('span', 'board');
        const first = inColor(g);
        b.type = 'button';
        b.dataset.key = g.key;
        b.dataset.ratio = first.width / first.height;
        b.setAttribute('aria-label', g.label + ', ' + first.slots + ' ảnh');
        fillBoard(board, first, 'span', first.thumb || first.url)
          .forEach((o, i) => { if (samples[i]) putPhoto(o, samples[i].src); });
        board.dataset.file = first.file;
        b.append(board);
        return b;
      }));
    }
    for (const b of box.children) {
      const g = gs.find((x) => x.key === b.dataset.key);
      const board = b.firstChild;
      const want = inColor(g);
      b.setAttribute('aria-pressed', String(g === chosen));
      if (board.dataset.file !== want.file) {
        board.dataset.file = want.file;
        const next = image(want.thumb || want.url, '');  // giải mã xong mới thay để khỏi chớp
        next.className = 'khung';
        next.decode().catch(() => {}).then(() => {  // ảnh lỗi cũng thay, khung cũ sai màu
          if (board.dataset.file === want.file) board.querySelector('.khung').replaceWith(next);
        });
      }
    }
    fitFrames();

    const colors = $('start-colors');
    const list = chosen.frames.length > 1 ? chosen.frames : [];

    colors.replaceChildren(...list.map((v) => {
      const b = el('button', 'color');
      b.type = 'button';
      b.dataset.mau = mauOf(v);
      b.setAttribute('aria-pressed', String(v === f));
      b.setAttribute('aria-label', 'Màu ' + lastWord(v));
      return b;
    }));
  }

  function fitFrames() {
    const box = $('start-frames');
    const n = box.children.length;
    if (!n) return;
    const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
    const edge = 28;  // chừa chỗ cho viền của khung đang chọn
    const sum = [...box.children].reduce((a, b) => a + Number(b.dataset.ratio), 0);
    const byWidth = n > 3 ? Infinity : (box.clientWidth - gap * (n - 1) - edge) / sum;
    box.style.setProperty('--fh', Math.floor(Math.min(box.clientHeight - edge, byWidth)) + 'px');
  }

  const shotsFor = (f) => f.slots + Math.max(0, S.cfg.extra_shots);

  async function startSession() {
    const f = S.frame;
    if (!f || S.busy) return;
    unlockAudio();
    const r = run;
    const btn = $(S.screen === 'pick' ? 'pick-again' : 'start-go');
    const notice = S.screen === 'pick' ? 'pick-notice' : 'start-notice';
    S.busy = true;
    btn.disabled = true;
    say(notice, '');
    for (let tries = 1; ; tries++) {
      try {
        const s = await api('POST', '/api/session', { frame: f.file });
        if (r !== run) return;
        btn.disabled = false;
        S.session = { id: s.id, shotsNeeded: s.shots_needed };
        go('shoot');
        return;
      } catch (e) {
        if (r !== run) return;
        if (e.code === 'BUSY' && tries < BUSY_TRIES) {  // máy còn chụp nốt lượt trước: chờ lặng lẽ
          await wait(BUSY_MS, r);
          continue;
        }
        S.busy = false;
        btn.disabled = false;
        say(notice, e.code === 'BUSY' ? MSG.busy : e.code === 'BAD_FRAME' ? MSG.badFrame
          : e.status === 0 ? MSG.offline : MSG.startFail);
        if (e.code === 'BAD_FRAME') reloadFrames(r);
        return;
      }
    }
  }

  function reloadFrames(r) {
    api('GET', '/api/frames').then((frames) => {
      if (r !== run || S.busy) return;
      S.frames = frames;
      if (S.screen === 'start') resetChoice();
    }).catch(() => {});  // giữ danh sách khung đang có
  }

  /* ---------- chụp ---------- */
  const taken = () => S.shots.filter(Boolean).length;
  let cells = [];
  let liveEl = null;   // <video> hoặc <canvas> đang nằm trong ô

  function enterShoot() {
    S.shots = [];
    S.picked = null;
    paint(S.frame);
    $('shoot-error').hidden = true;
    $('smile').hidden = true;
    showCount(0);
    cells = fillBoard($('shoot-board'), S.frame, 'div');
    renderShoot(0);
    aim(0, true);
    if (host) {
      S.idle = true;  // chờ khách bấm Chụp
      return host.enter('shoot', { begin: beginWeb, relive });
    }
    if (S.cfg.capture_kind === 'webcam') return openWebcam();
    api('POST', '/api/camera/liveview').catch(() => {});  // xem trước là phụ, chụp vẫn chạy
    startLive();
    countdown();
  }

  // Booth chụp bằng webcam: có hình rồi mới đếm.
  async function openWebcam() {
    const r = run;
    S.idle = true;
    $('shoot-error').hidden = true;
    const res = await relive();
    if (r !== run) return;
    if (res === true) countdown();
    else shootError(MSG.noWebcam);
  }

  function beginWeb(seconds) {
    unlockAudio();
    S.cfg.countdown_s = seconds;
    S.lastInput = Date.now();
    countdown();
  }

  function relive() {
    run.stops.forEach((stop) => stop());
    run.stops.clear();
    return startLive();
  }

  function renderShoot(i) {
    const n = S.session.shotsNeeded;
    const slots = S.frame.slots;
    const at = Math.min(i + 1, n);
    $('shoot-of').textContent = at + ' / ' + n;
    $('shoot-of').setAttribute('aria-label', 'Tấm ' + at + ' trên ' + n);
    $('shoot-pips').replaceChildren(...Array.from({ length: n }, (_, k) => el('i', S.shots[k] ? 'done' : k === i ? 'now' : '')));
    cells.forEach((o, k) => {
      putPhoto(o, S.shots[k]);
      o.classList.toggle('now', k === i % slots);
    });
  }

  // Đưa ô của tấm thứ i vào giữa màn, đặt hình xem trước vào ô đó.
  function aim(i, jump) {
    const f = S.frame;
    const [x, y, w, h] = f.boxes[i % f.slots];
    const stage = $('stage');
    const board = $('shoot-board');
    const css = getComputedStyle(stage);
    const pad = (side) => parseFloat(css['padding' + side]) || 0;
    const aw = stage.clientWidth - pad('Left') - pad('Right');
    const ah = stage.clientHeight - pad('Top') - pad('Bottom');
    const k = Math.min(aw / w, ah / h);
    const tx = pad('Left') + aw / 2 - (x + w / 2) * k;
    const ty = pad('Top') + ah / 2 - (y + h / 2) * k;
    if (jump) board.style.transition = 'none';
    board.style.width = f.width * k + 'px';
    board.style.height = f.height * k + 'px';
    board.style.transform = 'translate(' + tx + 'px,' + ty + 'px)';
    if (jump) {
      board.getBoundingClientRect();  // chốt vị trí trước khi bật lại hiệu ứng trượt
      board.style.transition = '';
    }
    if (liveEl) Object.assign(liveEl.style, { left: pct(x, f.width), top: pct(y, f.height), width: pct(w, f.width), height: pct(h, f.height) });
  }

  function countdown() {
    const r = run;
    const i = taken();
    S.idle = false;
    $('shoot-error').hidden = true;
    renderShoot(i);
    if (liveEl) liveEl.classList.remove('off');
    aim(i, i === 0);
    let n = S.cfg.countdown_s;
    const tick = () => {
      if (n > 0) {
        showCount(n);
        if (n <= 3) beep(660, 0.15);
        n -= 1;
        later(1000, tick, r);
        return;
      }
      showCount(0);  // không nháy trắng màn hình: khách nhắm mắt
      $('smile').hidden = false;
      beep(990, 0.35);
      shoot(1);
    };
    tick();
  }

  function showCount(n) {
    const c = $('count');
    c.hidden = n <= 0;
    c.textContent = n > 0 ? String(n) : '';
  }

  // Chụp bằng webcam: lấy khung hình gốc, không lật gương.
  function grabWebcam() {
    const v = S.liveVideo;
    if (!v || !v.videoWidth) return Promise.resolve(null);
    const c = el('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.92));
  }

  // Server chỉ nhận khung tới sau lệnh chụp: gửi lại tới khi lệnh chụp sẵn sàng (tối đa 5 giây).
  async function sendWebcamShot(blob, r) {
    if (host) return host.shot(blob);
    const until = Date.now() + 5000;
    while (blob && r === run && Date.now() < until) {
      try {
        const res = await fetch('/api/camera/webcam-shot', {
          method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'image/jpeg' }, body: blob,
        });
        if (res.status !== 409) return;
      } catch (e) { /* mạng nội bộ chập chờn: thử lại */ }
      await new Promise((ok) => setTimeout(ok, 100));
    }
  }

  async function shoot(tries) {
    const r = run;
    const s = S.session;
    if (S.cfg.capture_kind === 'webcam' && !S.liveVideo) return shootError(MSG.camLost);
    try {
      const pending = api('POST', '/api/session/' + encodeURIComponent(s.id) + '/shoot', undefined, SHOOT_TIMEOUT_MS);
      if (S.cfg.capture_kind === 'webcam') grabWebcam().then((b) => sendWebcamShot(b, r));
      const res = await pending;
      if (r !== run) return;
      S.shots[res.index] = res.url;
      await showShot(res.index, res.url);
      if (r !== run) return;
      $('smile').hidden = true;
      later(REVIEW_MS, () => (res.index + 1 >= s.shotsNeeded ? go('pick') : countdown()), r);
    } catch (e) {
      if (r !== run) return;
      if (e.code === 'DONE') return go('pick');
      if (e.code === 'NO_SESSION') return go('start');
      if (e.code === 'BUSY' && tries < BUSY_TRIES) return later(BUSY_MS, () => shoot(tries + 1), r);
      // 503: hiện nguyên chữ của server; quá giờ hoặc không có chữ: câu chung về máy ảnh.
      if (e.code === 'CAMERA') shootError(e.serverMessage || MSG.shootFail);
      else if (e.code === 'NETWORK') shootError(MSG.shootOffline);
      else shootError(MSG.shootFail);
    }
  }

  // Chờ ảnh giải mã xong (tối đa 3 giây) rồi mới thay hình xem trước.
  async function showShot(i, url) {
    const img = image(url, '');
    await Promise.race([img.decode().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
    const cell = cells[i % S.frame.slots];
    const old = cell.querySelector('img');
    if (old) old.replaceWith(img);
    else cell.append(img);
    if (liveEl) liveEl.classList.add('off');
    for (const [k, pip] of [...$('shoot-pips').children].entries()) if (k === i) pip.className = 'done';
  }

  function shootError(text) {
    $('smile').hidden = true;
    $('shoot-error-text').textContent = text;
    $('shoot-error').hidden = false;
    S.idle = true;  // khách bỏ đi thì 120 giây sau về màn chờ
    S.lastInput = Date.now();
  }

  function retryShot() {
    unlockAudio();
    if (host && host.retry && host.retry()) return;  // bản web: mở lại camera trước
    if (!host && S.cfg.capture_kind === 'webcam' && !S.liveVideo) return openWebcam();
    countdown();  // đếm lại cho cùng tấm đó: server chưa tính tấm hỏng
  }

  /* ---------- hình xem trước ---------- */
  function mountLive(node, mirror) {
    if (liveEl && liveEl !== node) liveEl.remove();
    liveEl = node;
    node.className = 'live' + (mirror ? ' mirror' : '');
    $('shoot-board').append(node);
    aim(taken(), true);
    $('live-note').hidden = true;
  }

  // Webcam thì trả promise: true khi có hình, hoặc lỗi của camera.
  function startLive() {
    const r = run;
    if (liveEl) liveEl.remove();
    liveEl = null;
    say('live-note', '');
    let stopped = false;
    r.stops.add(() => { stopped = true; });
    if (host) return liveWebcam(r, () => stopped);
    const webcam = S.cfg.capture_kind === 'webcam';
    later(webcam ? 1000 : 3000, () => { if (!liveEl) say('live-note', webcam ? MSG.opening : MSG.noLive); }, r);
    if (S.cfg.liveview_kind === 'webcam') return liveWebcam(r, () => stopped);
    return liveFrames(r, () => stopped);
  }

  // digiCamControl / mock: lấy từng khung JPEG, vẽ xong mới hỏi khung sau. 204 thì giữ khung cũ.
  async function liveFrames(r, stopped) {
    const canvas = el('canvas');
    const ctrl = new AbortController();
    r.aborts.add(ctrl);
    while (!stopped()) {
      const t0 = performance.now();
      try {
        const res = await fetch('/camera/frame.jpg', { cache: 'no-store', signal: ctrl.signal });
        if (res.status === 200) {
          const bmp = await createImageBitmap(await res.blob());
          if (stopped()) {
            bmp.close();
            return;
          }
          if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
            canvas.width = bmp.width;
            canvas.height = bmp.height;
          }
          canvas.getContext('2d').drawImage(bmp, 0, 0);
          bmp.close();
          if (!canvas.isConnected) mountLive(canvas, true);
        } else if (res.status !== 204) {
          throw new Error('live view ' + res.status);  // lỗi server: nghỉ 500 ms như mất kết nối
        }
      } catch (e) {
        if (stopped()) return;
        await wait(500, r);  // máy ảnh hoặc server chưa sẵn sàng
        continue;
      }
      await wait(Math.max(0, LIVE_MS - (performance.now() - t0)), r);
    }
  }

  // Webcam, điện thoại làm webcam, hoặc camera của máy đang mở bản web. Rời màn thì tắt camera.
  async function liveWebcam(r, stopped) {
    let stream = null;
    const stopTracks = () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
    r.stops.add(() => {
      stopTracks();
      S.liveVideo = null;
    });
    const open = (video) => navigator.mediaDevices.getUserMedia({ audio: false, video });
    try {
      let mirror = true;
      if (host) {
        ({ stream, mirror } = await host.openCamera(open));
      } else {
        stream = await open({ width: { ideal: 1920 }, height: { ideal: 1080 } });
        if (stopped()) return stopTracks();
        // Ưu tiên webcam theo WEBCAM_NAME (điện thoại qua Iriun/DroidCam/Phone Link...), theo thứ tự khai báo.
        const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        let want = null;
        for (const n of (S.cfg.webcam_names || []).map((s) => s.toLowerCase())) {
          want = devices.find((d) => d.label.toLowerCase().includes(n));
          if (want) break;
        }
        const track = stream.getVideoTracks()[0];
        if (want && track && track.getSettings().deviceId !== want.deviceId) {
          try {
            const better = await open({ deviceId: { exact: want.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } });
            stopTracks();
            stream = better;
          } catch (e) { /* điện thoại chưa sẵn sàng: dùng tạm webcam mặc định */ }
        }
      }
      if (stopped()) return stopTracks();
      const video = el('video');
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.srcObject = stream;
      await video.play();
      if (stopped()) return stopTracks();
      S.liveVideo = video;  // tấm chụp bằng webcam lấy thẳng từ video này
      stream.getVideoTracks()[0].addEventListener('ended', () => {  // bị rút dây: video đứng ở khung hình cũ, đừng chụp
        if (S.liveVideo === video) S.liveVideo = null;
      });
      mountLive(video, mirror);
      return true;
    } catch (e) {
      stopTracks();
      if (stopped()) return;
      if (S.cfg.capture_kind === 'webcam') return e;
      // webcam bị chặn, hỏng hoặc không có: quay về live view của máy ảnh để khách vẫn thấy mình mà tạo dáng
      try {
        await api('POST', '/api/camera/liveview', { fallback: true });
      } catch (e2) { /* vẫn thử lấy khung */ }
      if (!stopped()) liveFrames(r, stopped);
    }
  }

  /* ---------- đổi ảnh ---------- */
  const shotUrl = (i) => '/session-shots/' + encodeURIComponent(S.session.id) + '/' + String(i).padStart(2, '0') + '.jpg';

  function enterPick() {
    // Lỡ mất phản hồi của một tấm (409 DONE) thì dựng lại đường dẫn theo số thứ tự.
    for (let i = 0; i < S.session.shotsNeeded; i++) if (!S.shots[i]) S.shots[i] = shotUrl(i);
    if (host) host.enter('pick');
    S.picks = S.frame.boxes.map((_, n) => n);
    S.picked = null;
    const board = $('pick-board');
    fillBoard(board, S.frame, 'button');
    say('pick-notice', '');
    renderPick();
    fitBoard(board, S.frame);  // sau renderPick: màn dọc, hàng ảnh dư chiếm bớt chỗ của khung
  }

  function renderPick() {
    const p = S.picked;
    const spare = S.shots.map((_, i) => i).filter((i) => !S.picks.includes(i));
    for (const b of $('pick-board').querySelectorAll('.slot')) {
      const n = Number(b.dataset.n);
      putPhoto(b, S.shots[S.picks[n]]);
      b.classList.toggle('picked', p !== null && p.slot === n);
      b.setAttribute('aria-label', 'Ảnh ở ô ' + (n + 1));
      b.setAttribute('aria-pressed', String(p !== null && p.slot === n));
    }
    $('pick-spares').replaceChildren(...spare.map((i) => {
      const b = el('button', 'spare');
      b.type = 'button';
      b.dataset.i = i;
      b.classList.toggle('picked', p !== null && p.shot === i);
      b.setAttribute('aria-label', 'Ảnh dự phòng, tấm ' + (i + 1));
      b.setAttribute('aria-pressed', String(p !== null && p.shot === i));
      b.append(image(S.shots[i], ''));
      return b;
    }));
    $('pick-title').textContent = p === null ? MSG.swapHint : MSG.swapNext;
    $('pick-go').disabled = S.busy;
    $('pick-again').disabled = S.busy;
    $('pick-go').textContent = S.busy ? 'Đang ghép…' : 'Xong';
  }

  function touchSlot(e) {
    const b = e.target.closest('.slot');
    if (!b || S.busy) return;
    const n = Number(b.dataset.n);
    const p = S.picked;
    if (p === null) S.picked = { slot: n };
    else {
      if (p.shot !== undefined) S.picks[n] = p.shot;
      else [S.picks[n], S.picks[p.slot]] = [S.picks[p.slot], S.picks[n]];
      S.picked = null;
    }
    renderPick();
  }

  function touchSpare(e) {
    const b = e.target.closest('.spare');
    if (!b || S.busy) return;
    const i = Number(b.dataset.i);
    const p = S.picked;
    if (p !== null && p.slot !== undefined) {
      S.picks[p.slot] = i;
      S.picked = null;
    } else {
      S.picked = p !== null && p.shot === i ? null : { shot: i };
    }
    renderPick();
  }

  async function compose() {
    if (S.busy) return;
    const r = run;
    S.busy = true;
    S.picked = null;
    say('pick-notice', '');
    renderPick();
    for (let tries = 1; ; tries++) {
      try {
        const order = await api('POST', '/api/session/' + encodeURIComponent(S.session.id) + '/finish', { picks: S.picks });
        if (r !== run) return;
        S.order = order;
        S.session = null;
        go('collect');
        return;
      } catch (e) {
        if (r !== run) return;
        if (e.code === 'NO_SESSION') return go('start');
        if (e.code === 'BUSY' && tries < BUSY_TRIES) {
          await wait(BUSY_MS, r);
          continue;
        }
        S.busy = false;
        renderPick();
        say('pick-notice', e.status === 0 ? MSG.composeOffline : MSG.composeFail);
        return;
      }
    }
  }

  /* ---------- nhận ảnh ---------- */
  function enterCollect() {
    const o = S.order;
    const img = $('collect-img');
    // Ẩn tới khi ảnh mới tải xong: đổi src thì trình duyệt vẫn vẽ ảnh của khách trước trong lúc chờ.
    img.classList.add('is-loading');
    img.onload = () => img.classList.remove('is-loading');
    img.src = o.final_url;
    if (host) return host.enter('collect', o);
    const qr = $('collect-qr');
    qr.classList.add('is-loading');
    $('collect-code').textContent = o.code;
    // Không có link (tunnel mất) thì khách không trả trên điện thoại được: chỉ còn quầy.
    const showQr = (online) => {
      $('collect-title').textContent = online ? 'Quét mã để lấy ảnh' : 'Ảnh của bạn';
      $('collect-qr-o').hidden = !online;
      $('collect-offline').hidden = online;
      $('collect-price').textContent = o.amount_label + (online ? ', trả trên điện thoại hoặc ở quầy' : ', trả ở quầy');
    };
    const drawQr = (url) => {
      showQr(true);
      qr.classList.add('is-loading');
      qr.onload = () => qr.classList.remove('is-loading');
      qr.onerror = () => showQr(false);  // không vẽ được QR: khách báo mã đơn cho nhân viên
      qr.src = '/api/qr.svg?text=' + encodeURIComponent(url);
    };
    showQr(Boolean(o.collect_url));
    if (o.collect_url) {
      drawQr(o.collect_url);
    } else {
      qr.removeAttribute('src');
      pollCollectUrl(run, o.code, drawQr);  // tunnel chưa có: hỏi lại tới khi có link thì hiện QR
    }
    $('collect-paid').classList.add('off');
    pollStatus(run);
  }

  // Mất tunnel lúc chụp xong: cứ 5 giây hỏi lại link, có là đổi sang QR ngay. Hẹn giờ thuộc phạm vi màn này nên rời màn là dừng.
  function pollCollectUrl(r, code, drawQr) {
    later(COLLECT_RETRY_MS, () => {
      api('GET', '/api/orders/' + encodeURIComponent(code) + '/collect')
        .then((o) => {
          if (r !== run) return;
          if (o.collect_url) { S.order.collect_url = o.collect_url; drawQr(o.collect_url); }
          else pollCollectUrl(r, code, drawQr);
        })
        .catch(() => { if (r === run) pollCollectUrl(r, code, drawQr); });
    }, r);
  }

  function pollStatus(r) {
    api('GET', '/api/orders/' + encodeURIComponent(S.order.code) + '/status')
      .then((s) => {
        if (r === run) $('collect-paid').classList.toggle('off', s.status !== 'paid');
      })
      .catch(() => {})  // lỗi mạng: lần sau hỏi lại
      .finally(() => later(POLL_MS, () => pollStatus(r), r));
  }

  function finishTurn() {
    if (Date.now() - S.enteredAt < GUARD_MS) return;
    go('start');
  }

  /* ---------- nối nút và khởi động ---------- */
  $('start-frames').addEventListener('click', (e) => {
    const b = e.target.closest('.fopt');
    if (!b || S.busy) return;
    S.group = b.dataset.key;
    renderChoice();
  });
  $('start-colors').addEventListener('click', (e) => {
    const b = e.target.closest('.color');
    if (!b || S.busy) return;
    S.mau = b.dataset.mau;
    renderChoice();
    const again = $('start-colors').querySelector('[data-mau="' + S.mau + '"]');
    if (again) again.focus({ preventScroll: true });
  });
  $('start-go').addEventListener('click', startSession);
  $('shoot-retry').addEventListener('click', retryShot);
  $('shoot-cancel').addEventListener('click', () => go('start'));
  $('shoot-quit').addEventListener('click', () => go('start'));
  $('pick-board').addEventListener('click', touchSlot);
  $('pick-spares').addEventListener('click', touchSpare);
  $('pick-go').addEventListener('click', compose);
  $('pick-again').addEventListener('click', startSession);
  $('collect-done').addEventListener('click', finishTurn);
  $('idle-stay').addEventListener('click', () => { $('idle').hidden = true; });

  window.addEventListener('resize', () => {
    if (S.screen === 'start') fitFrames();
    if (S.screen === 'shoot') aim(taken() % S.frame.slots, true);
    if (S.screen === 'pick') fitBoard($('pick-board'), S.frame);
  });

  if (host) host.ready({ say, go, shootError, el });
  go('start');
})();
