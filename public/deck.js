// Arrows and dots for the example ideas on /about (src/indexPage.js). The cards
// already swipe and scroll-snap without this; it only shows the controls,
// moves to a card when one is pressed and marks the card in view.
(function () {
  "use strict";
  var deck = document.querySelector("[data-deck]");
  var nav = document.querySelector("[data-deck-nav]");
  if (!deck || !nav) return;

  var cards = Array.prototype.slice.call(deck.children);
  var dots = Array.prototype.slice.call(nav.querySelectorAll("[data-deck-dot]"));
  var prev = nav.querySelector('[data-deck-step="-1"]');
  var next = nav.querySelector('[data-deck-step="1"]');
  var current = 0;

  function show(i) {
    current = i;
    dots.forEach(function (dot, n) {
      if (n === i) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
    prev.disabled = i === 0;
    next.disabled = i === cards.length - 1;
  }

  function go(i) {
    i = Math.max(0, Math.min(cards.length - 1, i));
    deck.scrollTo({ left: cards[i].offsetLeft - cards[0].offsetLeft });
    show(i);
  }

  // The card whose left edge is nearest the deck's.
  function nearest() {
    var best = 0;
    var bestGap = Infinity;
    cards.forEach(function (card, n) {
      var gap = Math.abs(card.offsetLeft - cards[0].offsetLeft - deck.scrollLeft);
      if (gap < bestGap) {
        bestGap = gap;
        best = n;
      }
    });
    return best;
  }

  var frame = 0;
  deck.addEventListener("scroll", function () {
    if (frame) return;
    frame = requestAnimationFrame(function () {
      frame = 0;
      var i = nearest();
      if (i !== current) show(i);
    });
  }, { passive: true });

  nav.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-deck-dot")) go(Number(button.getAttribute("data-deck-dot")));
    else go(current + Number(button.getAttribute("data-deck-step")));
  });

  nav.hidden = false;
  show(nearest());
})();
