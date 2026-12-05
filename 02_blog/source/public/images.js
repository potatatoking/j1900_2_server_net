/* Keep full-size uploads separate from the images used while browsing. */
(() => {
  const local = /^\.?\/?assets\/(?:uploads\/)?[\w.-]+\.(?:png|jpg|webp)$/i;
  function source(value) {
    const url = String(value || '');
    if (local.test(url)) return `${url}?preview=1`;
    try {
      const absolute = new URL(url);
      if (absolute.origin === location.origin && local.test(absolute.pathname)) {
        absolute.searchParams.set('preview', '1');
        return absolute.href;
      }
    } catch { /* External and transient editor images keep their existing URL. */ }
    return url;
  }
  async function thumbnail(value) {
    const image = new Image();
    image.src = value;
    await image.decode();
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器无法生成压缩图，请换用支持 Canvas 的浏览器');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return encodePreview(canvas);
  }
  function encodePreview(canvas) {
    const context = canvas.getContext('2d');
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#fffdf8';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'source-over';
    let result = canvas.toDataURL('image/jpeg', .78);
    // Limit the thumbnail independently of the untouched original upload.
    while (result.length > 340000 && Math.max(canvas.width, canvas.height) > 160) {
      const reduced = document.createElement('canvas');
      reduced.width = Math.max(1, Math.round(canvas.width * .75));
      reduced.height = Math.max(1, Math.round(canvas.height * .75));
      reduced.getContext('2d').drawImage(canvas, 0, 0, reduced.width, reduced.height);
      canvas.width = reduced.width; canvas.height = reduced.height;
      context.drawImage(reduced, 0, 0);
      result = canvas.toDataURL('image/jpeg', .7);
    }
    if (!result.startsWith('data:image/jpeg;') || result.length > 340000) throw new Error('无法生成图片预览');
    return result;
  }
  async function prepare(input) {
    for (const [field, preview] of [['image', 'imagePreview'], ['avatarImage', 'avatarPreview'], ['coverImage', 'coverPreview']]) {
      if (typeof input?.[field] !== 'string' || !input[field].startsWith('data:image/') || input[preview]) continue;
      try { input[preview] = await thumbnail(input[field]); } catch { /* The original upload can still succeed. */ }
    }
    return input;
  }
  function openOriginal(event) {
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    const image = event.target.closest('[data-image-original]');
    if (!image || !/^\/assets\/uploads\/[\w-]+\.(png|jpg|webp)$/.test(image.dataset.imageOriginal || '')) return;
    event.preventDefault();
    event.stopPropagation();
    window.open(image.dataset.imageOriginal, '_blank', 'noopener');
  }
  document.addEventListener('click', openOriginal, true);
  document.addEventListener('keydown', openOriginal, true);
  window.BlogImages = { source, encodePreview, prepare };
})();
