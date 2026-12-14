/* Màn kiosk trên laptop: chờ → chọn khung → chụp → xếp ảnh → nhận ảnh (spec §4, §7). */
(function () {
  'use strict';
  var PB = window.PB = window.PB || {};
  var st = PB.store, sc = PB.scene, S = st.S;
  var root = null;
  var K = { screen: 'start', frameId: null, cast: null, shots: [], urls: [], picks: [], idx: 0, total: 0, phase: '', count: 0, frozen: null, timer: null, raf: 0, order: null, idleAt: 0, busy: false, samples: [], thumbs: {}, src: null };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { var d = new Date(); return st.pad(d.getDate()) + '/' + st.pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function frame() { return sc.frameById(K.frameId); }
  function shotsFor(f) { return f.slots.length + S.settings.extra; }
  function beep(f, d) { if (PB.ui) PB.ui.beep(f, d); }

  function go(screen) {
    clearTimeout(K.timer); clearInterval(K.timer);
    if (screen !== 'shoot') stopLive();
    K.screen = screen;
    K.idleAt = screen === 'collect' ? Date.now() + 120e3 : 0;
    render();
    st.emit('kiosk');
  }

  function render() {
    if (!root) return;
    var h = '';
    if (K.screen === 'start') {
      h = '<div class="k-screen k-start"><div>' +
        '<p class="k-event">' + esc(S.settings.event) + '</p>' +
        '<p class="k-price">' + st.money(S.settings.priceDigital) + ' một lượt chụp, in thêm ' + st.money(S.settings.pricePrint) + '/tấm</p>' +
        '<button class="k-btn pri" data-k="begin">Bắt đầu</button>' +
        '<p class="k-small">Mỗi lượt khoảng 2 phút. Ảnh gửi qua email, ảnh in hẹn giờ lấy.</p></div>' +
        '<div class="k-samples">' + K.samples.map(function (u) { return '<img src="' + u + '" alt="Ảnh mẫu">'; }).join('') + '</div></div>';
    } else if (K.screen === 'frame') {
      var f0 = frame();
      h = '<div class="k-screen k-frame"><div><h2 class="k-h">Chọn khung</h2><p class="k-small" style="margin:4px 0 0">Mỗi khung ghi số ô và số tấm sẽ chụp.</p></div><div class="k-frames">' +
        sc.FRAMES.map(function (f) {
          return '<button class="k-fcard" data-k="frame" data-id="' + f.id + '" aria-pressed="' + (f.id === K.frameId) + '">' +
            '<div class="pic">' + (K.thumbs[f.id] ? '<img src="' + K.thumbs[f.id] + '" alt="">' : '') + '</div>' +
            '<div><b>' + f.name + '</b><span>' + f.slots.length + ' ô · chụp ' + shotsFor(f) + ' tấm</span></div></button>';
        }).join('') + '</div>' +
        '<div class="k-bar"><button class="k-btn plain" data-k="home">Quay lại</button>' +
        '<button class="k-btn pri" data-k="shoot"' + (f0 ? '' : ' disabled') + '>' + (f0 ? 'Chụp ' + shotsFor(f0) + ' tấm' : 'Chọn một khung') + '</button></div></div>';
    } else if (K.screen === 'shoot') {
      h = '<div class="k-screen k-shoot"><div class="k-live"><canvas id="k-cv" width="720" height="480" aria-label="Live view"></canvas>' +
        '<div class="k-count hidden" id="k-count"></div><div class="k-smile hidden" id="k-smile">Cười lên!</div></div>' +
        '<div class="k-side" id="k-side"></div></div>';
    } else if (K.screen === 'pick') {
      h = '<div class="k-screen k-pick"><div class="k-board" id="k-board"></div><div class="k-pickside">' +
        '<div><h2 class="k-h" style="font-size:40px">Chạm ảnh để xếp vào khung</h2><p class="k-small" style="margin:4px 0 0">Chạm vào ô trong khung để bỏ ảnh ra.</p></div>' +
        '<div class="k-shots" id="k-shots"></div>' +
        '<div class="k-bar"><button class="k-btn plain" data-k="reorder">Xếp lại</button><button class="k-btn pri" data-k="compose" id="k-compose"></button></div></div></div>';
    } else if (K.screen === 'collect') {
      h = collectHtml();
    }
    root.innerHTML = h;
    if (K.screen === 'shoot') { renderSide(); overlay(); startLive(); }
    if (K.screen === 'pick') renderPick();
  }

  function collectHtml() {
    var o = K.order;
    var chip = o.state === 'paid' ? 'ok' : o.state === 'verifying' ? 'wait' : o.state === 'cancelled' ? 'warn' : '';
    var qr = QR.svg('Bản demo: mã đơn ' + o.code + '. Bản thật mở trang đơn trên điện thoại khách.', { ecl: 'M', border: 2 });
    return '<div class="k-screen k-collect"><div class="photo">' + (o.full ? '<img src="' + o.full + '" alt="Ảnh ghép ' + o.code + '">' : '') + '</div><div>' +
      '<h2 class="k-h">Quét để nhận ảnh</h2>' +
      '<div class="k-qrrow"><div class="k-qr">' + qr + '</div><div><div class="k-code">' + o.code + '</div>' +
      '<p style="margin:8px 0 12px">' + st.money(S.settings.priceDigital) + ', trả trên điện thoại hoặc ở quầy</p>' +
      '<span class="chip ' + chip + '" style="font-size:20px;padding:4px 14px">' + st.CUSTOMER[o.state] + '</span></div></div>' +
      '<div class="k-actions"><button class="k-btn pri" data-k="done">Xong, lượt tiếp theo</button></div>' +
      '<div class="k-demo"><button class="k-btn dark" data-k="open-phone" style="font-size:24px;min-height:64px;padding:0 28px">Mở trên điện thoại</button>' +
      '<span class="k-small">Bản demo: bấm thay cho việc khách quét mã.<br><span id="k-idle"></span></span></div></div></div>';
  }

  function renderSide() {
    var el = document.getElementById('k-side');
    if (!el) return;
    var shown = Math.min(K.idx + 1, K.total), cells = '';
    for (var i = 0; i < K.total; i++) cells += '<div class="' + (K.urls[i] ? 'on' : '') + '">' + (K.urls[i] ? '<img src="' + K.urls[i] + '" alt="">' : '') + '</div>';
    el.innerHTML = '<div class="k-small">' + esc(frame().name) + '</div><div class="k-of">Tấm ' + shown + ' / ' + K.total + '</div>' +
      '<div class="k-thumbs">' + cells + '</div><div class="k-small">' + (K.src ? 'Nguồn: ảnh của bạn' : 'Nguồn: máy ảnh giả lập') + '</div>';
  }

  function overlay() {
    var c = document.getElementById('k-count'), s = document.getElementById('k-smile');
    if (!c) return;
    c.classList.toggle('hidden', K.phase !== 'count');
    c.textContent = K.count;
    s.classList.toggle('hidden', K.phase !== 'smile');
  }

  function startLive() {
    if (K.raf) return;
    var last = 0, t0 = performance.now();
    function loop(now) {
      K.raf = requestAnimationFrame(loop);
      if (now - last < 83) return;              // khoảng 12 khung/giây như live view thật
      last = now;
      var cv = document.getElementById('k-cv');
      if (!cv) return;
      if (K.frozen) cv.getContext('2d').drawImage(K.frozen, 0, 0, cv.width, cv.height);
      else sc.live(cv, K.cast, K.idx, (now - t0) / 1000, K.src);
    }
    K.raf = requestAnimationFrame(loop);
  }
  function stopLive() { cancelAnimationFrame(K.raf); K.raf = 0; }

  function beginShoot() {
    if (PB.ui) PB.ui.unlockAudio();
    K.cast = sc.makeCast(Math.floor(Math.random() * 1e6));
    K.shots = []; K.urls = []; K.idx = 0; K.total = shotsFor(frame()); K.frozen = null;
    go('shoot');
    countdown();
  }

  function countdown() {
    if (K.idx >= K.total) { K.picks = []; go('pick'); return; }
    K.phase = 'count'; K.count = S.settings.countdown; overlay(); renderSide(); beep(660, 0.12);
    K.timer = setInterval(function () {
      K.count--;
      if (K.count > 0) { overlay(); beep(660, 0.12); return; }
      clearInterval(K.timer);
      K.phase = 'smile'; overlay(); beep(990, 0.25);
      K.timer = setTimeout(capture, 600);
    }, 1000);
  }

  function capture() {
    var i = K.idx, c = sc.shot(K.cast, i, K.src);
    K.shots[i] = c; K.frozen = c; K.phase = 'review'; overlay();
    sc.toURL(sc.scaleTo(c, 360), 'image/jpeg', 0.8).then(function (u) { K.urls[i] = u; renderSide(); });
    K.timer = setTimeout(function () { K.frozen = null; K.idx++; countdown(); }, 1500);
  }

  function renderPick() {
    var f = frame(), board = document.getElementById('k-board'), list = document.getElementById('k-shots');
    var imgs = K.picks.map(function (i) { return K.shots[i]; });
    var cv = sc.compose(f, imgs, S.settings.event, today(), 0.7);
    board.innerHTML = '<div class="wrap" id="k-wrap"></div>';
    var wrap = document.getElementById('k-wrap');
    wrap.style.aspectRatio = f.w + ' / ' + f.h;
    wrap.appendChild(cv);
    f.slots.forEach(function (sl, n) {
      var b = document.createElement('button');
      b.className = 'hit' + (K.picks[n] == null ? (n === K.picks.length ? ' next' : ' empty') : '');
      b.dataset.k = 'slot'; b.dataset.i = n;
      b.setAttribute('aria-label', K.picks[n] == null ? 'Ô ' + (n + 1) + ' còn trống' : 'Bỏ ảnh khỏi ô ' + (n + 1));
      b.style.cssText = 'left:' + sl[0] / f.w * 100 + '%;top:' + sl[1] / f.h * 100 + '%;width:' + sl[2] / f.w * 100 + '%;height:' + sl[3] / f.h * 100 + '%';
      wrap.appendChild(b);
    });
    list.innerHTML = K.urls.map(function (u, i) {
      var at = K.picks.indexOf(i);
      return '<button class="k-shot' + (at >= 0 ? ' used' : '') + '" data-k="pick" data-i="' + i + '" aria-label="Ảnh ' + (i + 1) + '"><img src="' + u + '" alt="">' + (at >= 0 ? '<i>' + (at + 1) + '</i>' : '') + '</button>';
    }).join('');
    var btn = document.getElementById('k-compose'), full = K.picks.length === f.slots.length;
    btn.disabled = !full || K.busy;
    btn.textContent = K.busy ? 'Đang ghép…' : full ? 'Ghép ảnh' : 'Còn ' + (f.slots.length - K.picks.length) + ' ô trống';
  }

  function composeOrder() {
    var f = frame();
    if (K.busy || K.picks.length !== f.slots.length) return;
    K.busy = true; renderPick();
    var full = sc.compose(f, K.picks.map(function (i) { return K.shots[i]; }), S.settings.event, today(), 2);
    var o = st.newOrder({ frameId: f.id, full: null, preview: null, thumb: null });
    Promise.all([sc.toURL(full, 'image/jpeg', 0.92), sc.toURL(sc.watermark(full, o.code), 'image/jpeg', 0.85), sc.toURL(sc.scaleTo(full, 220), 'image/jpeg', 0.8)])
      .then(function (u) {
        o.full = u[0]; o.preview = u[1]; o.thumb = u[2];
        K.busy = false; K.order = o; K.shots = [];
        go('collect');
        st.emit('order');
      });
  }

  function onClick(e) {
    var b = e.target.closest('[data-k]');
    if (!b || b.disabled) return;
    var k = b.dataset.k;
    if (K.screen === 'collect') K.idleAt = Date.now() + 120e3;
    if (k === 'begin') { K.frameId = null; go('frame'); }
    else if (k === 'home') go('start');
    else if (k === 'frame') { K.frameId = b.dataset.id; render(); st.emit('kiosk'); }
    else if (k === 'shoot' && frame()) beginShoot();
    else if (k === 'pick') {
      var i = +b.dataset.i, at = K.picks.indexOf(i);
      if (at >= 0) K.picks.splice(at, 1);
      else if (K.picks.length < frame().slots.length) K.picks.push(i);
      renderPick(); st.emit('kiosk');
    } else if (k === 'slot') {
      var n = +b.dataset.i;
      if (K.picks[n] != null) { K.picks.splice(n, 1); renderPick(); st.emit('kiosk'); }
    } else if (k === 'reorder') { K.picks = []; renderPick(); st.emit('kiosk'); }
    else if (k === 'compose') composeOrder();
    else if (k === 'done') go('start');
    else if (k === 'open-phone' && PB.phone) PB.phone.openOrder(K.order);
  }

  // Gọi mỗi giây từ app.js: đếm giờ tự về màn chờ.
  function tick() {
    if (K.screen !== 'collect') return;
    var left = Math.ceil((K.idleAt - Date.now()) / 1000), el = document.getElementById('k-idle');
    if (left <= 0) { go('start'); return; }
    if (el) el.textContent = 'Không ai bấm thì ' + left + ' giây nữa tự về màn chờ.';
  }

  st.on(function (what) {
    if (K.screen === 'collect' && K.order && what !== 'kiosk') { render(); tick(); }
    if (what === 'reset') { K.order = null; go('start'); }
    if (what === 'settings' && (K.screen === 'start' || K.screen === 'frame')) render();
  });

  PB.kiosk = {
    K: K,
    mount: function (el) { root = el; root.addEventListener('click', onClick); render(); },
    render: render, tick: tick,
    showOrder: function (o) { K.order = o; go('collect'); },
    setSamples: function (u) { K.samples = u; if (K.screen === 'start') render(); },
    setThumbs: function (t) { K.thumbs = t; if (K.screen === 'frame') render(); },
    setSource: function (arr) { K.src = arr && arr.length ? arr : null; if (K.screen === 'shoot') renderSide(); st.emit('kiosk'); }
  };
})();
