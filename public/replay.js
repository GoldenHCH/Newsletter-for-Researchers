// PostHog in the browser: session replay, page views and autocaptured clicks,
// on every page of afterword.fyi, but only for people who say yes. The server
// pages load this file from layout() (src/site.js) and the web app from
// app/src/index.html. Same project as the server-side events
// (src/analytics.js); the project token is public by design. Replay is
// switched on in the PostHog project settings, and PostHog masks what people
// type into form fields by default.
//
// One answer covers every browser copy of PostHog that sets a cookie:
// - Server pages: this file loads PostHog after a yes.
// - The web app loads this file with data-posthog="app". Here it only asks;
//   the app's AnalyticsService (app/src/app/core/services) starts its own
//   PostHog once aw_consent is "yes", and hears a new answer through the
//   aw-consent event on window.
// - /about and /connect also carry the cookieless page-visit snippet
//   (src/webAnalytics.js), which needs no consent. It steps aside when
//   aw_consent is already "yes", so a page never runs two copies.
//
// Consent comes first. Until someone clicks Allow on the banner below,
// PostHog's script isn't even fetched and no ph_ cookie is set. The choice is
// kept in localStorage under aw_consent ("yes" or "no") so we ask once. A
// button marked data-consent-reset (the privacy page has one) forgets the
// choice, clears PostHog's cookie and storage, and asks again.
//
// It stays off on localhost so local runs don't fill the project with
// recordings. The privacy page (src/accountPages.js) describes all of this,
// so change it with this file.
(function () {
  "use strict";
  var host = location.hostname;
  if (host === "localhost" || /\.localhost$/.test(host)) return;

  var TOKEN = "phc_s7CqURxegXy5zJCH24nVm5PXzkgoy9f6EGZNAu8WzuyM";
  var KEY = "aw_consent";
  var memory = null; // the choice, when localStorage is blocked
  var loaded = false;
  var script = document.currentScript;
  var appMode = !!script && script.getAttribute("data-posthog") === "app";

  // Tell the page the answer (the web app listens for it).
  function announce(choice) {
    try { window.dispatchEvent(new CustomEvent("aw-consent", { detail: { choice: choice } })); } catch (e) {}
  }

  function readChoice() {
    try { return localStorage.getItem(KEY) || memory; } catch (e) { return memory; }
  }
  function saveChoice(value) {
    memory = value;
    try {
      if (value) localStorage.setItem(KEY, value);
      else localStorage.removeItem(KEY);
    } catch (e) {}
  }

  function loadPostHog() {
    // The web app starts PostHog itself. And where the cookieless snippet is
    // already running (someone said yes on /about or /connect mid-visit), a
    // second copy would count the page twice, so the full one starts on the
    // next page, where that snippet steps aside.
    if (loaded || appMode || window.posthog) return;
    loaded = true;
    // PostHog's loader snippet (https://posthog.com/docs/libraries/js): a stub
    // that queues calls until array.js from PostHog's CDN has loaded.
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog&&window.posthog.__loaded)||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags on onFeatureFlags onSessionId identify setPersonProperties group resetGroups reset get_distinct_id get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException get_property getSessionProperty opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);

    window.posthog.init(TOKEN, {
      api_host: "https://us.i.posthog.com",
      // The 2025-05-24 defaults count page views on history changes too, so
      // moves between the web app's routes are page views without extra code.
      defaults: "2025-05-24",
      person_profiles: "identified_only",
    });
  }

  // Delete PostHog's cookies (set on this host and on the parent domain) and
  // its storage keys. Run on every page without a yes, so nothing lingers
  // after someone changes their mind.
  function clearPostHog() {
    var parent = host.split(".").slice(-2).join(".");
    document.cookie.split(";").forEach(function (c) {
      var name = c.split("=")[0].trim();
      if (name.indexOf("ph_") !== 0 && name.indexOf("__ph") !== 0) return;
      document.cookie = name + "=; Max-Age=0; path=/";
      document.cookie = name + "=; Max-Age=0; path=/; domain=." + parent;
    });
    [window.localStorage, window.sessionStorage].forEach(function (store) {
      try {
        Object.keys(store).forEach(function (k) { if (k.indexOf("ph_") === 0 || k.indexOf("__ph") === 0) store.removeItem(k); });
      } catch (e) {}
    });
  }

  // The banner carries its own styles, so it looks the same on the server
  // pages and in the web app. Tokens are DESIGN.md's; both buttons have the
  // same weight, so saying no is as easy as saying yes. It goes dark only
  // where the page itself does: the server pages follow the system theme,
  // the web app is light only.
  function pageIsDark() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches &&
        /dark/.test(getComputedStyle(document.documentElement).colorScheme);
    } catch (e) { return false; }
  }
  var CSS =
    ".aw-consent{--c-bg:#F1F3F6;--c-text:#1A1F27;--c-muted:#556070;--c-ink:#1C3A8E;--c-border:#6A7C96;--c-ruling:#C7D5EA;" +
    "position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:var(--c-bg);border-top:1px solid var(--c-ruling);" +
    "color:var(--c-text);font:400 15px/22px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;padding:16px}" +
    ".aw-consent--dark{--c-bg:#18202A;--c-text:#E7EAEF;--c-muted:#9BA6B5;--c-ink:#93B2FF;--c-border:#5E6E84;--c-ruling:#26324A}" +
    ".aw-consent__in{max-width:640px;margin:0 auto}" +
    ".aw-consent p{margin:0}" +
    ".aw-consent a{color:var(--c-ink);text-decoration:underline}" +
    ".aw-consent__row{display:flex;gap:12px;margin-top:12px}" +
    ".aw-consent button{flex:1 1 0;min-height:44px;padding:0 20px;border:1px solid var(--c-border);border-radius:3px;background:transparent;" +
    "color:var(--c-ink);font:600 16px/20px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;cursor:pointer}" +
    ".aw-consent button:focus-visible{outline:2px solid var(--c-ink);outline-offset:2px}" +
    "@media (min-width:600px){.aw-consent__row{justify-content:flex-start}.aw-consent button{flex:0 0 auto}}";

  var banner = null;

  function hideBanner() {
    if (banner) banner.remove();
    banner = null;
  }

  function showBanner() {
    if (banner) return;
    if (!document.getElementById("aw-consent-css")) {
      var style = document.createElement("style");
      style.id = "aw-consent-css";
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    banner = document.createElement("section");
    banner.className = pageIsDark() ? "aw-consent aw-consent--dark" : "aw-consent";
    banner.setAttribute("aria-label", "Cookie choice");
    banner.innerHTML =
      '<div class="aw-consent__in">' +
      "<p>May we record your visits? With your OK, PostHog records what you see and click here, never what you type, so we can find what’s confusing. It sets an analytics cookie. " +
      '<a href="/privacy#cookies">Privacy and cookies</a></p>' +
      '<div class="aw-consent__row"><button type="button" data-consent="yes">Allow</button>' +
      '<button type="button" data-consent="no">No thanks</button></div></div>';
    banner.addEventListener("click", function (event) {
      var button = event.target.closest && event.target.closest("button[data-consent]");
      if (!button) return;
      var yes = button.getAttribute("data-consent") === "yes";
      saveChoice(yes ? "yes" : "no");
      hideBanner();
      announce(yes ? "yes" : "no");
      if (!yes) return;
      loadPostHog();
      // The yes itself is an event (docs/analytics/events.md); the web app
      // sends its own. A no sends nothing.
      if (!appMode && window.posthog && typeof window.posthog.capture === "function") {
        window.posthog.capture("consent_allowed", { surface: "page" });
      }
    });
    document.body.appendChild(banner);
  }

  // The privacy page's "Change your choice" button starts hidden, so it only
  // shows where this script runs.
  function wireResetButtons() {
    document.querySelectorAll("button[data-consent-reset]").forEach(function (button) {
      button.hidden = false;
    });
    document.addEventListener("click", function (event) {
      var button = event.target.closest && event.target.closest("button[data-consent-reset]");
      if (!button) return;
      saveChoice(null);
      if (loaded) {
        // PostHog is running on this page and would write its cookie straight
        // back, so stop it, then start over on a fresh page that asks again.
        window.posthog.opt_out_capturing();
        window.posthog.set_config({ disable_persistence: true });
        clearPostHog();
        location.reload();
        return;
      }
      clearPostHog();
      showBanner();
    });
  }

  function start() {
    wireResetButtons();
    var choice = readChoice();
    if (choice === "yes") return loadPostHog();
    clearPostHog();
    if (choice !== "no") showBanner();
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();
