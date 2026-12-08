/* Orient Cure — contact page map. The OpenStreetMap frame is built only when the
   reader asks for it, so nothing goes to a third party on page load. Kept in its own
   file on purpose: if this fails, the row is still a plain link that opens the map. */
(function () {
  "use strict";
  try {
    var rows = document.querySelectorAll("[data-map]");
    Array.prototype.forEach.call(rows, function (a) {
      a.addEventListener("click", function (ev) {
        var src = a.getAttribute("data-map-src");
        if (!src) return;
        ev.preventDefault();
        var box = a.parentNode;
        var wrap = document.createElement("div");
        wrap.className = "oc-locmap__frame";
        var f = document.createElement("iframe");
        f.setAttribute("referrerpolicy", "no-referrer");
        f.setAttribute("title", a.getAttribute("data-map-title") || "");
        /* The embed reads its own window size once, when it loads. Give the frame its
           final width before the map document starts, or the map can paint short and
           leave a blank strip down one side. The width goes back to 100% afterwards so
           a rotation still resizes it. */
        var w = box ? box.clientWidth : 0;
        if (w > 0) f.style.width = w + "px";
        wrap.appendChild(f);
        box.insertBefore(wrap, a.nextSibling);
        box.removeChild(a);
        f.addEventListener("load", function () { f.style.width = ""; }, { once: true });
        f.src = src;
      });
    });
  } catch (e) { /* the link still works without this */ }
})();
