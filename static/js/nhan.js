/* Trang mở từ mã QR trên máy chụp: nối thẳng với máy đó, nhận một ảnh. */
(() => {
  'use strict';

  const WAIT_MS = 25000;
  const $ = (id) => document.getElementById(id);
  const id = location.hash.slice(1);
  let peer = null;
  let timer = 0;
  let photo = null;

  function show(title, hint, again) {
    $('title').textContent = title;
    $('hint').textContent = hint || '';
    $('hint').hidden = !hint;
    $('again').hidden = !again;
  }

  function stop() {
    clearTimeout(timer);
    if (peer) peer.destroy();
    peer = null;
  }

  function fail(title, hint) {
    if (photo) return;
    stop();
    show(title, hint, true);
  }

  // Ai cũng tạo được mã QR trỏ về trang này, nên chỉ nhận đúng một ảnh JPEG và không tin tên file bên kia gửi.
  function receive(d) {
    if (photo) return;
    const bytes = new Uint8Array(d.data);
    if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return fail('Chưa lấy được ảnh', 'Quét lại mã QR trên máy chụp.');
    clearTimeout(timer);
    const name = /^photobooth-[\d-]+\.jpg$/.test(d.name) ? d.name : 'photobooth.jpg';
    photo = { blob: new Blob([bytes], { type: 'image/jpeg' }), name };
    document.documentElement.dataset.mau = String(d.mau);
    $('photo').src = URL.createObjectURL(photo.blob);
    $('save').hidden = false;
    show('Ảnh của bạn');
  }

  function connect() {
    stop();
    if (!id) return show('Thiếu mã ảnh', 'Quét lại mã QR trên máy chụp.');
    show('Đang lấy ảnh…');
    timer = setTimeout(() => fail('Chưa lấy được ảnh', 'Nối điện thoại vào cùng Wi-Fi với máy chụp rồi bấm Thử lại.'), WAIT_MS);
    peer = new window.Peer(window.PB_SAVE.PEER);
    peer.on('open', () => {
      const conn = peer.connect(id, { reliable: true });
      conn.on('data', (d) => {
        receive(d);
        conn.send('ok');
      });
    });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') fail('Ảnh không còn trên máy chụp', 'Mã hết hạn khi máy chụp đóng trang hoặc đã chụp thêm ba lượt.');
      else fail('Chưa lấy được ảnh', 'Kiểm tra mạng rồi bấm Thử lại.');
    });
  }

  $('again').addEventListener('click', connect);
  $('save').addEventListener('click', async () => {
    const text = await window.PB_SAVE.save(photo.blob, photo.name).catch(() => 'Chưa lưu được. Nhấn giữ vào ảnh để lưu.');
    $('note').textContent = text;
    $('note').hidden = !text;
  });
  window.addEventListener('hashchange', () => location.reload());
  connect();
})();
