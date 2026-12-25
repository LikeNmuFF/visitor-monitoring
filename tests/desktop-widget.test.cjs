const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

const WIDGET_SCRIPT = fs.readFileSync("ui/dashboard-widgets.js", "utf8");
const SHELL_SCRIPT = fs.readFileSync("ui/desktop-widget.js", "utf8");
const PULSE_HTML = fs.readFileSync("ui/widget-pulse.html", "utf8");
const TOP_PAGES_HTML = fs.readFileSync("ui/widget-top-pages.html", "utf8");
const INDEX_HTML = fs.readFileSync("ui/index.html", "utf8");
const CAPABILITIES = JSON.parse(fs.readFileSync("src-tauri/capabilities/default.json", "utf8"));

function createWidgetHarness(widgetId, initialSnapshot, initialTheme = "light") {
  const elements = new Map();
  const docHandlers = new Map();
  const winHandlers = new Map();
  const tauriListeners = new Map();
  const invokeCalls = [];
  const storage = new Map([["vt_theme_mode", initialTheme]]);
  const rootAttrs = new Map();

  const makeEl = (id) => {
    const classes = new Set();
    const attrs = new Map();
    const handlers = new Map();
    return {
      id,
      textContent: "",
      innerHTML: "",
      className: "",
      title: "",
      value: "",
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) || null,
      addEventListener: (name, cb) => handlers.set(name, cb),
      trigger: async (name) => handlers.get(name)?.(),
    };
  };

  const element = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };

  const context = {
    document: {
      documentElement: {
        setAttribute: (k, v) => rootAttrs.set(k, String(v)),
        getAttribute: (k) => rootAttrs.get(k) || null,
      },
      body: {
        getAttribute: (k) => (k === "data-widget" ? widgetId : null),
      },
      getElementById: (id) => element(id),
      addEventListener: (name, cb) => {
        if (!docHandlers.has(name)) docHandlers.set(name, []);
        docHandlers.get(name).push(cb);
      },
    },
    window: {
      addEventListener: (name, cb) => {
        if (!winHandlers.has(name)) winHandlers.set(name, []);
        winHandlers.get(name).push(cb);
      },
      __TAURI__: {
        event: {
          listen: (name, cb) => {
            if (!tauriListeners.has(name)) tauriListeners.set(name, []);
            tauriListeners.get(name).push(cb);
          },
        },
        core: {
          invoke: async (cmd, args) => {
            invokeCalls.push({ cmd, args });
            if (cmd === "get_dashboard_snapshot") return initialSnapshot;
            if (cmd === "set_desktop_widget_pin") {
              return {
                pulse: { visible: true, always_on_top: args.widgetId === "pulse" ? args.alwaysOnTop : false },
                top_pages: { visible: true, always_on_top: args.widgetId === "top_pages" ? args.alwaysOnTop : false },
              };
            }
            return null;
          },
        },
      },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    globalThis: {},
  };
  context.globalThis = context;

  vm.runInNewContext(WIDGET_SCRIPT, context);
  vm.runInNewContext(SHELL_SCRIPT, context);

  return {
    element,
    invokeCalls,
    rootAttrs,
    storage,
    triggerDomReady: () => (docHandlers.get("DOMContentLoaded") || []).forEach((cb) => cb()),
    emitTauri: (name, payload) => (tauriListeners.get(name) || []).forEach((cb) => cb({ payload })),
    emitStorage: (key, newValue) => {
      if (newValue === null) storage.delete(key);
      else storage.set(key, newValue);
      (winHandlers.get("storage") || []).forEach((cb) => cb({ key, newValue }));
    },
  };
}

test("Desktop Pulse widget syncs stats, theme, pin, open, and close actions", async () => {
  const snap = {
    active_site_id: "s1",
    desktop_widgets: {
      pulse: { visible: true, always_on_top: true },
      top_pages: { visible: true, always_on_top: false },
    },
    sites: [
      {
        id: "s1",
        name: "Portfolio",
        status: "connected",
        history: [4, 7],
        stats: { active_visitors: 7, top_pages: [{ path: "/", views: 20 }] },
      },
    ],
  };

  const h = createWidgetHarness("pulse", snap, "dark");
  h.triggerDomReady();
  await new Promise(setImmediate);

  assert.equal(h.rootAttrs.get("data-theme"), "dark");
  assert.equal(h.element("pulse-active-count").textContent, "7");
  assert.equal(h.element("pulse-trend-pill").textContent, "+3 (+75%)");
  assert.equal(h.element("dw-pin-btn").classList.contains("is-pinned"), true);
  assert.equal(h.element("dw-pin-btn").getAttribute("aria-pressed"), "true");

  // Theme sync via storage event & Tauri theme:changed event
  h.emitStorage("vt_theme_mode", "light");
  assert.equal(h.rootAttrs.get("data-theme"), "light");
  h.emitTauri("theme:changed", "dark");
  assert.equal(h.rootAttrs.get("data-theme"), "dark");

  // Pin toggle invokes set_desktop_widget_pin with false
  await h.element("dw-pin-btn").trigger("click");
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.invokeCalls.find((c) => c.cmd === "set_desktop_widget_pin"))),
    { cmd: "set_desktop_widget_pin", args: { widgetId: "pulse", alwaysOnTop: false } }
  );
  assert.equal(h.element("dw-pin-btn").classList.contains("is-pinned"), false);

  // Open dashboard button
  await h.element("dw-open-btn").trigger("click");
  assert.ok(h.invokeCalls.some((c) => c.cmd === "open_main_dashboard"));

  // Hide button invokes toggle_desktop_widget with visible: false
  await h.element("dw-close-btn").trigger("click");
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.invokeCalls.find((c) => c.cmd === "toggle_desktop_widget"))),
    { cmd: "toggle_desktop_widget", args: { widgetId: "pulse", visible: false } }
  );
});

test("Desktop Top Pages widget supports All Sites and handles empty data without made-up values", async () => {
  const h = createWidgetHarness("top_pages", {
    active_site_id: "all",
    desktop_widgets: {
      pulse: { visible: true, always_on_top: false },
      top_pages: { visible: true, always_on_top: false },
    },
    sites: [
      { id: "a", name: "A", status: "connected", history: [], stats: { active_visitors: 0, top_pages: [{ path: "/", views: 10 }] } },
      { id: "b", name: "B", status: "demo", history: [], stats: { active_visitors: 0, top_pages: [{ path: "/", views: 15 }, { path: "/docs", views: 25 }] } },
    ],
  });

  h.triggerDomReady();
  await new Promise(setImmediate);

  assert.equal(h.element("top-pages-widget-badge").textContent, "2 pages");
  assert.match(h.element("top-pages-widget-list").innerHTML, /\/docs/);
  assert.match(h.element("top-pages-widget-list").innerHTML, /25/);

  // Empty data update
  h.emitTauri("stats:update", {
    active_site_id: "a",
    desktop_widgets: { pulse: { visible: true, always_on_top: false }, top_pages: { visible: true, always_on_top: false } },
    sites: [{ id: "a", name: "A", status: "connecting", history: [], stats: { active_visitors: 0, top_pages: [] } }],
  });
  assert.equal(h.element("top-pages-widget-badge").textContent, "0 pages");
  assert.match(h.element("top-pages-widget-list").innerHTML, /No top pages reported yet/);
});

test("Desktop widget HTML entrypoints, main dashboard controls, and Tauri capabilities are wired properly", () => {
  assert.ok(CAPABILITIES.windows.includes("main"));
  assert.ok(CAPABILITIES.windows.includes("widget-pulse"));
  assert.ok(CAPABILITIES.windows.includes("widget-top-pages"));
  assert.ok(CAPABILITIES.permissions.includes("core:window:allow-start-dragging"));

  for (const snippet of [
    'data-widget="pulse"',
    "data-tauri-drag-region",
    'src="dashboard-widgets.js"',
    'src="desktop-widget.js"',
    'id="pulse-active-count"',
    'id="pulse-sparkline"',
    'id="dw-pin-btn"',
    'id="dw-open-btn"',
    'id="dw-close-btn"',
  ]) {
    assert.ok(PULSE_HTML.includes(snippet), `widget-pulse.html missing ${snippet}`);
  }

  for (const snippet of [
    'data-widget="top_pages"',
    "data-tauri-drag-region",
    'src="dashboard-widgets.js"',
    'src="desktop-widget.js"',
    'id="top-pages-widget-list"',
    'id="top-pages-widget-badge"',
    'id="dw-pin-btn"',
    'id="dw-open-btn"',
    'id="dw-close-btn"',
  ]) {
    assert.ok(TOP_PAGES_HTML.includes(snippet), `widget-top-pages.html missing ${snippet}`);
  }

  for (const snippet of [
    'id="sidebar-widget-pulse"',
    'id="sidebar-widget-top-pages"',
    'id="sidebar-widgets-reset"',
    'id="popout-widget-pulse"',
    'id="popout-widget-top-pages"',
  ]) {
    assert.ok(INDEX_HTML.includes(snippet), `index.html missing ${snippet}`);
  }
});
