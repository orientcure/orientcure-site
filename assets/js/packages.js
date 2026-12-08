/* Cycle packages: a package can carry a selectable product (the binder).
   The choice swaps the price, the cart id and the binder row of the
   contents table, so one package covers both options without duplicates. */
(function () {
  "use strict";

  function money(n) { return Number(n || 0).toLocaleString("en-US"); }

  function wire(root) {
    var box = root.querySelector("[data-pkg-opts]");
    var dataEl = document.getElementById("pkgVariants");
    if (!box || !dataEl) return;
    var data;
    try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }
    var vars = (data && data.variants) || [];
    if (!vars.length) return;

    var btns = box.querySelectorAll("[data-opt]");
    var priceEl = root.querySelector("[data-pkg-price] [data-num]");
    var wasEl = root.querySelector("[data-pkg-was]");
    var saveEl = root.querySelector("[data-pkg-save]");
    var addEl = root.querySelector("[data-pkg-add]");
    var row = root.parentNode.querySelector("[data-binder-row]");

    function pick(id) {
      var v = null;
      for (var i = 0; i < vars.length; i++) { if (vars[i].id === id) v = vars[i]; }
      if (!v) return;
      for (var k = 0; k < btns.length; k++) {
        btns[k].setAttribute("aria-checked", btns[k].getAttribute("data-opt") === id ? "true" : "false");
      }
      if (priceEl) priceEl.textContent = v.price;
      if (wasEl && v.old) wasEl.textContent = v.old;
      if (saveEl && v.save) saveEl.textContent = v.save;
      if (addEl) addEl.setAttribute("data-add", v.add);
      if (row && v.row) {
        var name = row.querySelector('[data-cell="name"]');
        var pack = row.querySelector('[data-cell="pack"]');
        var days = row.querySelector('[data-cell="days"]');
        var role = row.querySelector('[data-cell="role"]');
        if (name) { name.textContent = v.row.name; name.setAttribute("href", v.row.href); }
        if (pack) pack.textContent = v.row.pack;
        if (days) days.textContent = v.row.days;
        if (role) role.textContent = v.row.role;
      }
    }

    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () { pick(this.getAttribute("data-opt")); });
      btns[i].addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(this.getAttribute("data-opt")); }
      });
    }
    var first = box.querySelector('[aria-checked="true"]');
    pick((first && first.getAttribute("data-opt")) || vars[0].id);
  }

  function boot() {
    var roots = document.querySelectorAll(".oc-pkg[data-pkg]");
    for (var i = 0; i < roots.length; i++) wire(roots[i]);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
