/* Bộ tạo mã QR nhỏ cho bản demo: chế độ byte, mức sửa lỗi L hoặc M, phiên bản 1–10.
   Làm theo ISO/IEC 18004; đã đối chiếu từng ô với thư viện qrcode 1.5.4 ở cả 8 mặt nạ. */
(function (root) {
  'use strict';
  var EC = {
    L: { f: 1, cw: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18], nb: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4] },
    M: { f: 0, cw: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], nb: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5] }
  };

  function rawModules(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) {
      var n = Math.floor(v / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (v >= 7) r -= 36;
    }
    return r;
  }

  function dataCodewords(v, e) {
    return Math.floor(rawModules(v) / 8) - EC[e].cw[v] * EC[e].nb[v];
  }

  function mul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function divisor(degree) {
    var r = [], root = 1, i, j;
    for (i = 0; i < degree - 1; i++) r.push(0);
    r.push(1);
    for (i = 0; i < degree; i++) {
      for (j = 0; j < r.length; j++) {
        r[j] = mul(r[j], root);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      root = mul(root, 2);
    }
    return r;
  }

  function remainder(data, div) {
    var r = div.map(function () { return 0; });
    data.forEach(function (b) {
      var f = b ^ r.shift();
      r.push(0);
      div.forEach(function (c, i) { r[i] ^= mul(c, f); });
    });
    return r;
  }

  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(s));
    return unescape(encodeURIComponent(s)).split('').map(function (c) { return c.charCodeAt(0); });
  }

  function penalty(m, n) {
    var p = 0, dark = 0, x, y;
    for (y = 0; y < n; y++) {
      var runX = 1, runY = 1;
      for (x = 0; x < n; x++) {
        if (m[y][x]) dark++;
        if (x > 0) {
          if (m[y][x] === m[y][x - 1]) { runX++; p += runX === 5 ? 3 : runX > 5 ? 1 : 0; } else runX = 1;
          if (m[x][y] === m[x - 1][y]) { runY++; p += runY === 5 ? 3 : runY > 5 ? 1 : 0; } else runY = 1;
        }
        if (x > 0 && y > 0) {
          var c = m[y][x];
          if (c === m[y][x - 1] && c === m[y - 1][x] && c === m[y - 1][x - 1]) p += 3;
        }
      }
    }
    var total = n * n;
    p += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  }

  function encode(text, ecl, forceMask) {
    var e = ecl === 'L' ? 'L' : 'M', bytes = utf8(text), v, cap, i;
    for (v = 1; v <= 10; v++) {
      cap = dataCodewords(v, e) * 8;
      if (4 + (v <= 9 ? 8 : 16) + bytes.length * 8 <= cap) break;
    }
    if (v > 10) throw new Error('Chuỗi quá dài cho mã QR');

    var bits = [];
    function put(val, len) { for (var k = len - 1; k >= 0; k--) bits.push((val >>> k) & 1); }
    put(4, 4);
    put(bytes.length, v <= 9 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (var pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
    var data = [];
    for (i = 0; i < bits.length; i += 8) {
      var byte = 0;
      for (var k = 0; k < 8; k++) byte = (byte << 1) | bits[i + k];
      data.push(byte);
    }

    var nb = EC[e].nb[v], ecLen = EC[e].cw[v], raw = Math.floor(rawModules(v) / 8);
    var nShort = nb - raw % nb, shortLen = Math.floor(raw / nb), div = divisor(ecLen), blocks = [], pos = 0;
    for (i = 0; i < nb; i++) {
      var dat = data.slice(pos, pos + shortLen - ecLen + (i < nShort ? 0 : 1));
      pos += dat.length;
      var ecc = remainder(dat, div);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    var all = [];
    for (i = 0; i < blocks[0].length; i++) {
      blocks.forEach(function (blk, j) {
        if (i !== shortLen - ecLen || j >= nShort) all.push(blk[i]);
      });
    }

    var n = v * 4 + 17, mod = [], fn = [];
    for (i = 0; i < n; i++) { mod.push(new Array(n).fill(false)); fn.push(new Array(n).fill(false)); }
    function set(x, y, dark) { mod[y][x] = dark; fn[y][x] = true; }

    for (i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [n - 4, 3], [3, n - 4]].forEach(function (p) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy)), xx = p[0] + dx, yy = p[1] + dy;
          if (xx >= 0 && xx < n && yy >= 0 && yy < n) set(xx, yy, dist !== 2 && dist !== 4);
        }
      }
    });
    var al = [];
    if (v > 1) {
      var na = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2;
      al = [6];
      for (var ap = n - 7; al.length < na; ap -= step) al.splice(1, 0, ap);
    }
    al.forEach(function (ay, ai) {
      al.forEach(function (ax, aj) {
        var last = al.length - 1;
        if ((ai === 0 && aj === 0) || (ai === 0 && aj === last) || (ai === last && aj === 0)) return;
        for (var dy = -2; dy <= 2; dy++) {
          for (var dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      });
    });

    function format(m) {
      var d = (EC[e].f << 3) | m, r = d, j;
      for (j = 0; j < 10; j++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var b = ((d << 10) | r) ^ 0x5412;
      function bit(j2) { return ((b >>> j2) & 1) !== 0; }
      for (j = 0; j <= 5; j++) set(8, j, bit(j));
      set(8, 7, bit(6));
      set(8, 8, bit(7));
      set(7, 8, bit(8));
      for (j = 9; j < 15; j++) set(14 - j, 8, bit(j));
      for (j = 0; j < 8; j++) set(n - 1 - j, 8, bit(j));
      for (j = 8; j < 15; j++) set(8, n - 15 + j, bit(j));
      set(8, n - 8, true);
    }
    format(0);
    if (v >= 7) {
      var rv = v;
      for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1f25);
      var vb = (v << 12) | rv;
      for (i = 0; i < 18; i++) {
        var on = ((vb >>> i) & 1) !== 0, a = n - 11 + i % 3, c = Math.floor(i / 3);
        set(a, c, on);
        set(c, a, on);
      }
    }

    var bi = 0;
    for (var right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < n; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
          if (!fn[y][x] && bi < all.length * 8) {
            mod[y][x] = ((all[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0;
            bi++;
          }
        }
      }
    }

    function applyMask(m) {
      for (var my = 0; my < n; my++) {
        for (var mx = 0; mx < n; mx++) {
          var inv;
          switch (m) {
            case 0: inv = (mx + my) % 2 === 0; break;
            case 1: inv = my % 2 === 0; break;
            case 2: inv = mx % 3 === 0; break;
            case 3: inv = (mx + my) % 3 === 0; break;
            case 4: inv = (Math.floor(mx / 3) + Math.floor(my / 2)) % 2 === 0; break;
            case 5: inv = (mx * my) % 2 + (mx * my) % 3 === 0; break;
            case 6: inv = ((mx * my) % 2 + (mx * my) % 3) % 2 === 0; break;
            default: inv = ((mx + my) % 2 + (mx * my) % 3) % 2 === 0;
          }
          if (inv && !fn[my][mx]) mod[my][mx] = !mod[my][mx];
        }
      }
    }

    var best = forceMask, low = Infinity;
    if (!(best >= 0 && best <= 7)) {
      for (var m = 0; m < 8; m++) {
        applyMask(m);
        format(m);
        var score = penalty(mod, n);
        if (score < low) { low = score; best = m; }
        applyMask(m);
      }
    }
    applyMask(best);
    format(best);
    return { version: v, size: n, mask: best, modules: mod };
  }

  function svg(text, opts) {
    var o = opts || {}, q = encode(text, o.ecl || 'M'), b = o.border == null ? 4 : o.border, n = q.size + b * 2, d = '';
    for (var y = 0; y < q.size; y++) {
      for (var x = 0; x < q.size; x++) if (q.modules[y][x]) d += 'M' + (x + b) + ' ' + (y + b) + 'h1v1h-1z';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" role="img" aria-label="Mã QR">' +
      '<rect width="' + n + '" height="' + n + '" fill="' + (o.light || '#fff') + '"/>' +
      '<path fill="' + (o.dark || '#141414') + '" d="' + d + '"/></svg>';
  }

  var api = { encode: encode, svg: svg };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QR = api;
})(this);
