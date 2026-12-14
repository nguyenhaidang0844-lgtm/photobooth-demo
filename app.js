/* Khởi động bản demo: hộp thoại, thông báo, âm thanh, co màn kiosk, bảng điều khiển booth, dòng "Tiếp theo". */
(function () {
  'use strict';
  var PB = window.PB = window.PB || {};
  var st = PB.store, S = st.S, sc = PB.scene;
  var layer = document.getElementById('layer'), toasts = document.getElementById('toasts');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- hộp thoại tự dựng (sandbox chặn alert/confirm/prompt) ---------- */
  function dialog(o) {
    return new Promise(function (resolve) {
      var back = document.createElement('div'), prev = document.activeElement;
      back.className = 'dlg-back';
      back.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlg-t"><h3 id="dlg-t">' + esc(o.title) + '</h3>' +
        (o.body ? '<p>' + esc(o.body) + '</p>' : '') +
        (o.input ? '<label class="field"><span>' + esc(o.input.label) + '</span><input id="dlg-in" value="' + esc(o.input.value || '') + '"></label>' : '') +
        '<div class="row">' + o.actions.map(function (a, i) { return '<button class="btn ' + (a.cls || '') + '" data-i="' + i + '">' + esc(a.label) + '</button>'; }).join('') + '</div></div>';
      function close(v) {
        var inp = back.querySelector('#dlg-in');
        back.remove();
        document.removeEventListener('keydown', key);
        if (prev && prev.focus) prev.focus();
        resolve({ value: v, text: inp ? inp.value.trim() : '' });
      }
      function key(e) { if (e.key === 'Escape') close('close'); }
      back.addEventListener('click', function (e) {
        if (e.target === back) return close('close');
        var b = e.target.closest('[data-i]');
        if (b) close(o.actions[+b.dataset.i].value);
      });
      document.addEventListener('keydown', key);
      layer.appendChild(back);
      var f = back.querySelector('#dlg-in') || back.querySelector('.btn.pri, .btn.dark') || back.querySelector('.btn');
      if (f) f.focus();
    });
  }

  function viewer(o) {
    var back = document.createElement('div');
    back.className = 'dlg-back';
    back.innerHTML = '<div class="viewer" role="dialog" aria-modal="true" aria-label="' + esc(o.title) + '"><div class="row"><b>' + esc(o.title) + '</b><button class="btn sm" data-close>Đóng</button></div>' +
      (o.src ? '<img src="' + o.src + '" alt="' + esc(o.title) + '">' : o.html || '') + (o.note ? '<p class="hint" style="margin:0">' + esc(o.note) + '</p>' : '') + '</div>';
    function close() { back.remove(); document.removeEventListener('keydown', key); }
    function key(e) { if (e.key === 'Escape') close(); }
    back.addEventListener('click', function (e) { if (e.target === back || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', key);
    layer.appendChild(back);
    back.querySelector('[data-close]').focus();
  }

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    toasts.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }

  /* ---------- âm thanh: chỉ mở được từ một cú bấm ---------- */
  var actx = null;
  function unlockAudio() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { actx = null; }
  }
  function beep(freq, dur) {
    if (!actx || actx.state !== 'running') return;
    try {
      var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.frequency.value = freq; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* không có âm thanh thì thôi */ }
  }

  PB.ui = { dialog: dialog, viewer: viewer, toast: toast, beep: beep, unlockAudio: unlockAudio, esc: esc };

  /* ---------- co màn kiosk theo khung laptop ---------- */
  var wrap = document.getElementById('kiosk-wrap'), kiosk = document.getElementById('kiosk');
  function fit() {
    var w = wrap.clientWidth, tall = w < 560, lw = tall ? 720 : 1280, lh = tall ? 1040 : 720, k = w / lw;
    kiosk.classList.toggle('tall', tall);
    kiosk.style.width = lw + 'px'; kiosk.style.height = lh + 'px';
    kiosk.style.transform = 'scale(' + k + ')';
    wrap.style.height = Math.round(lh * k) + 'px';
  }
  if (window.ResizeObserver) new ResizeObserver(fit).observe(wrap); else window.addEventListener('resize', fit);
  fit();

  /* ---------- bảng điều khiển booth ---------- */
  var panel = document.getElementById('panel');
  function renderPanel() {
    var src = PB.kiosk.K.src, recent = S.orders.slice(0, 10);
    var staff = function (o) {
      var c = o.state === 'paid' ? 'ok' : o.state === 'verifying' ? 'wait' : o.state === 'cancelled' ? 'warn' : '';
      return '<span class="chip ' + c + '">' + st.STAFF[o.state] + (o.print ? ' · ' + st.PRINT_STAFF[o.print] : '') + '</span>';
    };
    panel.innerHTML = '<h2>Bảng điều khiển booth</h2><p class="lead">Chỉ mở trên laptop (127.0.0.1:8080/booth). Khách không thấy màn này.</p>' +
      '<div class="b-grid">' +
      '<div class="b-box"><h3>Máy ảnh</h3><div><b>' + (src ? 'Ảnh của bạn (' + src.length + ' ảnh)' : 'Máy ảnh giả lập') + '</b></div>' +
      '<p class="hint" style="margin:0;color:var(--stage-muted)">Bản thật: Canon qua digiCamControl.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><label class="btn sm"><input type="file" accept="image/*" multiple class="hidden" data-b="files">Dùng ảnh của bạn</label>' +
      (src ? '<button class="btn sm" data-b="mock">Về máy giả lập</button>' : '') + '<button class="btn sm" data-b="test">Chụp thử</button></div></div>' +
      '<div class="b-box"><h3>Email hôm nay</h3><div class="big">' + st.sentToday() + ' / 450</div><p class="hint" style="margin:0;color:var(--stage-muted)">' + st.pending() + ' đang chờ · 0 lỗi</p></div>' +
      '<div class="b-box"><h3>Tunnel</h3><div style="font-size:15px;overflow-wrap:anywhere"><b>ngay-hoi.trycloudflare.com</b></div><p class="hint" style="margin:0;color:var(--stage-muted)">Nhân viên quét QR admin để mở trang thu ngân.</p>' +
      '<button class="btn sm" data-b="admin-qr">QR mở admin</button></div></div>' +
      '<table class="b-table"><thead><tr><th>Mã đơn</th><th class="hide-s">Lúc</th><th>Trạng thái</th><th></th></tr></thead><tbody>' +
      (recent.length ? recent.map(function (o) {
        return '<tr><td class="cond">' + o.code + '</td><td class="hide-s">' + st.hm(o.createdAt) + '</td><td>' + staff(o) + '</td>' +
          '<td><div class="acts"><button class="btn sm" data-b="reqr" data-code="' + o.code + '">Hiện lại QR</button><button class="btn sm" data-b="phone" data-code="' + o.code + '">Mở trên điện thoại</button></div></td></tr>';
      }).join('') : '<tr><td colspan="4" style="color:var(--stage-muted)">Chưa có đơn nào.</td></tr>') +
      '</tbody></table><div class="b-foot"><span class="hint" style="color:var(--stage-muted)">10 đơn gần nhất. Tải lại trang cũng xoá sạch dữ liệu demo.</span>' +
      '<button class="btn sm" data-b="reset">Làm lại từ đầu</button></div>';
  }

  panel.addEventListener('click', function (e) {
    var b = e.target.closest('[data-b]');
    if (!b || b.tagName === 'INPUT') return;
    var k = b.dataset.b, o = b.dataset.code ? st.byCode(b.dataset.code) : null;
    if (k === 'reqr') { PB.kiosk.showOrder(o); document.getElementById('kiosk-wrap').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (k === 'phone') PB.phone.openOrder(o);
    else if (k === 'mock') { PB.kiosk.setSource(null); renderPanel(); }
    else if (k === 'test') {
      var c = sc.shot(sc.makeCast(Math.floor(Math.random() * 1e6)), 0, PB.kiosk.K.src);
      sc.toURL(c, 'image/jpeg', 0.85).then(function (u) { viewer({ title: 'Chụp thử', src: u, note: 'Bản thật chụp một tấm bằng máy ảnh rồi hiện ở đây để chỉnh nét và sáng.' }); });
    } else if (k === 'admin-qr') {
      viewer({ title: 'QR mở trang thu ngân', html: '<div style="width:260px;margin:0 auto">' + QR.svg('Ban demo: QR mo trang admin. Ban that: https://<tunnel>/admin', { border: 2 }) + '</div>', note: 'Bản thật vẫn hỏi mật khẩu admin sau khi quét.' });
    } else if (k === 'reset') {
      dialog({ title: 'Làm lại từ đầu?', body: 'Xoá hết đơn và email của bản demo.', actions: [{ label: 'Thôi', value: 'no' }, { label: 'Xoá hết', value: 'yes', cls: 'dark' }] })
        .then(function (r) { if (r.value === 'yes') { st.reset(); toast('Đã xoá dữ liệu demo.'); } });
    }
  });
  panel.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.b !== 'files' || !t.files.length) return;
    var files = Array.prototype.slice.call(t.files, 0, 12).filter(function (f) { return /^image\//.test(f.type); });
    Promise.all(files.map(function (f) { return sc.fromFile(f, 1600).catch(function () { return null; }); })).then(function (list) {
      list = list.filter(Boolean);
      if (!list.length) { toast('Không mở được ảnh nào.'); return; }
      PB.kiosk.setSource(list); renderPanel();
      toast('Booth sẽ dùng ' + list.length + ' ảnh của bạn thay cho máy giả lập.');
    });
  });

  /* ---------- dòng "Tiếp theo" ---------- */
  var hintEl = document.getElementById('hint');
  function hint() {
    var K = PB.kiosk.K, P = PB.phone.P, o = S.orders[0], txt;
    var verifying = S.orders.filter(function (x) { return x.state === 'verifying'; })[0];
    var queued = S.orders.filter(function (x) { return x.print === 'queued'; })[0];
    var printed = S.orders.filter(function (x) { return x.print === 'printed'; })[0];
    var pendingMail = S.emails.filter(function (m) { return m.status === 'pending'; })[0];
    var unread = S.emails.filter(function (m) { return m.status === 'sent' && !m.read; })[0];
    if (K.screen === 'frame') txt = K.frameId ? 'bấm nút chụp, máy đếm ngược rồi tự chụp từng tấm.' : 'chọn một khung trên màn booth.';
    else if (K.screen === 'shoot') txt = 'đứng yên chờ máy chụp đủ ' + K.total + ' tấm.';
    else if (K.screen === 'pick') txt = 'chạm ảnh để xếp vào khung, đủ ô thì bấm "Ghép ảnh".';
    else if (!o) txt = 'bấm "Bắt đầu" trên màn booth.';
    else if (verifying) txt = P.tab === 'thungan' ? 'bấm "Đã nhận tiền" cho ' + verifying.code + '. Muốn thử nhánh khác thì mở menu ⋯.' : 'chuyển sang tab Thu ngân để xác nhận tiền cho ' + verifying.code + '.';
    else if (pendingMail) txt = 'email ảnh gốc đi sau 60 giây. Trong lúc đó có thể bấm "Hoàn tác" ở tab Thu ngân, hoặc vào Hộp thư bấm "Gửi ngay".';
    else if (unread) txt = 'mở tab Hộp thư xem email khách nhận.';
    else if (queued) txt = 'tab Thu ngân → In ảnh → bấm "Đã in" cho ' + queued.code + ', khách sẽ nhận email báo.';
    else if (printed) txt = 'khách tới lấy thì bấm "Đã giao" cho ' + printed.code + '.';
    else if (o.state === 'awaiting_payment' && P.code !== o.code) txt = 'trên màn booth bấm "Mở trên điện thoại" (thay cho việc quét QR).';
    else if (o.state === 'awaiting_payment' && !o.checkedOut) txt = 'trên điện thoại khách: chọn số ảnh in, nhập email, bấm "Tiếp tục". Thử gõ @gmial.com xem.';
    else if (o.state === 'awaiting_payment') txt = 'bấm "Tôi đã chuyển khoản" hoặc "Trả tiền mặt tại quầy".';
    else txt = 'xong một vòng. Chụp lượt mới, hoặc thử "Chưa thấy tiền", "Huỷ đơn", đổi giá trong Cài đặt.';
    hintEl.textContent = txt;
  }

  /* ---------- nối mọi thứ ---------- */
  var lastVerifying = 0;
  st.on(function (what) {
    if (what !== 'phone') renderPanel();
    hint();
    var n = S.orders.filter(function (o) { return o.state === 'verifying'; }).length;
    if (S.sound && n > lastVerifying) { beep(880, 0.12); setTimeout(function () { beep(1175, 0.18); }, 140); }
    lastVerifying = n;
  });

  var clock = document.getElementById('clock');
  setInterval(function () {
    st.tick();
    PB.kiosk.tick();
    PB.phone.tick();
    clock.textContent = st.hm(Date.now());
  }, 1000);
  clock.textContent = st.hm(Date.now());

  PB.kiosk.mount(kiosk);
  PB.phone.mount(document.getElementById('phone-col'), document.getElementById('pscreen'), document.getElementById('addr'));
  renderPanel();
  hint();

  // Ảnh mẫu và hình khung vẽ bằng font thật, nên đợi font tải xong (tối đa 3 giây).
  var fonts = document.fonts ? Promise.race([
    Promise.all([document.fonts.load('800 40px "Lexend"'), document.fonts.load('600 20px "Lexend"')]),
    new Promise(function (r) { setTimeout(r, 3000); })
  ]) : Promise.resolve();
  fonts.then(function () {
    var d = new Date(), date = st.pad(d.getDate()) + '/' + st.pad(d.getMonth() + 1) + '/' + d.getFullYear(), thumbs = {};
    sc.samples(S.settings.event, date).then(PB.kiosk.setSamples);
    Promise.all(sc.FRAMES.map(function (f) { return sc.toURL(sc.frameThumb(f, S.settings.event, date), 'image/jpeg', 0.85).then(function (u) { thumbs[f.id] = u; }); }))
      .then(function () { PB.kiosk.setThumbs(thumbs); });
  });
})();
