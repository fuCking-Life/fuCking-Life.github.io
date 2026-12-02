// /hyd/: ISO date select, window tabs, and sector rows. The page is static HTML.
(function () {
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.hyd-tabs [role="tab"]'));
  function selectTab(id) {
    tabs.forEach(function (tab) {
      var on = tab.id === id;
      tab.setAttribute("aria-selected", on ? "true" : "false");
      var panel = document.getElementById(tab.getAttribute("aria-controls"));
      if (panel) {
        if (on) panel.removeAttribute("hidden");
        else panel.setAttribute("hidden", "");
      }
    });
  }
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () { selectTab(tab.id); });
  });

  document.addEventListener("click", function (event) {
    var btn = event.target.closest(".sector-btn");
    if (!btn) return;
    var id = btn.getAttribute("aria-controls");
    var row = id ? document.getElementById(id) : null;
    if (!row) return;
    var open = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", open ? "false" : "true");
    if (open) {
      row.setAttribute("hidden", "");
      btn.closest("tr").classList.remove("is-open");
    } else {
      row.removeAttribute("hidden");
      btn.closest("tr").classList.add("is-open");
    }
  });

  if (location.hash) {
    var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) {
      var panel = target.closest(".hyd-panel");
      if (panel && panel.id) {
        var tab = document.querySelector('.hyd-tabs [aria-controls="' + panel.id + '"]');
        if (tab) selectTab(tab.id);
      }
      var btn = target.querySelector(".sector-btn");
      if (btn && btn.getAttribute("aria-expanded") !== "true") btn.click();
      try { target.scrollIntoView({ block: "nearest" }); } catch (e) {}
    }
  }
})();
