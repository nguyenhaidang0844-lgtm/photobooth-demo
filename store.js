/* Dữ liệu của bản demo: đơn, email, giờ nhận ảnh in, cài đặt. Giống luật trong spec §6, §9, §10. */
(function () {
  'use strict';
  var PB = window.PB = window.PB || {};
  var subs = [];

  var S = {
    settings: { event: 'Ngày hội trường', priceDigital: 30000, pricePrint: 10000, maxCopies: 5, countdown: 3, extra: 2, retention: 30 },
    slots: [], orders: [], emails: [], seq: 0, emailSeq: 0, sound: false
  };

  function on(fn) { subs.push(fn); }
  function emit(what) { subs.forEach(function (fn) { try { fn(what); } catch (e) { console.error(e); } }); }

  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
  function money(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }
  function hm(d) { d = new Date(d); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dm(d) { d = new Date(d); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); }
  function ago(t) {
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return s + ' giây';
    var m = Math.floor(s / 60);
    return m < 60 ? m + ' phút' : Math.floor(m / 60) + ' giờ';
  }
  function token() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Giờ nhận ảnh in: mốc nửa giờ kế tiếp, cộng 1 và 2 tiếng.
  function initSlots() {
    var d = new Date(); d.setSeconds(0, 0);
    d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
    S.slots = [1, 2].map(function (h, i) { return { id: 's' + (i + 1), at: d.getTime() + h * 3600e3, place: 'Bàn BTC', open: true }; });
  }
  function slotById(id) { return S.slots.filter(function (s) { return s.id === id; })[0] || null; }
  function slotLabel(s) { return s ? hm(s.at) + ' · ' + dm(s.at) + ' · ' + s.place : ''; }
  function addSlot() {
    var last = S.slots.reduce(function (m, s) { return Math.max(m, s.at); }, Date.now());
    S.slots.push({ id: 's' + (S.slots.length + 1) + '-' + Date.now() % 1000, at: last + 3600e3, place: 'Bàn BTC', open: true });
    emit('settings');
  }

  function quote(copies) { return S.settings.priceDigital + copies * S.settings.pricePrint; }

  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
  var FIX = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.vn': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'outlok.com': 'outlook.com' };
  function suggestEmail(v) {
    var m = /^([^@\s]+)@([^@\s]+)$/.exec(String(v).trim().toLowerCase());
    return m && FIX[m[2]] ? m[1] + '@' + FIX[m[2]] : null;
  }

  function log(o, type, note) { o.events.push({ type: type, at: Date.now(), note: note || '' }); }
  function byCode(code) { return S.orders.filter(function (o) { return o.code === code; })[0] || null; }

  function newOrder(f) {
    S.seq++;
    var d = new Date();
    var o = {
      code: 'PB-' + pad(d.getFullYear() % 100) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(S.seq, 3),
      token: token(), createdAt: Date.now(), frameId: f.frameId, full: f.full, preview: f.preview, thumb: f.thumb,
      state: 'awaiting_payment', checkedOut: false, email: null, copies: 0, slotId: null, price: null, method: null,
      proof: null, claimedAt: null, paidAt: null, undoUntil: null, print: null, rejectNote: null, events: []
    };
    log(o, 'created');
    S.orders.unshift(o);
    emit('order');
    return o;
  }

  // Bước 1 trên điện thoại: số tiền chốt ở đây (spec §9).
  function checkout(o, f) {
    if (o.state !== 'awaiting_payment') return false;
    o.email = f.email; o.copies = f.copies; o.slotId = f.copies > 0 ? f.slotId : null;
    o.price = { digital: S.settings.priceDigital, print: S.settings.pricePrint, total: quote(f.copies) };
    o.checkedOut = true;
    log(o, 'checkout');
    emit('order');
    return true;
  }
  function editCheckout(o) { if (o.state === 'awaiting_payment') { o.checkedOut = false; emit('order'); } }

  function claim(o, method) {
    if (o.state !== 'awaiting_payment') return false;
    o.method = method; o.state = 'verifying'; o.claimedAt = Date.now(); o.rejectNote = null;
    log(o, 'claimed', method === 'cash' ? 'tiền mặt tại quầy' : 'chuyển khoản');
    emit('verify');
    return true;
  }
  function addProof(o, url) { o.proof = url; log(o, 'proof'); emit('order'); }

  // Bấm hai lần cũng chỉ ghi nhận một lần, như confirm_payment của CHÒN.
  function confirmPaid(o) {
    if (o.state !== 'awaiting_payment' && o.state !== 'verifying') return false;
    if (!o.price) { o.price = { digital: S.settings.priceDigital, print: 0, total: S.settings.priceDigital }; o.copies = 0; }
    if (!o.method) o.method = 'cash';
    o.state = 'paid'; o.paidAt = Date.now(); o.undoUntil = o.paidAt + 60e3; o.undoClosed = false;
    o.print = o.copies > 0 ? 'queued' : null;
    log(o, 'paid');
    if (o.email) queueEmail(o, 'paid', o.paidAt + 60e3);
    emit('paid');
    return true;
  }
  function canUndo(o) { return o.state === 'paid' && o.undoUntil && Date.now() < o.undoUntil; }
  function undoPaid(o) {
    if (!canUndo(o)) return false;
    o.state = 'verifying'; o.paidAt = null; o.undoUntil = null; o.print = null;
    if (!o.claimedAt) o.claimedAt = Date.now();
    S.emails.forEach(function (e) { if (e.order === o && e.kind === 'paid' && e.status === 'pending') e.status = 'cancelled'; });
    log(o, 'undo_paid');
    emit('order');
    return true;
  }
  function reject(o, note) {
    if (o.state !== 'verifying') return false;
    o.state = 'awaiting_payment'; o.rejectNote = note; o.claimedAt = null;
    log(o, 'payment_rejected', note);
    emit('order');
    return true;
  }
  function cancel(o, note) {
    if (o.state !== 'awaiting_payment' && o.state !== 'verifying') return false;
    o.state = 'cancelled';
    log(o, 'cancelled', note);
    emit('order');
    return true;
  }
  function markPrinted(o) {
    if (o.print !== 'queued') return false;
    o.print = 'printed';
    log(o, 'printed');
    if (o.email) queueEmail(o, 'print_ready', Date.now() + 1500);
    emit('order');
    return true;
  }
  function markPicked(o) {
    if (o.print !== 'printed') return false;
    o.print = 'picked_up';
    log(o, 'picked_up');
    emit('order');
    return true;
  }

  function queueEmail(o, kind, at) {
    S.emails.unshift({
      id: ++S.emailSeq, order: o, kind: kind, to: o.email, sendAfter: at, status: 'pending', sentAt: null, read: false,
      subject: kind === 'paid' ? 'Ảnh của bạn từ ' + S.settings.event + ' · ' + o.code : 'Ảnh in xong rồi · ' + o.code
    });
  }
  function sendNow(e) { if (e.status === 'pending') { e.sendAfter = Date.now(); tick(); } }

  // Gọi mỗi giây: gửi email tới hạn, đóng cửa sổ hoàn tác.
  function tick() {
    var now = Date.now(), changed = false;
    S.emails.slice().reverse().forEach(function (e) {
      if (e.status !== 'pending' || e.sendAfter > now) return;
      e.status = 'sent'; e.sentAt = now; changed = true;
      log(e.order, 'email_sent', e.kind === 'paid' ? 'ảnh gốc' : 'báo in xong');
      if (e.kind === 'paid' && e.order.undoUntil > now) e.order.undoUntil = now;
    });
    S.orders.forEach(function (o) {
      if (o.state === 'paid' && !o.undoClosed && o.undoUntil <= now) { o.undoClosed = true; changed = true; }
    });
    if (changed) emit('tick');
    return changed;
  }

  function sentToday() { return S.emails.filter(function (e) { return e.status === 'sent'; }).length; }
  function pending() { return S.emails.filter(function (e) { return e.status === 'pending'; }).length; }

  var CUSTOMER = { awaiting_payment: 'Chờ thanh toán', verifying: 'Đang chờ xác nhận', paid: 'Đã thanh toán', cancelled: 'Đơn đã huỷ' };
  var STAFF = { awaiting_payment: 'Chưa trả', verifying: 'Cần xác nhận', paid: 'Đã trả', cancelled: 'Đã huỷ' };
  var PRINT_STAFF = { queued: 'Chờ in', printed: 'Đã in', picked_up: 'Đã giao' };
  function printCustomer(o) {
    var s = slotById(o.slotId);
    if (o.print === 'queued') return 'Chờ in, nhận lúc ' + (s ? hm(s.at) + ' tại ' + s.place : '');
    if (o.print === 'printed') return 'Ảnh in xong rồi, tới nhận nhé';
    if (o.print === 'picked_up') return 'Đã nhận ảnh in';
    return '';
  }
  var EVENTS = {
    created: 'Chụp xong', checkout: 'Đã chọn in và email', claimed: 'Bạn báo đã trả tiền', proof: 'Đã gửi minh chứng',
    paid: 'Đã nhận tiền', undo_paid: 'Thu ngân đang kiểm tra lại', payment_rejected: 'Chưa thấy tiền: {note}',
    cancelled: 'Đơn đã huỷ', printed: 'Ảnh in xong', picked_up: 'Đã nhận ảnh in', email_sent: 'Đã gửi email'
  };
  function eventLabel(ev) {
    var t = EVENTS[ev.type] || ev.type;
    if (t.indexOf('{note}') >= 0) return t.replace('{note}', ev.note);
    return ev.note ? t + ' · ' + ev.note : t;
  }

  function reset() {
    S.orders.forEach(function (o) { [o.full, o.preview, o.thumb, o.proof].forEach(function (u) { if (u && u.indexOf('blob:') === 0) URL.revokeObjectURL(u); }); });
    S.orders = []; S.emails = []; S.seq = 0;
    initSlots();
    emit('reset');
  }

  initSlots();

  PB.store = {
    S: S, on: on, emit: emit, pad: pad, money: money, hm: hm, dm: dm, ago: ago,
    slotById: slotById, slotLabel: slotLabel, addSlot: addSlot, quote: quote, EMAIL_RE: EMAIL_RE, suggestEmail: suggestEmail,
    byCode: byCode, newOrder: newOrder, checkout: checkout, editCheckout: editCheckout, claim: claim, addProof: addProof,
    confirmPaid: confirmPaid, canUndo: canUndo, undoPaid: undoPaid, reject: reject, cancel: cancel,
    markPrinted: markPrinted, markPicked: markPicked, sendNow: sendNow, tick: tick, sentToday: sentToday, pending: pending,
    CUSTOMER: CUSTOMER, STAFF: STAFF, PRINT_STAFF: PRINT_STAFF, printCustomer: printCustomer, eventLabel: eventLabel, reset: reset
  };
})();
