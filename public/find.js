// Narrows the author list on / as you type (src/indexPage.js). The field and
// the list come from the server; this only hides the entries that don't match
// and keeps the count honest. Without JS the whole list stays, by surname.
(function () {
  "use strict";
  var input = document.querySelector("[data-find]");
  var list = document.querySelector("[data-find-list]");
  var status = document.querySelector("[data-find-status]");
  var empty = document.querySelector("[data-find-empty]");
  if (!input || !list) return;

  // Lower case, accents off ("Melonçon" matches "meloncon"), curly quotes straight.
  function fold(text) {
    var s = String(text || "").toLowerCase();
    if (s.normalize) s = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return s.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  }

  var items = Array.prototype.map.call(list.children, function (li) {
    return { el: li, text: fold(li.textContent) };
  });
  var total = items.length;
  var allLabel = status ? status.textContent : "";
  var query = empty && empty.querySelector("[data-find-query]");

  function apply() {
    var words = fold(input.value).split(" ").filter(Boolean);
    var shown = 0;
    items.forEach(function (item) {
      var hit = words.every(function (w) { return item.text.indexOf(w) !== -1; });
      item.el.hidden = !hit;
      if (hit) shown += 1;
    });
    list.hidden = shown === 0;
    if (status) status.textContent = words.length ? shown + " of " + total + " authors" : allLabel;
    if (empty) {
      empty.hidden = shown > 0;
      if (query) query.textContent = input.value.trim();
    }
  }

  input.addEventListener("input", apply);
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter") event.preventDefault();
  });
  if (input.value) apply();
})();
