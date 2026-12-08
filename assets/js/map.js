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
        var wrap = document.createElement("div");
        wrap.className = "oc-locmap__frame";
        var f = document.createElement("iframe");
        f.src = src;
        f.setAttribute("referrerpolicy", "no-referrer");
        f.setAttribute("title", a.getAttribute("data-map-title") || "");
        wrap.appendChild(f);
        a.parentNode.insertBefore(wrap, a.nextSibling);
        a.parentNode.removeChild(a);
      });
    });
  } catch (e) { /* the link still works without this */ }
})();
