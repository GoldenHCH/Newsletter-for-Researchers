// Web analytics for the public pages: PostHog's browser snippet on /about and
// /connect only, so we can see which pages search visitors land on, where they
// came from and how fast the pages load.
//
// It is anonymous by design, so it runs without asking. cookieless_mode
// "always" means PostHog sets no cookie and uses no local or session storage;
// its servers count visitors with a daily hash and drop the IP address before
// storing the event. That needs "Enable cookieless tracking" on in the PostHog
// project (Settings > Project > Web analytics), or PostHog discards these
// events. person_profiles "never" keeps visitors from becoming people, and
// autocapture, session replay, heatmaps, surveys and feature flags are off.
// What is sent: $pageview, $pageleave, $web_vitals and, on /connect,
// connect_clicked (public/copy.js), each with the page URL, the referrer and
// the browser and device type. The privacy page (src/accountPages.js) says so.
//
// Someone who chose Allow on the consent banner (public/replay.js keeps the
// answer in localStorage as aw_consent) gets the full PostHog from that file
// on every page instead, so this snippet reads the answer and steps aside:
// one page never runs two copies. It only reads; it stores nothing.
//
// Only a production build gets the snippet (VERCEL_ENV=production with
// POSTHOG_PROJECT_TOKEN set). Previews, local builds and tests get nothing, so
// they never count as visits.

export const POSTHOG_DEFAULT_HOST = "https://us.i.posthog.com";

// Where public/replay.js keeps the consent banner's answer ("yes" or "no").
export const CONSENT_KEY = "aw_consent";

// posthog-js options, per https://posthog.com/docs/references/posthog-js/types/PostHogConfig.
export const WEB_ANALYTICS_OPTIONS = {
  defaults: "2026-08-30",
  cookieless_mode: "always",
  person_profiles: "never",
  capture_pageview: true,
  capture_pageleave: true,
  capture_performance: { web_vitals: true, network_timing: false },
  autocapture: false,
  rageclick: false,
  capture_dead_clicks: false,
  capture_heatmaps: false,
  capture_exceptions: false,
  disable_session_recording: true,
  disable_surveys: true,
  advanced_disable_flags: true,
};

// PostHog's HTML snippet, copied unchanged from
// https://posthog.com/docs/libraries/js (2026-11-26). It queues calls made
// before posthog-js loads, then loads /static/array.js from the asset host.
const SNIPPET =
  '!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],Object.defineProperty(u,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e}}),Object.defineProperty(u.people,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(){return u.toString(1)+".people (stub)"}}),o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);';

// The token and host that a production build should use, or null. A token
// that isn't a PostHog project token, or a host that isn't https, gives null
// rather than a broken or unsafe script.
export function webAnalyticsSettings(env = process.env) {
  if (env.VERCEL_ENV !== "production") return null;
  const token = env.POSTHOG_PROJECT_TOKEN?.trim();
  const host = (env.POSTHOG_HOST?.trim() || POSTHOG_DEFAULT_HOST).replace(/\/+$/, "");
  if (!token || !/^phc_[A-Za-z0-9_-]+$/.test(token)) return null;
  if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(host)) return null;
  return { token, host };
}

// The <script> for a page's <head>, or "" when there is nothing to send to.
// JSON.stringify writes the token and options; "<" is escaped so no value can
// close the script element.
export function webAnalyticsTag(settings = webAnalyticsSettings()) {
  if (!settings) return "";
  const options = JSON.stringify({ api_host: settings.host, ...WEB_ANALYTICS_OPTIONS }).replace(/</g, "\\u003c");
  return `<script>\n(function(){\ntry{if(localStorage.getItem(${JSON.stringify(CONSENT_KEY)})==="yes")return}catch(e){}\n${SNIPPET}\nposthog.init(${JSON.stringify(settings.token)}, ${options});\n})();\n</script>`;
}
