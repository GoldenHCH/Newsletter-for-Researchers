// The small bits of script on /connect and the landing page:
// - Copy buttons for text blocks. Each button names its block by id in
//   data-copy, and starts hidden, so without JS (or without clipboard access)
//   the text is simply selectable.
// - data-copy-text on a link or button: copy that text on the click, then let
//   the link open (Add to Grok copies the address, then opens grok.com in a new
//   tab). A data-note names a hint to show once it's copied. Buttons with
//   data-copy-text also start hidden.
// - data-track on a /connect button: send PostHog the anonymous
//   connect_clicked event with the app's name (docs/analytics/events.md).
//   PostHog is only on the page in a production build; elsewhere nothing is sent.
// - A link to /connect#chatgpt (or any id inside the folded "other apps"
//   section) unfolds it.
(function () {
  "use strict";

  function unfold() {
    var id = decodeURIComponent(location.hash.slice(1));
    var target = id && document.getElementById(id);
    var details = target && target.closest && target.closest("details");
    if (details && !details.open) {
      details.open = true;
      target.scrollIntoView();
    }
  }
  unfold();
  window.addEventListener("hashchange", unfold);

  document.addEventListener("click", function (event) {
    var tracked = event.target.closest && event.target.closest("[data-track]");
    if (tracked && window.posthog && typeof window.posthog.capture === "function") {
      window.posthog.capture("connect_clicked", { app: tracked.getAttribute("data-track") });
    }
  });

  if (!navigator.clipboard || !window.isSecureContext) return;

  var status = document.createElement("p");
  status.setAttribute("role", "status");
  status.style.cssText = "position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0)";
  document.body.appendChild(status);

  document.querySelectorAll("button[data-copy], button[data-copy-text]").forEach(function (button) {
    button.hidden = false;
  });

  document.addEventListener("click", function (event) {
    var el = event.target.closest && event.target.closest("[data-copy-text]");
    if (!el) return;
    var note = el.getAttribute("data-note") && document.getElementById(el.getAttribute("data-note"));
    navigator.clipboard.writeText(el.getAttribute("data-copy-text")).then(
      function () {
        if (note) note.hidden = false;
        if (el.tagName === "BUTTON") {
          var label = el.textContent;
          el.textContent = "Copied";
          setTimeout(function () {
            el.textContent = label;
          }, 2000);
        }
        status.textContent = "Copied to the clipboard.";
      },
      function () {
        // Clipboard refused: show the text in the note so it can be selected.
        if (note) {
          note.textContent = "Couldn’t copy. Select this instead: " + el.getAttribute("data-copy-text");
          note.hidden = false;
        }
        status.textContent = "Couldn’t copy.";
      }
    );
  });

  document.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("button[data-copy]");
    if (!button) return;
    var block = document.getElementById(button.getAttribute("data-copy"));
    if (!block) return;
    navigator.clipboard.writeText(block.textContent.trim()).then(
      function () {
        button.textContent = "Copied";
        status.textContent = "Copied to the clipboard.";
        setTimeout(function () {
          button.textContent = "Copy";
          status.textContent = "";
        }, 2000);
      },
      function () {
        // Clipboard refused: select the text so the reader can copy it.
        var range = document.createRange();
        range.selectNodeContents(block);
        var selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = "Couldn’t copy. The text is selected.";
      }
    );
  });
})();
