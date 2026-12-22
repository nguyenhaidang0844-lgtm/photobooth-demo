/* Dùng chung cho trang chụp và trang nhận ảnh. iPhone phải lưu qua bảng chia sẻ thì ảnh mới vào được app Ảnh. */
(() => {
  'use strict';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  const fileOf = (blob, name) => new File([blob], name, { type: 'image/jpeg' });
  const canShare = (blob, name) => Boolean(navigator.canShare && navigator.canShare({ files: [fileOf(blob, name)] }));

  async function share(blob, name) {
    try {
      await navigator.share({ files: [fileOf(blob, name)] });
      return true;
    } catch (e) {
      if (e.name === 'AbortError' || e.name === 'InvalidStateError') return false;  // khách đóng bảng, hoặc bảng trước còn mở
      throw e;
    }
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // Trả câu để hiện cho khách, rỗng nếu khách bấm huỷ.
  async function save(blob, name) {
    if (ios && canShare(blob, name)) {
      return (await share(blob, name)) ? 'Đã xong.' : '';
    }
    download(blob, name);
    return ios ? 'Ảnh nằm trong app Tệp, mục Tải về.' : 'Đã tải ảnh về máy.';
  }

  // Hai máy nối thẳng với nhau. Trạm trung chuyển mặc định của PeerJS không còn chạy.
  const PEER = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };

  window.PB_SAVE = { ios, canShare, share, save, PEER };
})();
