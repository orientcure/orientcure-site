/* Horizontal product strip on article pages. Native scroll does the work
   (touch, trackpad, scrollbar); this only adds previous/next buttons for
   mouse users and hides the scrollbar once they exist. No JavaScript means
   the strip is still a normal scrollable region with all four banners in it. */
(function () {
  var strips = document.querySelectorAll('.art-strip');
  Array.prototype.forEach.call(strips, function (strip) {
    if (strip.getAttribute('data-enhanced') === '1') return;
    strip.setAttribute('data-enhanced', '1');
    strip.classList.add('is-js');

    var rtl = window.getComputedStyle(strip).direction === 'rtl';
    var nextLabel = strip.getAttribute('data-next') || 'Next';
    var prevLabel = strip.getAttribute('data-prev') || 'Previous';

    function step() {
      var slide = strip.querySelector('.art-strip__slide');
      if (!slide) return Math.round(strip.clientWidth * 0.8);
      var gap = parseFloat(window.getComputedStyle(strip.querySelector('.art-strip__track')).columnGap) || 0;
      return Math.round(slide.getBoundingClientRect().width + gap);
    }

    function button(dir, label, glyph) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'art-strip__btn';
      b.setAttribute('aria-label', label);
      b.innerHTML = glyph;
      b.addEventListener('click', function () {
        var smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        strip.scrollBy({ left: dir * step(), behavior: smooth ? 'smooth' : 'auto' });
      });
      return b;
    }

    var nextDir = rtl ? -1 : 1;
    var next = button(nextDir, nextLabel, rtl ? '&#8249;' : '&#8250;');
    var prev = button(-nextDir, prevLabel, rtl ? '&#8250;' : '&#8249;');

    var nav = document.createElement('div');
    nav.className = 'art-strip__nav';
    nav.appendChild(prev);
    nav.appendChild(next);
    strip.parentNode.appendChild(nav);
  });
})();
