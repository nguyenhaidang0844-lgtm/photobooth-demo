/* Điện thoại: trang đơn của khách, admin của thu ngân, hộp thư nhận email (spec §6, §7, §10). */
(function () {
  'use strict';
  var PB = window.PB = window.PB || {};
  var st = PB.store, S = st.S;
  var P = { tab: 'khach', code: null, admin: 'xuly', search: '', mail: null, draft: {}, err: '' };
  var screenEl, addrEl, colEl, lastView = '';
  var BANK = { name: 'Ngân hàng mẫu', acc: '0000 1234 5678', holder: 'BTC NGAY HOI' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function order() { return P.code ? st.byCode(P.code) : null; }
  function memo(o) { return o.code.replace(/-/g, ''); }
  function img(u, cls, alt) { return u ? '<img class="' + (cls || '') + '" src="' + u + '" alt="' + esc(alt || '') + '">' : '<div class="' + (cls || '') + '" style="aspect-ratio:2/3"></div>'; }
  function secsLeft(t) { return Math.max(0, Math.ceil((t - Date.now()) / 1000)); }
  function chip(o) {
    var c = o.state === 'paid' ? 'ok' : o.state === 'verifying' ? 'wait' : o.state === 'cancelled' ? 'warn' : '';
    return '<span class="chip ' + c + '">' + st.CUSTOMER[o.state] + '</span>';
  }
  function top(o) { return '<div class="p-top"><span class="p-code">' + o.code + '</span>' + chip(o) + '</div>'; }
  function openSlots() { return S.slots.filter(function (s) { return s.open; }); }
  function draft(o) {
    if (!P.draft[o.code]) P.draft[o.code] = { email: o.email || '', copies: o.copies || 0, slotId: o.slotId || (openSlots()[0] || {}).id || null };
    return P.draft[o.code];
  }
  function timeline(o) {
    return '<div class="p-sec"><b>Dòng thời gian</b><ul class="tl">' + o.events.slice().reverse().map(function (ev) {
      return '<li><time>' + st.hm(ev.at) + '</time>' + esc(st.eventLabel(ev)) + '</li>';
    }).join('') + '</ul></div>';
  }
  function printLine(o) {
    var s = st.slotById(o.slotId);
    return o.copies + ' tấm in · ' + (s ? st.slotLabel(s) : '');
  }

  /* ---------- khách ---------- */
  function customer() {
    var o = order();
    if (!o) return '<div class="empty"><b>Chưa mở đơn nào</b>Chụp một lượt trên booth, tới màn "Quét để nhận ảnh" thì bấm "Mở trên điện thoại".</div>';
    if (o.state === 'cancelled') {
      var why = o.events.filter(function (e) { return e.type === 'cancelled'; }).pop();
      return top(o) + '<p class="p-h">Đơn đã huỷ</p><p class="muted">' + esc(why && why.note ? 'Lý do: ' + why.note + '. ' : '') + 'Cần gì thì ra quầy hỏi bạn trực booth nhé.</p>' + timeline(o);
    }
    if (o.state === 'awaiting_payment' && !o.checkedOut) return step1(o);
    if (o.state === 'awaiting_payment') return step2(o);
    if (o.state === 'verifying') return waiting(o);
    return paid(o);
  }

  function step1(o) {
    var d = draft(o), slots = openSlots(), maxC = slots.length ? S.settings.maxCopies : 0;
    if (d.copies > maxC) d.copies = maxC;
    var fix = st.suggestEmail(d.email);
    return top(o) + '<p class="p-step">Bước 1/2 · Chọn cách nhận ảnh</p>' + img(o.preview, 'p-img', 'Ảnh xem trước') +
      '<p class="hint">Ảnh xem trước có chữ chìm. Trả tiền xong bạn nhận bản sạch qua email.</p>' +
      '<div class="p-sec"><div class="p-line"><span>Ảnh digital, gửi qua email</span><b>' + st.money(S.settings.priceDigital) + '</b></div>' +
      '<div class="p-line"><span>In thêm<br><span class="hint">' + st.money(S.settings.pricePrint) + '/tấm' + (maxC ? '' : ', hôm nay hết giờ nhận') + '</span></span>' +
      '<div class="stepper"><button data-act="copies" data-d="-1" aria-label="Bớt một tấm"' + (d.copies <= 0 ? ' disabled' : '') + '>−</button><output>' + d.copies + '</output>' +
      '<button data-act="copies" data-d="1" aria-label="Thêm một tấm"' + (d.copies >= maxC ? ' disabled' : '') + '>+</button></div></div></div>' +
      (d.copies > 0 ? '<label class="field p-sec"><span>Nhận ảnh in lúc</span><select data-f="slot">' + slots.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === d.slotId ? ' selected' : '') + '>' + esc(st.slotLabel(s)) + '</option>';
      }).join('') + '</select></label>' : '') +
      '<label class="field' + (d.copies > 0 ? '' : ' p-sec') + '"><span>Email nhận ảnh</span><input type="email" inputmode="email" autocomplete="email" data-f="email" placeholder="ten@gmail.com" value="' + esc(d.email) + '"></label>' +
      '<div id="p-fix">' + fixHtml(fix) + '</div>' +
      (P.err ? '<p class="warn-t" style="margin:-8px 0 16px;font-size:14px">' + esc(P.err) + '</p>' : '') +
      '<div class="p-line"><span>Tổng</span><span class="p-total">' + st.money(st.quote(d.copies)) + '</span></div>' +
      '<div class="p-stack"><button class="btn pri wide" data-act="checkout">Tiếp tục</button></div>';
  }
  function fixHtml(fix) {
    return fix ? '<p class="hint" style="margin:-8px 0 16px">Có phải <button class="btn sm plain" data-act="use-fix" data-v="' + esc(fix) + '" style="text-decoration:underline;padding:0 4px">' + esc(fix) + '</button>?</p>' : '';
  }

  function step2(o) {
    var qr = QR.svg('Ban demo: QR mau, khong chuyen tien duoc. Ban that: VietQR ' + st.money(o.price.total).replace('đ', 'd') + ', noi dung ' + memo(o), { ecl: 'M', border: 2 });
    return top(o) + '<p class="p-step">Bước 2/2 · Thanh toán</p>' +
      (o.rejectNote ? '<div class="p-note warn">Thu ngân chưa thấy tiền: ' + esc(o.rejectNote) + '. Kiểm tra lại rồi bấm "Tôi đã chuyển khoản" lần nữa, hoặc ra quầy.</div>' : '') +
      '<p class="p-h">Chuyển ' + st.money(o.price.total) + '</p>' +
      '<div style="display:flex;gap:16px;align-items:flex-end"><div class="p-qr">' + qr + '</div><button class="btn sm" data-act="save-qr">Lưu QR</button></div>' +
      '<p class="hint">QR của bản demo quét ra chữ, không chuyển được tiền. Bản thật là VietQR có sẵn số tiền và nội dung.</p>' +
      '<div class="p-copy"><span><small>Ngân hàng</small><b>' + BANK.name + '</b></span></div>' +
      '<div class="p-copy"><span><small>Số tài khoản (mẫu)</small><b>' + BANK.acc + '</b></span><button class="btn sm" data-act="copy" data-v="' + BANK.acc.replace(/ /g, '') + '">Copy</button></div>' +
      '<div class="p-copy"><span><small>Chủ tài khoản</small><b>' + BANK.holder + '</b></span></div>' +
      '<div class="p-copy"><span><small>Nội dung</small><b>' + memo(o) + '</b></span><button class="btn sm" data-act="copy" data-v="' + memo(o) + '">Copy</button></div>' +
      '<div class="p-sec"><div class="p-line"><span>Ảnh digital</span><span>' + st.money(o.price.digital) + '</span></div>' +
      (o.copies ? '<div class="p-line"><span>' + esc(printLine(o)) + '</span><span>' + st.money(o.copies * o.price.print) + '</span></div>' : '') +
      '<div class="p-line"><span>Email</span><span>' + esc(o.email) + '</span></div></div>' +
      '<div class="p-stack"><button class="btn pri wide" data-act="claim" data-m="transfer">Tôi đã chuyển khoản</button>' +
      '<button class="btn wide" data-act="claim" data-m="cash">Trả tiền mặt tại quầy</button>' +
      '<button class="btn plain wide" data-act="edit">Đổi email hoặc số ảnh in</button></div>';
  }

  function waiting(o) {
    var proof = o.method === 'transfer' ? (o.proof
      ? '<div class="p-sec"><b>Minh chứng đã gửi</b><img class="a-proof" src="' + o.proof + '" alt="Ảnh minh chứng"></div>'
      : '<div class="p-sec"><label class="btn wide"><input type="file" accept="image/jpeg,image/png,image/webp" data-act="proof" class="hidden">Gửi ảnh chụp màn hình chuyển khoản</label><p class="hint">Không bắt buộc. Tối đa 5 MB, JPG, PNG hoặc WEBP.</p></div>')
      : '<div class="p-note">Ra quầy, đọc mã <b>' + o.code + '</b> và trả ' + st.money(o.price ? o.price.total : S.settings.priceDigital) + '.</div>';
    return top(o) + '<p class="p-h">Thu ngân đang kiểm tra</p><p class="muted" style="margin:0">Trang này tự cập nhật, không cần tải lại.</p>' +
      '<div class="p-sec"><div class="p-line"><span>' + (o.method === 'cash' ? 'Tiền mặt tại quầy' : 'Chuyển khoản') + '</span><b>' + st.money(o.price ? o.price.total : S.settings.priceDigital) + '</b></div></div>' +
      proof + timeline(o);
  }

  function paid(o) {
    var mail = S.emails.filter(function (e) { return e.order === o && e.kind === 'paid'; })[0];
    var line = !o.email ? 'Đơn trả ở quầy nên không có email. Tải ảnh gốc ngay ở đây nhé.'
      : mail && mail.status === 'sent' ? 'Đã gửi ảnh tới ' + esc(o.email) + '.'
      : 'Ảnh gốc sẽ tới ' + esc(o.email) + ' sau <span data-send="' + (mail ? mail.sendAfter : 0) + '">' + (mail ? secsLeft(mail.sendAfter) : 0) + '</span> giây.';
    return top(o) + img(o.full, 'p-img', 'Ảnh ' + o.code) +
      '<div class="p-stack"><button class="btn pri wide" data-act="download">Tải ảnh gốc</button></div>' +
      '<p style="margin:16px 0 0">' + line + '</p>' +
      (o.print ? '<div class="p-note"><b>' + esc(st.printCustomer(o)) + '</b><br>' + esc(printLine(o)) + '</div>' : '') +
      timeline(o);
  }

  /* ---------- thu ngân ---------- */
  function admin() {
    var verifying = S.orders.filter(function (o) { return o.state === 'verifying'; }).sort(function (a, b) { return a.claimedAt - b.claimedAt; });
    var prints = S.orders.filter(function (o) { return o.state === 'paid' && o.print; });
    var h = '<div class="a-tabs" role="tablist">' +
      tab('xuly', 'Cần xử lý (' + verifying.length + ')') + tab('in', 'In ảnh (' + prints.filter(function (o) { return o.print !== 'picked_up'; }).length + ')') + tab('caidat', 'Cài đặt') + '</div>';
    if (P.admin === 'xuly') h += todo(verifying);
    else if (P.admin === 'in') h += printTab(prints);
    else h += settingsTab();
    return h;
  }
  function tab(id, label) { return '<button role="tab" data-act="admin-tab" data-t="' + id + '" aria-selected="' + (P.admin === id) + '">' + label + '</button>'; }

  function card(o, kind) {
    var late = kind === 'verify' && Date.now() - o.claimedAt > 180e3, meta, btns;
    var total = o.price ? o.price.total : S.settings.priceDigital;
    var extra = (o.email ? ' · ' + esc(o.email) : '') + (o.copies ? ' · ' + o.copies + ' tấm in' : '');
    if (kind === 'verify') {
      meta = (o.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản') + ' · <span class="' + (late ? 'warn-t' : '') + '">chờ <span data-ago="' + o.claimedAt + '">' + st.ago(o.claimedAt) + '</span></span>' + extra;
      btns = '<button class="btn pri" data-act="confirm" data-code="' + o.code + '">Đã nhận tiền</button><button class="btn" data-act="more" data-code="' + o.code + '" aria-label="Thêm thao tác">⋯</button>';
    } else if (kind === 'undo') {
      meta = 'Đã nhận tiền lúc ' + st.hm(o.paidAt) + extra;
      btns = '<button class="btn wide" data-act="undo" data-code="' + o.code + '"><span>Hoàn tác (<span data-undo="' + o.undoUntil + '">' + secsLeft(o.undoUntil) + '</span>)</span></button>';
    } else {
      meta = 'Chụp lúc ' + st.hm(o.createdAt) + (o.checkedOut ? extra : ' · khách chưa chọn gì') + (o.rejectNote ? ' · <span class="warn-t">' + esc(o.rejectNote) + '</span>' : '');
      btns = '<button class="btn pri" data-act="confirm" data-code="' + o.code + '">Đã nhận tiền</button><button class="btn" data-act="more" data-code="' + o.code + '" aria-label="Thêm thao tác">⋯</button>';
    }
    return '<div class="a-card' + (late ? ' late' : '') + '"><div class="a-row">' + img(o.thumb, '', '') +
      '<div><div class="p-code" style="font-size:24px">' + o.code + '</div><div class="a-meta">' + meta + '</div>' +
      (o.proof ? '<button class="btn plain" data-act="view-proof" data-code="' + o.code + '" style="padding:0;min-height:0"><img class="a-proof" src="' + o.proof + '" alt="Minh chứng"></button>' : '') +
      '</div><b>' + st.money(total) + '</b></div><div class="a-btns">' + btns + '</div></div>';
  }

  function todo(verifying) {
    var undo = S.orders.filter(st.canUndo);
    var q = P.search.trim().toLowerCase();
    var unpaid = S.orders.filter(function (o) {
      return o.state === 'awaiting_payment' && (!q || o.code.toLowerCase().indexOf(q) >= 0 || (o.email || '').indexOf(q) >= 0);
    });
    var h = '<label class="switch"><input type="checkbox" data-act="sound"' + (S.sound ? ' checked' : '') + '> Bật âm báo khi có đơn mới</label>';
    h += '<div class="a-head"><span>Cần xác nhận</span></div>';
    h += verifying.length ? verifying.map(function (o) { return card(o, 'verify'); }).join('') : '<p class="muted" style="margin:0 0 8px">Chưa có đơn nào chờ. Khách bấm "Tôi đã chuyển khoản" là đơn hiện ở đây.</p>';
    if (undo.length) h += '<div class="a-head"><span>Vừa nhận tiền</span><span class="hint">email đi sau 60 giây</span></div>' + undo.map(function (o) { return card(o, 'undo'); }).join('');
    h += '<div class="a-head"><span>Chưa trả</span></div><label class="field a-search"><input type="search" data-f="search" placeholder="Tìm mã đơn, ví dụ 007" value="' + esc(P.search) + '" aria-label="Tìm đơn"></label>';
    h += unpaid.length ? unpaid.map(function (o) { return card(o, 'unpaid'); }).join('') : '<p class="muted" style="margin:0">' + (q ? 'Không thấy đơn khớp.' : 'Không có đơn chưa trả.') + '</p>';
    return h;
  }

  function printTab(prints) {
    if (!prints.length) return '<p class="muted">Chưa có đơn in. Đơn có đặt in sẽ vào đây khi đã trả tiền.</p>';
    var groups = {};
    prints.forEach(function (o) { (groups[o.slotId] = groups[o.slotId] || []).push(o); });
    return Object.keys(groups).sort(function (a, b) { return (st.slotById(a) || {}).at - (st.slotById(b) || {}).at; }).map(function (id) {
      var list = groups[id];
      return '<div class="a-head"><span>' + esc(st.slotLabel(st.slotById(id))) + '</span><span class="hint">' + list.reduce(function (n, o) { return n + o.copies; }, 0) + ' bản</span></div>' +
        list.map(function (o) {
          var b = o.print === 'queued' ? '<button class="btn pri" data-act="printed" data-code="' + o.code + '">Đã in</button>'
            : o.print === 'printed' ? '<button class="btn dark" data-act="picked" data-code="' + o.code + '">Đã giao</button>' : '';
          return '<div class="a-card"><div class="a-row">' + img(o.thumb, '', '') + '<div><div class="p-code" style="font-size:24px">' + o.code + '</div>' +
            '<div class="a-meta">' + o.copies + ' bản · ' + (o.email ? esc(o.email) : 'không có email') + '</div></div>' +
            '<span class="chip' + (o.print === 'picked_up' ? ' ok' : o.print === 'printed' ? ' wait' : '') + '">' + st.PRINT_STAFF[o.print] + '</span></div>' +
            (b ? '<div class="a-btns">' + b + '</div>' : '') + '</div>';
        }).join('');
    }).join('');
  }

  function settingsTab() {
    var s = S.settings;
    function num(k, label, step) { return '<label class="field"><span>' + label + '</span><input type="number" inputmode="numeric" min="0" step="' + step + '" data-s="' + k + '" value="' + s[k] + '"></label>'; }
    return '<form data-act="save-settings">' +
      '<label class="field"><span>Tên sự kiện (in trên khung và email)</span><input data-s="event" value="' + esc(s.event) + '" maxlength="40"></label>' +
      num('priceDigital', 'Giá ảnh digital (đ)', 1000) + num('pricePrint', 'Giá mỗi tấm in (đ)', 1000) + num('maxCopies', 'Số tấm in tối đa mỗi đơn', 1) +
      num('countdown', 'Đếm ngược mỗi tấm (giây, bản thật để 10)', 1) + num('extra', 'Chụp dư so với số ô', 1) +
      '<button class="btn pri wide" type="submit">Lưu cài đặt</button></form>' +
      '<div class="a-head"><span>Giờ nhận ảnh in</span><button class="btn sm" data-act="add-slot">Thêm giờ</button></div>' +
      S.slots.map(function (sl) {
        return '<label class="p-line switch" style="font-weight:400"><span>' + esc(st.slotLabel(sl)) + '</span><span><input type="checkbox" data-act="slot-open" data-id="' + sl.id + '"' + (sl.open ? ' checked' : '') + '> Mở</span></label>';
      }).join('') +
      '<p class="p-note">Bản thật còn có: thông tin ngân hàng cho QR, Gmail gửi ảnh và mật khẩu admin (để trong file .env). Đổi giá giữa buổi không làm lệch đơn đã chốt.</p>';
  }

  /* ---------- hộp thư ---------- */
  function inbox() {
    var e = P.mail ? S.emails.filter(function (x) { return x.id === P.mail; })[0] : null;
    if (e) { e.read = true; return mailView(e); }
    var h = '<p class="p-h" style="margin-top:8px">Email booth gửi khách</p><p class="hint" style="margin:0 0 8px">Giả lập, không gửi ra ngoài. Email ảnh gốc chờ 60 giây để thu ngân kịp hoàn tác.</p>';
    if (!S.emails.length) return h + '<div class="empty"><b>Chưa có email</b>Email đầu tiên đi khi thu ngân bấm "Đã nhận tiền" cho đơn có email.</div>';
    return h + S.emails.map(function (m) {
      var status = m.status === 'pending' ? 'Chờ gửi · <span data-send="' + m.sendAfter + '">' + secsLeft(m.sendAfter) + '</span> giây'
        : m.status === 'sent' ? 'Đã gửi · ' + st.hm(m.sentAt) : 'Đã huỷ do hoàn tác';
      return '<div style="display:flex;align-items:center;gap:8px"><button class="m-row' + (m.status === 'sent' && !m.read ? ' unread' : '') + '" data-act="open-mail" data-id="' + m.id + '"' + (m.status === 'sent' ? '' : ' disabled style="cursor:default"') + '>' +
        '<span class="dot"></span><span><span class="subj">' + esc(m.subject) + '</span><span class="meta"><span>' + esc(m.to) + '</span><span>' + status + '</span></span></span></button>' +
        (m.status === 'pending' ? '<button class="btn sm" data-act="send-now" data-id="' + m.id + '">Gửi ngay</button>' : '') + '</div>';
    }).join('');
  }

  function mailView(e) {
    var o = e.order, s = st.slotById(o.slotId), keep = new Date((o.paidAt || Date.now()) + S.settings.retention * 864e5);
    var h = '<button class="btn plain" data-act="close-mail" style="padding:0 4px">‹ Hộp thư</button><div class="mail"><p class="p-h">' + esc(e.subject) + '</p>' +
      '<p class="from">' + esc(S.settings.event) + ' &lt;photobooth@example.com&gt; · tới ' + esc(e.to) + ' · ' + st.hm(e.sentAt) + '</p>';
    if (e.kind === 'paid') {
      h += '<p>Chào bạn, cảm ơn bạn đã ghé booth ' + esc(S.settings.event) + '. Ảnh gốc nằm trong file đính kèm.</p>' + img(o.full, 'p-img tall', 'Ảnh xem trước') +
        '<table><tr><td>Mã đơn</td><td>' + o.code + '</td></tr><tr><td>Thời gian</td><td>' + st.hm(o.paidAt || e.sentAt) + ' · ' + st.dm(o.paidAt || e.sentAt) + '</td></tr>' +
        '<tr><td>Số tiền</td><td>' + st.money(o.price.total) + '</td></tr><tr><td>Hình thức</td><td>' + (o.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản') + '</td></tr>' +
        (o.copies ? '<tr><td>Ảnh in</td><td>' + o.copies + ' bản in · nhận lúc ' + esc(st.slotLabel(s)) + '</td></tr>' : '') + '</table>' +
        '<button class="att" data-act="view-full" data-code="' + o.code + '"><i>JPG</i><span>' + o.code + '.jpg</span></button>' +
        '<p>Ảnh lưu trên máy booth tới ' + st.dm(keep) + '. Cần gì cứ trả lời email này.</p>';
    } else {
      h += '<p>Ảnh in của bạn xong rồi. Tới nơi đọc mã đơn cho bạn trực booth là được.</p>' +
        '<table><tr><td>Mã đơn</td><td>' + o.code + '</td></tr><tr><td>Số bản</td><td>' + o.copies + '</td></tr>' +
        '<tr><td>Nơi nhận</td><td>' + esc(s ? s.place : '') + '</td></tr><tr><td>Giờ hẹn</td><td>' + (s ? st.hm(s.at) + ' · ' + st.dm(s.at) : '') + '</td></tr></table>';
    }
    return h + '</div>';
  }

  /* ---------- vẽ lại, giữ chỗ cuộn và ô đang gõ ---------- */
  function render() {
    if (!screenEl) return;
    var a = document.activeElement, keep = a && screenEl.contains(a) && a.dataset.f ? { f: a.dataset.f, s: a.selectionStart, e: a.selectionEnd } : null;
    var o = order(), view = [P.tab, P.admin, P.mail, o ? o.code + o.state + o.checkedOut : ''].join('|');
    var y = view === lastView ? screenEl.scrollTop : 0;
    lastView = view;
    screenEl.innerHTML = P.tab === 'khach' ? customer() : P.tab === 'thungan' ? admin() : inbox();
    screenEl.scrollTop = y;
    if (keep) {
      var el = screenEl.querySelector('[data-f="' + keep.f + '"]');
      if (el) { el.focus(); try { el.setSelectionRange(keep.s, keep.e); } catch (err) { /* input không hỗ trợ chọn chữ */ } }
    }
    addrEl.textContent = P.tab === 'khach' ? 'ngay-hoi.trycloudflare.com/o/' + (o ? o.token : '')
      : P.tab === 'thungan' ? 'ngay-hoi.trycloudflare.com/admin' : 'Hộp thư · ' + (o && o.email ? o.email : 'khách');
    document.querySelectorAll('.seg [data-act="phone-tab"]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === P.tab)); });
    badge('badge-thungan', S.orders.filter(function (x) { return x.state === 'verifying'; }).length);
    badge('badge-hopthu', S.emails.filter(function (x) { return x.status === 'sent' && !x.read; }).length);
  }
  function badge(id, n) { var b = document.getElementById(id); b.textContent = n; b.classList.toggle('hidden', !n); }

  function tick() {
    if (!screenEl) return;
    screenEl.querySelectorAll('[data-ago]').forEach(function (el) { el.textContent = st.ago(+el.dataset.ago); });
    screenEl.querySelectorAll('[data-undo]').forEach(function (el) { el.textContent = secsLeft(+el.dataset.undo); });
    screenEl.querySelectorAll('[data-send]').forEach(function (el) { el.textContent = secsLeft(+el.dataset.send); });
    var late = S.orders.some(function (o) { return o.state === 'verifying' && Date.now() - o.claimedAt > 180e3 && !o.lateShown; });
    if (late && P.tab === 'thungan') { S.orders.forEach(function (o) { if (o.state === 'verifying' && Date.now() - o.claimedAt > 180e3) o.lateShown = true; }); render(); }
  }

  /* ---------- thao tác ---------- */
  function byBtn(b) { return st.byCode(b.dataset.code); }

  function onClick(ev) {
    var b = ev.target.closest('[data-act]');
    if (!b || b.disabled || b.tagName === 'FORM' || b.tagName === 'INPUT') return;
    var act = b.dataset.act, o = order(), ui = PB.ui;
    if (act === 'phone-tab') { P.tab = b.dataset.tab; P.mail = null; render(); st.emit('phone'); }
    else if (act === 'copies') { var d = draft(o); d.copies = Math.max(0, Math.min(S.settings.maxCopies, d.copies + +b.dataset.d)); if (d.copies && !d.slotId) d.slotId = (openSlots()[0] || {}).id; render(); }
    else if (act === 'use-fix') { draft(o).email = b.dataset.v; P.err = ''; render(); }
    else if (act === 'checkout') doCheckout(o);
    else if (act === 'edit') { st.editCheckout(o); }
    else if (act === 'claim') { st.claim(o, b.dataset.m); ui.toast(b.dataset.m === 'cash' ? 'Đã báo thu ngân. Ra quầy đọc mã đơn nhé.' : 'Đã báo thu ngân, chờ xác nhận.'); }
    else if (act === 'copy') copy(b.dataset.v);
    else if (act === 'save-qr') ui.viewer({ title: 'QR chuyển khoản ' + o.code, html: '<div style="width:280px;margin:0 auto">' + screenEl.querySelector('.p-qr').innerHTML + '</div>', note: 'Bản thật tải ảnh QR về máy để mở bằng app ngân hàng.' });
    else if (act === 'download' || act === 'view-full') { var x = act === 'download' ? o : byBtn(b); ui.viewer({ title: x.code + '.jpg', src: x.full, note: 'Bản demo không tải file được. Bản thật tải ảnh JPG gốc về máy.' }); }
    else if (act === 'view-proof') { var p = byBtn(b); ui.viewer({ title: 'Minh chứng ' + p.code, src: p.proof }); }
    else if (act === 'admin-tab') { P.admin = b.dataset.t; render(); }
    else if (act === 'confirm') { var c = byBtn(b); if (st.confirmPaid(c)) ui.toast('Đã nhận tiền ' + c.code + (c.email ? '. Email đi sau 60 giây.' : '.')); }
    else if (act === 'undo') { var u = byBtn(b); if (st.undoPaid(u)) ui.toast('Đã hoàn tác ' + u.code + ', email không gửi.'); else ui.toast('Hết 60 giây, không hoàn tác được nữa.'); }
    else if (act === 'more') more(byBtn(b));
    else if (act === 'printed') { st.markPrinted(byBtn(b)); }
    else if (act === 'picked') { st.markPicked(byBtn(b)); }
    else if (act === 'add-slot') st.addSlot();
    else if (act === 'open-mail') { P.mail = +b.dataset.id; render(); st.emit('phone'); }
    else if (act === 'close-mail') { P.mail = null; render(); }
    else if (act === 'send-now') { st.sendNow(S.emails.filter(function (m) { return m.id === +b.dataset.id; })[0]); }
  }

  function doCheckout(o) {
    var d = draft(o), email = d.email.trim();
    if (!st.EMAIL_RE.test(email)) { P.err = 'Email chưa đúng, kiểm tra lại giúp mình.'; render(); return; }
    if (d.copies > 0 && !st.slotById(d.slotId)) { P.err = 'Chọn giờ nhận ảnh in đã.'; render(); return; }
    P.err = '';
    PB.ui.dialog({ title: 'Ảnh sẽ gửi tới ' + email + ', đúng chưa?', body: 'Sai một chữ là ảnh đi lạc, mình hỏi lại cho chắc.', actions: [{ label: 'Sửa lại', value: 'no' }, { label: 'Đúng rồi', value: 'yes', cls: 'pri' }] })
      .then(function (r) { if (r.value === 'yes') st.checkout(o, { email: email, copies: d.copies, slotId: d.slotId }); });
  }

  function more(o) {
    var acts = [];
    if (o.state === 'verifying') acts.push({ label: 'Chưa thấy tiền…', value: 'reject' });
    acts.push({ label: 'Huỷ đơn…', value: 'cancel', cls: 'danger' }, { label: 'Đóng', value: 'close' });
    PB.ui.dialog({ title: o.code, body: 'Chọn việc cần làm với đơn này.', actions: acts }).then(function (r) {
      if (r.value === 'reject') {
        PB.ui.dialog({ title: 'Chưa thấy tiền ' + o.code, body: 'Khách sẽ thấy lý do này trên trang đơn.', input: { label: 'Lý do', value: 'chưa thấy giao dịch trong app ngân hàng' }, actions: [{ label: 'Thôi', value: 'no' }, { label: 'Báo khách', value: 'yes', cls: 'pri' }] })
          .then(function (x) { if (x.value === 'yes') st.reject(o, x.text || 'chưa thấy giao dịch'); });
      } else if (r.value === 'cancel') {
        PB.ui.dialog({ title: 'Huỷ đơn ' + o.code + '?', body: 'Huỷ rồi khách không trả tiền cho đơn này được nữa.', input: { label: 'Lý do', value: 'khách đổi ý' }, actions: [{ label: 'Thôi', value: 'no' }, { label: 'Huỷ đơn', value: 'yes', cls: 'dark' }] })
          .then(function (x) { if (x.value === 'yes') st.cancel(o, x.text); });
      }
    });
  }

  function copy(v) {
    var ok = function () { PB.ui.toast('Đã copy ' + v); }, bad = function () { PB.ui.toast('Không copy được, giữ ngón tay lên chữ để copy.'); };
    try { navigator.clipboard.writeText(v).then(ok, bad); } catch (e) { bad(); }
  }

  function onInput(ev) {
    var t = ev.target, o = order();
    if (t.dataset.f === 'email' && o) {
      draft(o).email = t.value; P.err = '';
      var fx = document.getElementById('p-fix');
      if (fx) fx.innerHTML = fixHtml(st.suggestEmail(t.value));
    } else if (t.dataset.f === 'search') { P.search = t.value; render(); }
  }

  function onChange(ev) {
    var t = ev.target, o = order();
    if (t.dataset.f === 'slot' && o) draft(o).slotId = t.value;
    else if (t.dataset.act === 'sound') { S.sound = t.checked; if (t.checked) { PB.ui.unlockAudio(); PB.ui.beep(880, 0.15); } }
    else if (t.dataset.act === 'slot-open') { var sl = st.slotById(t.dataset.id); sl.open = t.checked; st.emit('settings'); }
    else if (t.dataset.act === 'proof' && t.files && t.files[0]) proof(o, t.files[0]);
  }

  function proof(o, f) {
    if (f.size > 5 * 1024 * 1024) { PB.ui.toast('Ảnh lớn quá 5 MB, chụp lại màn hình nhỏ hơn nhé.'); return; }
    if (['image/jpeg', 'image/png', 'image/webp'].indexOf(f.type) < 0) { PB.ui.toast('Chỉ nhận JPG, PNG hoặc WEBP.'); return; }
    PB.scene.fromFile(f, 1200).then(function (c) { return PB.scene.toURL(c, 'image/jpeg', 0.85); })
      .then(function (u) { st.addProof(o, u); PB.ui.toast('Đã gửi minh chứng.'); }, function () { PB.ui.toast('Không mở được ảnh này.'); });
  }

  function onSubmit(ev) {
    var f = ev.target;
    if (f.dataset.act !== 'save-settings') return;
    ev.preventDefault();
    var s = S.settings, changed = 0;
    f.querySelectorAll('[data-s]').forEach(function (inp) {
      var k = inp.dataset.s, v = k === 'event' ? inp.value.trim() : Math.max(0, Math.round(+inp.value || 0));
      if (k === 'countdown') v = Math.max(1, Math.min(10, v));
      if (k === 'maxCopies') v = Math.min(10, v);
      if (k === 'extra') v = Math.min(4, v);
      if (v !== '' && v !== s[k]) { s[k] = v; changed++; }
    });
    PB.ui.toast(changed ? 'Đã lưu ' + changed + ' thay đổi.' : 'Không có gì thay đổi.');
    if (changed) st.emit('settings');
  }

  st.on(function (what) {
    if (what === 'reset') { P.code = null; P.mail = null; P.draft = {}; P.search = ''; }
    if (what !== 'kiosk' && what !== 'phone') render();
  });

  PB.phone = {
    P: P,
    mount: function (col, screen, addr) {
      colEl = col; screenEl = screen; addrEl = addr;
      col.addEventListener('click', onClick);
      col.addEventListener('input', onInput);
      col.addEventListener('change', onChange);
      col.addEventListener('submit', onSubmit);
      render();
    },
    render: render, tick: tick,
    openOrder: function (o) {
      P.tab = 'khach'; P.code = o.code; P.err = '';
      render(); st.emit('phone');
      if (window.innerWidth <= 900) colEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    show: function (tab) { P.tab = tab; P.mail = null; render(); st.emit('phone'); }
  };
})();
