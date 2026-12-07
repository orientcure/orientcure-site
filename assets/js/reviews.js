/* Renders the customer reviews block on product pages from data/reviews.json.
   The section ships hidden and is only revealed for a product with at least one review,
   so a product with no reviews shows nothing at all, invite button included. */
(function () {
  var secs = document.querySelectorAll('.oc-rev[data-rev-slug]');
  if (!secs.length) return;

  var cache = {};
  function load(src) {
    if (!cache[src]) {
      cache[src] = fetch(src, { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : {}; })
        .catch(function () { return {}; });
    }
    return cache[src];
  }

  function fmtDate(iso, lang) {
    var d = new Date(String(iso || '') + 'T00:00:00');
    if (isNaN(d.getTime())) return String(iso || '');
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
        day: 'numeric', month: 'long', year: 'numeric'
      }).format(d);
    } catch (e) { return String(iso || ''); }
  }

  function starRow(rating) {
    var n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0))), s = '';
    for (var i = 0; i < 5; i++) s += i < n ? '\u2605' : '\u2606';
    return s;
  }

  function render(sec, list, lang) {
    var panel = sec.querySelector('.oc-rev__panel');
    var ul = sec.querySelector('.oc-rev__list');
    if (!panel || !ul) return;
    if (!Array.isArray(list) || !list.length) return;
    var sum = 0;
    list.forEach(function (r) { sum += Number(r.rating) || 0; });
    var avg = Math.round((sum / list.length) * 10) / 10;

    var fill = sec.querySelector('.oc-rev__stars-fill');
    if (fill) fill.style.inlineSize = (avg / 5 * 100).toFixed(1) + '%';
    var stars = sec.querySelector('.oc-rev__stars');
    if (stars) stars.setAttribute('aria-label', (lang === 'ar' ? 'متوسط التقييم ' : 'Average rating ') + avg + ' / 5');
    var avgEl = sec.querySelector('.oc-rev__avg');
    if (avgEl) avgEl.textContent = String(avg);
    var cnt = sec.querySelector('.oc-rev__count');
    if (cnt) {
      cnt.textContent = lang === 'ar'
        ? '(' + list.length + ' تقييم)'
        : '(' + list.length + (list.length === 1 ? ' review)' : ' reviews)');
    }

    var sorted = list.slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

    ul.textContent = '';
    sorted.forEach(function (r) {
      var li = document.createElement('li');
      li.className = 'oc-rev__item';

      var head = document.createElement('div');
      head.className = 'oc-rev__itemhead';
      var st = document.createElement('span');
      st.className = 'oc-rev__itemstars';
      st.textContent = starRow(r.rating);
      st.setAttribute('aria-label', (Number(r.rating) || 0) + ' / 5');
      head.appendChild(st);
      var dt = document.createElement('time');
      dt.className = 'oc-rev__date';
      dt.setAttribute('datetime', String(r.date || ''));
      dt.textContent = fmtDate(r.date, lang);
      head.appendChild(dt);
      li.appendChild(head);

      var p = document.createElement('p');
      p.className = 'oc-rev__text';
      p.setAttribute('dir', 'rtl');
      p.setAttribute('lang', 'ar');
      p.textContent = String(r.text || '');
      li.appendChild(p);

      if (r.name) {
        var nm = document.createElement('p');
        nm.className = 'oc-rev__name';
        nm.setAttribute('dir', 'rtl');
        nm.setAttribute('lang', 'ar');
        nm.textContent = String(r.name);
        li.appendChild(nm);
      }
      ul.appendChild(li);
    });
    panel.hidden = false;
    sec.hidden = false;
  }

  secs.forEach(function (sec) {
    var slug = sec.getAttribute('data-rev-slug');
    var src = sec.getAttribute('data-rev-src');
    var lang = sec.getAttribute('data-rev-lang') || 'ar';
    if (!slug || !src) return;
    load(src).then(function (data) { render(sec, (data || {})[slug], lang); });
  });
})();
