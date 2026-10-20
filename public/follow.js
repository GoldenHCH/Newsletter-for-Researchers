// Upgrades the email-code forms (src/followForm.js) to fetch. Every state's
// markup comes from the server; this only posts each form as JSON and swaps
// the returned fragment into its [data-follow-region]. Without JS, the same
// forms post normally and get a full page back.
(function () {
  "use strict";
  var NETWORK_ERROR = "Couldn’t send. Check your connection and try again.";

  function formJson(form) {
    var out = {};
    new FormData(form).forEach(function (value, key) {
      if (key === "doi") (out.doi = out.doi || []).push(value);
      else out[key] = value;
    });
    return JSON.stringify(out);
  }

  function startCountdowns(root) {
    root.querySelectorAll("[data-countdown]").forEach(function (button) {
      var label = button.textContent;
      var left = Number(button.getAttribute("data-countdown"));
      button.disabled = true;
      function tick() {
        if (left <= 0) {
          button.disabled = false;
          button.textContent = label;
          return;
        }
        button.textContent = label + " (" + left + "s)";
        left -= 1;
        setTimeout(tick, 1000);
      }
      tick();
    });
  }

  function showError(form, message) {
    var status = form.querySelector("[data-follow-status]");
    if (!status) {
      status = document.createElement("p");
      status.className = "error";
      status.setAttribute("role", "alert");
      status.setAttribute("data-follow-status", "");
      form.appendChild(status);
    }
    status.textContent = message;
  }

  document.addEventListener("submit", function (event) {
    var form = event.target;
    if (!form.matches || !form.matches("form[data-follow]")) return;
    var region = form.closest("[data-follow-region]");
    if (!region || !window.fetch) return;
    event.preventDefault();

    var button = form.querySelector('button[type="submit"]');
    var label = button && button.textContent;
    var fields = form.querySelectorAll("input:not([type=hidden]), textarea");
    if (button) {
      button.disabled = true;
      if (button.getAttribute("data-busy")) button.textContent = button.getAttribute("data-busy");
    }
    fields.forEach(function (f) { f.readOnly = true; });

    fetch(form.action, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: formJson(form),
      credentials: "same-origin",
    })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.redirect) {
          window.location.assign(data.redirect);
          return;
        }
        if (!data.html) throw new Error("no fragment");
        var tmp = document.createElement("div");
        tmp.innerHTML = data.html;
        var next = tmp.firstElementChild;
        region.replaceWith(next);
        startCountdowns(next);
        var focus = next.querySelector("[data-autofocus]");
        if (focus) focus.focus();
      })
      .catch(function () {
        if (button) {
          button.disabled = false;
          button.textContent = label;
        }
        fields.forEach(function (f) { f.readOnly = false; });
        showError(form, NETWORK_ERROR);
      });
  });
})();
