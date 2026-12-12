/* أزرار تقليب شريط «باقي المنتجات» */
(function () {
  var sections = document.querySelectorAll('[data-more]');
  Array.prototype.forEach.call(sections, function (root) {
    var track = root.querySelector('[data-more-track]');
    var prev = root.querySelector('[data-more-prev]');
    var next = root.querySelector('[data-more-next]');
    var nav = root.querySelector('.oc-more__nav');
    if (!track || !prev || !next) return;

    function rtl() {
      return getComputedStyle(track).direction === 'rtl';
    }
    function step() {
      var card = track.querySelector('.oc-more__item');
      var w = card ? card.getBoundingClientRect().width : 180;
      return Math.max(w + 14, Math.round(track.clientWidth * 0.8)) * 2;
    }
    function overflow() {
      return track.scrollWidth - track.clientWidth > 4;
    }
    function sync() {
      if (!overflow()) {
        if (nav) nav.hidden = true;
        return;
      }
      if (nav) nav.hidden = false;
      var max = track.scrollWidth - track.clientWidth;
      var pos = Math.abs(track.scrollLeft);
      prev.disabled = pos <= 2;
      next.disabled = pos >= max - 2;
    }
    function go(dir) {
      var delta = step() * dir;
      if (rtl()) delta = -delta;
      if (track.scrollBy) track.scrollBy({ left: delta, behavior: 'smooth' });
      else track.scrollLeft += delta;
    }
    prev.addEventListener('click', function () { go(-1); });
    next.addEventListener('click', function () { go(1); });
    track.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    sync();
  });
})();
