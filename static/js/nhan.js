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

  function receive(d) {
    clearTimeout(timer);
    photo = { blob: new Blob([d.data], { type: 'image/jpeg' }), name: String(d.name) };
    document.documentElement.dataset.mau = String(d.mau);
    $('photo').src = URL.createObjectURL(photo.blob);
    $('save').hidden = false;
    show('Ảnh của bạn');
  }

  function connect() {
    stop();
    if (!id) return show('Thiếu mã ảnh', 'Quét lại mã QR trên máy chụp.');
    show('Đang lấy ảnh…');
    timer = setTimeout(() => fail('Chưa lấy được ảnh', 'Cho điện thoại vào cùng Wi-Fi với máy chụp rồi thử lại.'), WAIT_MS);
    peer = new window.Peer(window.PB_SAVE.PEER);
    peer.on('open', () => {
      const conn = peer.connect(id, { reliable: true });
      conn.on('data', (d) => {
        receive(d);
        conn.send('ok');
      });
    });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') fail('Ảnh không còn trên máy chụp', 'Mã chỉ dùng được khi máy chụp còn mở trang.');
      else fail('Chưa lấy được ảnh', 'Kiểm tra mạng rồi thử lại.');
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
