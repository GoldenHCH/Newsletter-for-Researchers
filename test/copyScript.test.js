import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, it, expect } from "vitest";
import { CONNECT_APPS } from "../src/connectPage.js";

// public/copy.js runs in the browser. These tests run it against a tiny fake
// page holding just /connect's tab bar and panels, to check which tab shows
// and what it sends PostHog. The clipboard part needs a real browser, so the
// fake has no navigator.clipboard and the script stops before it.
const SCRIPT = readFileSync(new URL("../public/copy.js", import.meta.url), "utf8");

function element(attrs = {}) {
  const listeners = {};
  const el = {
    attrs: { ...attrs },
    hidden: false,
    tabIndex: 0,
    focused: false,
    scrolled: false,
    classes: new Set(),
    getAttribute: (name) => el.attrs[name] ?? null,
    setAttribute: (name, value) => {
      el.attrs[name] = String(value);
    },
    addEventListener: (type, fn) => {
      (listeners[type] ??= []).push(fn);
    },
    fire: (type, event = {}) => {
      for (const fn of listeners[type] ?? []) fn({ target: el, preventDefault() {}, ...event });
    },
    closest: (selector) => (selector === '[role="tab"]' && el.attrs.role === "tab" ? el : null),
    focus: () => {
      el.focused = true;
    },
    scrollIntoView: () => {
      el.scrolled = true;
    },
    classList: { add: (name) => el.classes.add(name) },
  };
  return el;
}

function page(hash = "") {
  const tabs = CONNECT_APPS.map(({ id }) => element({ role: "tab", "aria-controls": id, "aria-selected": "false", "data-app": id }));
  const panels = Object.fromEntries(CONNECT_APPS.map(({ id }) => [id, element({ id })]));
  const wrapper = element();
  const tablist = element();
  tablist.hidden = true;
  tablist.parentNode = wrapper;
  tablist.querySelectorAll = () => tabs;
  const captured = [];
  const replaced = [];
  const windowListeners = {};
  const document = {
    querySelector: (selector) => (selector === ".app-tabs" ? tablist : null),
    querySelectorAll: () => [],
    getElementById: (id) => panels[id] ?? null,
    addEventListener() {},
  };
  const window = {
    posthog: { capture: (name, properties) => captured.push([name, properties]) },
    addEventListener: (type, fn) => {
      (windowListeners[type] ??= []).push(fn);
    },
  };
  const location = { hash };
  const history = { replaceState: (_state, _title, url) => replaced.push(url) };
  runInNewContext(SCRIPT, { window, document, location, history, navigator: {} });
  const shown = () => Object.keys(panels).filter((id) => !panels[id].hidden);
  const selected = () => tabs.filter((tab) => tab.attrs["aria-selected"] === "true").map((tab) => tab.attrs["data-app"]);
  const hashchange = (next) => {
    location.hash = next;
    for (const fn of windowListeners.hashchange ?? []) fn();
  };
  return { tabs, tablist, wrapper, captured, replaced, shown, selected, hashchange };
}

describe("/connect app tabs (public/copy.js)", () => {
  it("shows the tab bar and the first app's steps, and sends nothing on load", () => {
    const p = page();
    expect(p.tablist.hidden).toBe(false);
    expect(p.wrapper.classes.has("tabs-on")).toBe(true);
    expect(p.shown()).toEqual(["chatgpt"]);
    expect(p.selected()).toEqual(["chatgpt"]);
    expect(p.tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    expect(p.tablist.scrolled).toBe(false);
    expect(p.captured).toEqual([]);
  });

  it("opens the tab the address names, so /connect#cursor shows Cursor", () => {
    const p = page("#cursor");
    expect(p.shown()).toEqual(["cursor"]);
    expect(p.tablist.scrolled).toBe(true);
    p.hashchange("#grok");
    expect(p.shown()).toEqual(["grok"]);
    expect(p.captured).toEqual([]);
  });

  it("switches tabs on a click and sends connect_app_chosen with the app's id", () => {
    const p = page();
    const grok = p.tabs[4];
    p.tablist.fire("click", { target: grok });
    expect(p.shown()).toEqual(["grok"]);
    expect(p.selected()).toEqual(["grok"]);
    expect(grok.focused).toBe(true);
    expect(p.replaced).toEqual(["#grok"]);
    expect(p.captured).toEqual([["connect_app_chosen", { app: "grok" }]]);
  });

  it("moves between tabs with the arrow keys, Home and End, wrapping at the ends", () => {
    const p = page();
    p.tablist.fire("keydown", { target: p.tabs[0], key: "ArrowLeft" });
    expect(p.shown()).toEqual(["grok"]);
    p.tablist.fire("keydown", { target: p.tabs[4], key: "ArrowRight" });
    expect(p.shown()).toEqual(["chatgpt"]);
    p.tablist.fire("keydown", { target: p.tabs[0], key: "End" });
    p.tablist.fire("keydown", { target: p.tabs[4], key: "Home" });
    p.tablist.fire("keydown", { target: p.tabs[0], key: "Enter" });
    expect(p.shown()).toEqual(["chatgpt"]);
    expect(p.captured.map(([, properties]) => properties.app)).toEqual(["grok", "chatgpt", "grok", "chatgpt"]);
  });
});
