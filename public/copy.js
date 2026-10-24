// Copy buttons for the text blocks on /connect and the landing page. Each
// button names its block by id in data-copy. The buttons start hidden, so
// without JS (or without clipboard access) the text is simply selectable.
(function () {
  "use strict";
  if (!navigator.clipboard || !window.isSecureContext) return;

  var status = document.createElement("p");
  status.setAttribute("role", "status");
  status.style.cssText = "position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0)";
  document.body.appendChild(status);

  document.querySelectorAll("button[data-copy]").forEach(function (button) {
    button.hidden = false;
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
