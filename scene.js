/* Phần vẽ: cảnh giả lập thay cho máy ảnh, khung ảnh, ảnh ghép và watermark xem trước. */
(function () {
  'use strict';
  var PB = window.PB = window.PB || {};

  function rng(seed) {
    var s = Math.abs(Math.floor(seed)) % 2147483647 || 1;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }
  function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); ctx.fill(); }
  function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

  var BACKDROPS = ['#2f6f73', '#b9503c', '#5b4a8a', '#3d5a80', '#6f7d32', '#8a3b5c'];
  var SKIN = ['#f1c7a5', '#e0ac85', '#c68863', '#a86b4a', '#f5d3b8'];
  var HAIR = ['#1b1b1b', '#2e1f17', '#4a2f1f', '#5a3a22', '#141414'];
  var SHIRT = ['#f2f2f2', '#141414', '#ffc400', '#2b4a7a', '#c0392b', '#e8e1d0', '#3f7d5a'];
  var STYLES = ['short', 'bob', 'long', 'bun', 'curly'];
  var PROPS = [null, null, 'glasses', 'hat', 'ears'];

  function makeCast(seed) {
    var r = rng(seed), n = r() < 0.5 ? 2 : 3, people = [];
    for (var i = 0; i < n; i++) {
      people.push({ skin: pick(r, SKIN), hair: pick(r, HAIR), shirt: pick(r, SHIRT), style: pick(r, STYLES), h: 0.9 + r() * 0.2, phase: r() * 6.28 });
    }
    return { bg: pick(r, BACKDROPS), people: people, seed: seed };
  }

  function makePose(cast, idx) {
    var r = rng(cast.seed * 7 + idx * 101 + 13);
    return cast.people.map(function () {
      return { dx: (r() - 0.5) * 0.07, dy: (r() - 0.5) * 0.05, tilt: (r() - 0.5) * 0.5, prop: pick(r, PROPS) };
    });
  }

  function drawPerson(ctx, x, y, u, p, q, f) {
    var k;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';                     // mảng bóng đổ lên phông
    rr(ctx, x - u * 1.45 + u * 0.35, y + u * 1.4, u * 2.9, u * 5, u * 0.9);
    circle(ctx, x + u * 0.35, y + u * 0.1, u * 0.95);
    ctx.fillStyle = p.shirt;
    rr(ctx, x - u * 1.45, y + u * 1.3, u * 2.9, u * 5, u * 0.9);
    ctx.fillStyle = p.skin;
    rr(ctx, x - u * 0.3, y + u * 0.6, u * 0.6, u * 0.9, u * 0.2);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(q.tilt * 0.45);
    ctx.fillStyle = p.hair;
    if (p.style === 'long') rr(ctx, -u * 1.0, -u * 0.95, u * 2.0, u * 2.5, u * 0.9);
    if (p.style === 'bob') rr(ctx, -u * 0.98, -u * 0.98, u * 1.96, u * 1.8, u * 0.8);
    if (p.style === 'bun') circle(ctx, 0, -u * 1.12, u * 0.42);
    if (p.style === 'curly') for (k = 0; k < 9; k++) { var a = Math.PI * (1.05 + k * 0.1); circle(ctx, Math.cos(a) * u * 0.82, Math.sin(a) * u * 0.9, u * 0.36); }
    ctx.fillStyle = p.skin;
    ctx.beginPath(); ctx.ellipse(0, 0, u * 0.82, u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.hair;
    ctx.beginPath(); ctx.ellipse(0, -u * 0.4, u * 0.86, u * 0.66, 0, Math.PI, Math.PI * 2); ctx.fill();
    if (p.style === 'short') { ctx.beginPath(); ctx.ellipse(-u * 0.2, -u * 0.42, u * 0.6, u * 0.3, -0.25, 0, Math.PI * 2); ctx.fill(); }

    ctx.fillStyle = 'rgba(214,92,92,0.25)';
    circle(ctx, -u * 0.47, u * 0.28, u * 0.14); circle(ctx, u * 0.47, u * 0.28, u * 0.14);
    ctx.fillStyle = '#141414'; ctx.strokeStyle = '#141414'; ctx.lineCap = 'round';
    [-1, 1].forEach(function (s) {
      if (f.blink) { ctx.lineWidth = u * 0.07; ctx.beginPath(); ctx.moveTo(s * u * 0.3 - u * 0.09, -u * 0.02); ctx.lineTo(s * u * 0.3 + u * 0.09, -u * 0.02); ctx.stroke(); }
      else { ctx.beginPath(); ctx.ellipse(s * u * 0.3, -u * 0.03, u * 0.075, u * 0.1, 0, 0, Math.PI * 2); ctx.fill(); }
    });
    if (f.smile) {
      ctx.fillStyle = '#6e2323';
      ctx.beginPath(); ctx.ellipse(0, u * 0.3, u * 0.3, u * 0.22, 0, 0, Math.PI); ctx.fill();
    } else {
      ctx.lineWidth = u * 0.06; ctx.beginPath(); ctx.arc(0, u * 0.2, u * 0.2, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke();
    }
    if (q.prop === 'glasses') {
      ctx.lineWidth = u * 0.06;
      [-1, 1].forEach(function (s) { ctx.beginPath(); ctx.arc(s * u * 0.3, -u * 0.03, u * 0.21, 0, Math.PI * 2); ctx.stroke(); });
      ctx.beginPath(); ctx.moveTo(-u * 0.09, -u * 0.05); ctx.lineTo(u * 0.09, -u * 0.05); ctx.stroke();
    } else if (q.prop === 'hat') {
      ctx.fillStyle = '#ffc400';
      ctx.beginPath(); ctx.moveTo(-u * 0.46, -u * 0.78); ctx.lineTo(u * 0.46, -u * 0.78); ctx.lineTo(u * 0.08, -u * 1.95); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#141414'; rr(ctx, -u * 0.3, -u * 1.25, u * 0.62, u * 0.12, u * 0.06);
      ctx.fillStyle = '#ffffff'; circle(ctx, u * 0.08, -u * 1.98, u * 0.16);
    } else if (q.prop === 'ears') {
      [-1, 1].forEach(function (s) {
        ctx.fillStyle = '#141414';
        ctx.beginPath(); ctx.moveTo(s * u * 0.8, -u * 0.5); ctx.lineTo(s * u * 0.5, -u * 1.3); ctx.lineTo(s * u * 0.12, -u * 0.82); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e98fa8';
        ctx.beginPath(); ctx.moveTo(s * u * 0.62, -u * 0.62); ctx.lineTo(s * u * 0.5, -u * 1.1); ctx.lineTo(s * u * 0.3, -u * 0.86); ctx.closePath(); ctx.fill();
      });
    }
    ctx.restore();
  }

  // o: { t: giây (live view: chớp mắt, đung đưa), mirror, smile }
  function drawScene(ctx, W, H, cast, pose, o) {
    o = o || {};
    ctx.save();
    if (o.mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.fillStyle = cast.bg; ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(W * 0.5, H * 0.35, H * 0.1, W * 0.5, H * 0.5, W * 0.75);
    g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var n = cast.people.length, live = o.t != null;
    cast.people.forEach(function (p, i) {
      var q = pose[i], t = o.t || 0;
      var sway = live ? Math.sin(t * 1.3 + p.phase) * 0.012 : 0;
      var blink = live && ((t + p.phase) % 3.2) < 0.15;
      var u = H * 0.105 * p.h;
      drawPerson(ctx, W * ((i + 1) / (n + 1) + q.dx + sway), H * (0.43 + q.dy) + (1.1 - p.h) * H * 0.25, u, p, q, { blink: blink, smile: o.smile });
    });
    ctx.restore();
  }

  function coverDraw(ctx, img, x, y, w, h) {
    var iw = img.width, ih = img.height, s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  }

  // Ảnh "chụp": máy giả lập hoặc ảnh người dùng chọn (src là mảng canvas).
  function shot(cast, idx, src) {
    var c = canvas(1200, 800), ctx = c.getContext('2d');
    if (src && src.length) coverDraw(ctx, src[idx % src.length], 0, 0, c.width, c.height);
    else drawScene(ctx, c.width, c.height, cast, makePose(cast, idx), { smile: true });
    return c;
  }

  function live(c, cast, idx, t, src) {
    var ctx = c.getContext('2d');
    if (src && src.length) {
      ctx.save(); ctx.translate(c.width, 0); ctx.scale(-1, 1);
      coverDraw(ctx, src[idx % src.length], 0, 0, c.width, c.height);
      ctx.restore();
      return;
    }
    drawScene(ctx, c.width, c.height, cast, makePose(cast, idx), { t: t, mirror: true, smile: false });
  }

  var FRAMES = [
    { id: 'doi', name: 'Khung đôi', w: 600, h: 900, bg: '#ffffff', fg: '#141414', slots: [[40, 40, 520, 330], [40, 400, 520, 330]] },
    { id: 'phim', name: 'Dải phim', w: 300, h: 900, bg: '#141414', fg: '#ffffff', film: true, slots: [0, 1, 2, 3].map(function (i) { return [20, 20 + i * 176, 260, 160]; }) },
    { id: 'vang', name: 'Vàng flash', w: 600, h: 900, bg: '#ffc400', fg: '#141414', slots: [[30, 30, 265, 330], [305, 30, 265, 330], [30, 370, 265, 330], [305, 370, 265, 330]] }
  ];
  function frameById(id) { return FRAMES.filter(function (f) { return f.id === id; })[0]; }

  function fitFont(ctx, text, maxW, size, weight, family) {
    for (; size > 16; size -= 2) {
      ctx.font = weight + ' ' + size + 'px ' + family;
      if (ctx.measureText(text).width <= maxW) break;
    }
    return size;
  }

  // Ảnh ghép. scale 2 cho bản thật (1200×1800), nhỏ hơn cho hình mẫu.
  function compose(frame, imgs, eventName, dateText, scale) {
    var s = scale || 2, c = canvas(frame.w * s, frame.h * s), ctx = c.getContext('2d');
    ctx.scale(s, s);
    ctx.fillStyle = frame.bg; ctx.fillRect(0, 0, frame.w, frame.h);
    if (frame.film) {
      ctx.fillStyle = '#3a3a3a';
      for (var y = 10; y < frame.h - 20; y += 24) { rr(ctx, 5, y, 8, 12, 2); rr(ctx, frame.w - 13, y, 8, 12, 2); }
    }
    frame.slots.forEach(function (sl, i) {
      if (imgs && imgs[i]) coverDraw(ctx, imgs[i], sl[0], sl[1], sl[2], sl[3]);
      else { ctx.fillStyle = frame.film ? '#2c2c2c' : 'rgba(20,20,20,0.1)'; ctx.fillRect(sl[0], sl[1], sl[2], sl[3]); }
    });
    var top = frame.slots.reduce(function (m, sl) { return Math.max(m, sl[1] + sl[3]); }, 0);
    var pad = frame.film ? 24 : 40, mid = top + (frame.h - top) / 2;
    ctx.fillStyle = frame.fg; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    var size = fitFont(ctx, eventName, frame.w - pad * 2, frame.film ? 52 : 76, '800', '"Lexend"');
    ctx.fillText(eventName, pad, mid + size * 0.12);
    ctx.font = '600 ' + (frame.film ? 15 : 20) + 'px "Lexend"';
    ctx.globalAlpha = 0.72; ctx.fillText(dateText, pad, mid + size * 0.12 + (frame.film ? 26 : 34)); ctx.globalAlpha = 1;
    return c;
  }

  function scaleTo(src, maxSide) {
    var k = Math.min(1, maxSide / Math.max(src.width, src.height));
    var c = canvas(src.width * k, src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function watermark(src, code) {
    var c = scaleTo(src, 1080), ctx = c.getContext('2d');
    var text = 'XEM TRƯỚC · ' + code, fs = Math.round(c.width / 13);
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(-Math.PI / 6);
    ctx.font = '800 ' + fs + 'px "Lexend"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(1, fs / 20);
    var gapX = ctx.measureText(text).width + fs * 1.5, gapY = fs * 3, row = 0;
    for (var y = -c.height; y <= c.height; y += gapY, row++) {
      for (var x = -c.width * 1.3; x <= c.width * 1.3; x += gapX) {
        var xo = x + (row % 2 ? gapX / 2 : 0);
        ctx.strokeStyle = 'rgba(20,20,20,0.2)'; ctx.strokeText(text, xo, y);
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillText(text, xo, y);
      }
    }
    ctx.restore();
    return c;
  }

  function toURL(c, type, q) {
    type = type || 'image/jpeg';
    return new Promise(function (res) {
      if (!c.toBlob) { res(c.toDataURL(type, q || 0.9)); return; }
      c.toBlob(function (b) { res(b ? URL.createObjectURL(b) : c.toDataURL(type, q || 0.9)); }, type, q || 0.9);
    });
  }

  function fromFile(file, maxSide) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { var c = scaleTo(img, maxSide || 1600); URL.revokeObjectURL(url); res(c); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Không đọc được ảnh')); };
      img.src = url;
    });
  }

  // Hình khung cho màn chọn khung, có sẵn ảnh minh hoạ trong ô.
  function frameThumb(frame, eventName, dateText) {
    var cast = makeCast(frame.id === 'doi' ? 11 : frame.id === 'phim' ? 23 : 37), imgs = [];
    for (var i = 0; i < frame.slots.length; i++) {
      var c = canvas(420, 280);
      drawScene(c.getContext('2d'), 420, 280, cast, makePose(cast, i), { smile: true });
      imgs.push(c);
    }
    return compose(frame, imgs, eventName, dateText, 0.7);
  }

  // Ảnh mẫu do BTC chọn cho màn chờ (không bao giờ là ảnh khách).
  function samples(eventName, dateText) {
    return Promise.all([[4, 'doi'], [9, 'phim'], [15, 'vang']].map(function (s) {
      var cast = makeCast(s[0]), frame = frameById(s[1]), imgs = [];
      for (var i = 0; i < frame.slots.length; i++) imgs.push(shot(cast, i));
      return toURL(compose(frame, imgs, eventName, dateText, 1), 'image/jpeg', 0.85);
    }));
  }

  PB.scene = {
    rng: rng, makeCast: makeCast, shot: shot, live: live, FRAMES: FRAMES, frameById: frameById,
    compose: compose, scaleTo: scaleTo, watermark: watermark, toURL: toURL, fromFile: fromFile,
    frameThumb: frameThumb, samples: samples, canvas: canvas
  };
})();
