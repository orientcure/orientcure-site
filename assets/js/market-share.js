/* Market board: share links plus a price card drawn from the live JSON. */
(function () {
  var btn = document.querySelector('[data-market-card]');
  if (!btn) return;
  var root = btn.getAttribute('data-root') || '../';
  var lang = btn.getAttribute('data-lang') || 'ar';
  var L = JSON.parse(btn.getAttribute('data-labels') || '{}');
  var modal = document.querySelector('[data-mkt-modal]');
  var img = modal && modal.querySelector('img');
  var dl = modal && modal.querySelector('[data-mkt-dl]');
  var sh = modal && modal.querySelector('[data-mkt-share]');
  var lastFile = null;

  function fmt(p) { return '\u2066' + String(p == null ? '' : p).replace(/ - /g, '\u2013').replace(/ /g, '') + '\u2069'; }

  function draw(data) {
    var W = 1200, H = 630, c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#07501c'); g.addColorStop(0.55, '#04380f'); g.addColorStop(1, '#021f09');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,.06)';
    x.beginPath(); x.arc(W - 150, 120, 210, 0, Math.PI * 2); x.fill();
    var rtl = lang === 'ar';
    x.direction = rtl ? 'rtl' : 'ltr';
    x.textBaseline = 'alphabetic';
    var pad = 56;
    var rx = rtl ? W - pad : pad;
    x.textAlign = rtl ? 'right' : 'left';
    x.fillStyle = '#ffffff';
    x.font = '700 54px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
    x.fillText(L.title || '', rx, 108);
    x.fillStyle = '#9fe8ad';
    x.font = '600 26px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
    var stampTxt = L.stamp || '';
    try {
      var sd = new Date(data.updated_at);
      if (!isNaN(sd.getTime())) stampTxt = sd.toLocaleString(rtl ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch (e) {}
    x.fillText((L.read || '') + ': ' + stampTxt, rx, 152);

    var rows = [];
    data.tabs.forEach(function (t) {
      t.rows.forEach(function (r) { rows.push({ name: r[lang === 'ar' ? 'ar' : 'en'], price: r.price, unit: t[lang === 'ar' ? 'unit_ar' : 'unit_en'] }); });
    });
    var cols = 4, cw = (W - pad * 2) / cols, rh = 104, top = 200;
    rows.slice(0, 11).forEach(function (r, i) {
      var col = i % cols, row = Math.floor(i / cols);
      var cx = rtl ? W - pad - col * cw : pad + col * cw;
      var cy = top + row * rh;
      x.textAlign = rtl ? 'right' : 'left';
      x.fillStyle = '#d7ecd0';
      x.font = '500 21px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
      x.fillText(r.name, cx, cy);
      x.direction = 'ltr';
      x.fillStyle = '#ffffff';
      x.font = '700 27px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
      x.fillText(fmt(r.price), cx, cy + 42);
      x.direction = rtl ? 'rtl' : 'ltr';
      x.fillStyle = '#9fe8ad';
      x.font = '500 16px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
      x.fillText((r.unit || '').replace(' / ', '/'), cx, cy + 66);
    });

    x.fillStyle = 'rgba(255,255,255,.16)';
    x.fillRect(pad, H - 92, W - pad * 2, 1);
    x.textAlign = rtl ? 'right' : 'left';
    x.fillStyle = '#ff8f86';
    x.font = '600 24px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
    x.fillText('\u2066' + (L.url || '') + '\u2069', rx, H - 44);
    x.textAlign = rtl ? 'left' : 'right';
    x.fillStyle = '#d7ecd0';
    x.font = '600 24px Alexandria, "Noto Sans Arabic", "Segoe UI", sans-serif';
    x.fillText((L.ind || '') + ' \u00b7 Orient Cure', rtl ? pad : W - pad, H - 44);
    return c;
  }

  function open() {
    fetch(root + 'data/market-prices.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var c = draw(data);
        var url = c.toDataURL('image/png');
        img.src = url;
        lastFile = null;
        c.toBlob(function (b) { if (b) lastFile = new File([b], 'orient-cure-market-' + lang + '.png', { type: 'image/png' }); }, 'image/png');
        modal.hidden = false;
        if (history.replaceState) history.replaceState(null, '', '#card');
      })
      .catch(function () { window.location.href = root + 'market/'; });
  }

  btn.addEventListener('click', function (e) { e.preventDefault(); open(); });
  if (location.hash === '#card') open();

  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal || e.target.hasAttribute('data-mkt-close')) {
        modal.hidden = true;
        if (history.replaceState) history.replaceState(null, '', location.pathname);
      }
    });
    dl.addEventListener('click', function () {
      var a = document.createElement('a');
      a.href = img.src; a.download = 'orient-cure-market-' + lang + '.png';
      document.body.appendChild(a); a.click(); a.remove();
    });
    sh.addEventListener('click', function () {
      var text = (L.sharetext || '') + '\n' + (L.shareurl || '');
      if (lastFile && navigator.canShare && navigator.canShare({ files: [lastFile] })) {
        navigator.share({ files: [lastFile], text: text }).catch(function () {});
      } else if (navigator.share) {
        navigator.share({ text: text, url: L.shareurl }).catch(function () {});
      } else {
        window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
      }
    });
  }

  var cp = document.querySelector('[data-market-copy]');
  if (cp) cp.addEventListener('click', function () {
    var t = cp.getAttribute('data-copy') || location.href;
    if (navigator.clipboard) navigator.clipboard.writeText(t);
    var old = cp.textContent;
    cp.textContent = cp.getAttribute('data-done') || old;
    setTimeout(function () { cp.textContent = old; }, 1800);
  });
})();
