const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

const WIDGET_SCRIPT = fs.readFileSync("ui/dashboard-widgets.js", "utf8");
const INDEX_HTML = fs.readFileSync("ui/index.html", "utf8");

function createHarness(initialSnapshot = null) {
  const elements = new Map();
  const docHandlers = new Map();
  const winHandlers = new Map();
  let onStatsUpdate = null;

  const element = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        textContent: "",
        innerHTML: "",
        className: "",
        value: "",
        addEventListener: (name, cb) => {
          docHandlers.set(`${id}:${name}`, cb);
        },
      });
    }
    return elements.get(id);
  };

  const context = {
    document: {
      getElementById: (id) => element(id),
      addEventListener: (name, cb) => docHandlers.set(name, cb),
    },
    window: {
      addEventListener: (name, cb) => winHandlers.set(name, cb),
      __TAURI__: {
        event: {
          listen: (_name, cb) => {
            onStatsUpdate = cb;
          },
        },
        core: {
          invoke: async () => initialSnapshot,
        },
      },
    },
    globalThis: {},
  };
  context.globalThis = context;

  vm.runInNewContext(WIDGET_SCRIPT, context);

  return {
    api: context.DashboardWidgets,
    element,
    triggerDomReady: () => docHandlers.get("DOMContentLoaded")?.(),
    emitStatsUpdate: (payload) => onStatsUpdate?.({ payload }),
    emitWindowEvent: (name, detail) => winHandlers.get(name)?.({ detail }),
  };
}

test("Live Visitor Pulse handles empty, single-poll, rising, falling, steady, all-zero, and 0->positive histories without made-up values", () => {
  const { api } = createHarness();

  // Empty history
  const emptyTrend = api.computePulseTrend([]);
  assert.equal(emptyTrend.label, "Waiting");
  assert.equal(emptyTrend.tone, "neutral");
  assert.equal(emptyTrend.min, null);
  assert.equal(emptyTrend.max, null);
  assert.equal(emptyTrend.samples, 0);
  const emptySvg = api.buildSparklineMarkup([]);
  assert.match(emptySvg, /No history samples yet/);
  assert.doesNotMatch(emptySvg, /<polyline/);

  // Single poll
  const singleTrend = api.computePulseTrend([7]);
  assert.equal(singleTrend.label, "1st poll");
  assert.equal(singleTrend.tone, "neutral");
  assert.equal(singleTrend.min, 7);
  assert.equal(singleTrend.max, 7);
  assert.equal(singleTrend.samples, 1);
  const singleSvg = api.buildSparklineMarkup([7]);
  assert.match(singleSvg, /<circle/);
  assert.doesNotMatch(singleSvg, /<polyline/);
  assert.match(singleSvg, /1 poll recorded/);

  // Rising
  const upTrend = api.computePulseTrend([4, 6, 10]);
  assert.equal(upTrend.label, "+4 (+67%)");
  assert.equal(upTrend.tone, "up");
  assert.equal(upTrend.min, 4);
  assert.equal(upTrend.max, 10);
  assert.equal(upTrend.samples, 3);
  const upSvg = api.buildSparklineMarkup([4, 6, 10]);
  assert.match(upSvg, /<polyline class="pulse-spark-line" points="[^"]+"/);
  assert.match(upSvg, /<circle class="pulse-spark-dot"/);
  assert.doesNotMatch(upSvg, /NaN/);
  const ptsMatch = upSvg.match(/points="([^"]+)"/g);
  const linePts = ptsMatch[1].replace(/^points="/, "").replace(/"$/, "").trim().split(/\s+/);
  assert.equal(linePts.length, 3);

  // Falling
  const downTrend = api.computePulseTrend([10, 5]);
  assert.equal(downTrend.label, "-5 (-50%)");
  assert.equal(downTrend.tone, "down");

  // Steady non-zero
  const steadyTrend = api.computePulseTrend([5, 5, 5]);
  assert.equal(steadyTrend.label, "Steady (0)");
  assert.equal(steadyTrend.tone, "steady");
  assert.doesNotMatch(api.buildSparklineMarkup([5, 5, 5]), /NaN/);

  // All zero
  const zeroTrend = api.computePulseTrend([0, 0, 0]);
  assert.equal(zeroTrend.label, "Steady (0)");
  assert.equal(zeroTrend.tone, "steady");
  assert.doesNotMatch(api.buildSparklineMarkup([0, 0, 0]), /NaN/);

  // Zero-to-positive transition (no Infinity%)
  const fromZero = api.computePulseTrend([0, 4]);
  assert.equal(fromZero.label, "+4 vs prev");
  assert.equal(fromZero.tone, "up");
  assert.equal(fromZero.pct, null);
  assert.doesNotMatch(fromZero.label, /Infinity/);
});

test("Top Pages ranks paths, computes accurate share %, handles empty/zero/filter, and escapes HTML", () => {
  const { api, element, triggerDomReady, emitWindowEvent } = createHarness({
    active_site_id: "s1",
    sites: [
      {
        id: "s1",
        name: "Alpha",
        status: "connected",
        history: [3, 5],
        stats: {
          active_visitors: 5,
          top_pages: [
            { path: "/docs", views: 30 },
            { path: "/pricing", views: 30 },
            { path: "/", views: 40 },
            { path: "/blog", views: 10 },
            { path: "/about", views: 5 },
            { path: "/contact", views: 5 },
          ],
        },
      },
    ],
  });

  // Ranking & tie-break
  const vmSingle = api.deriveViewModel({
    active_site_id: "s1",
    sites: [
      {
        id: "s1",
        name: "Alpha",
        status: "connected",
        history: [3, 5],
        stats: {
          active_visitors: 5,
          top_pages: [
            { path: "/pricing", views: 30 },
            { path: "/docs", views: 30 },
            { path: "/", views: 40 },
            { path: "/blog", views: 10 },
            { path: "/about", views: 5 },
            { path: "/contact", views: 5 },
          ],
        },
      },
    ],
  });
  const ranked = api.deriveTopPagesData(vmSingle.topPages, "", 5);
  assert.equal(ranked.totalMatched, 6);
  assert.equal(ranked.totalViews, 120);
  assert.equal(ranked.items.length, 5);
  assert.deepEqual(
    Array.from(ranked.items.map((p) => p.path)),
    ["/", "/docs", "/pricing", "/blog", "/about"]
  );
  assert.equal(ranked.items[0].sharePct, 33); // 40 / 120 = 33.3%
  assert.equal(ranked.items[0].barPct, 100);
  assert.equal(ranked.items[1].sharePct, 25); // 30 / 120 = 25%

  // Empty top_pages
  const empty = api.deriveTopPagesData([], "");
  assert.equal(empty.items.length, 0);
  assert.equal(empty.totalMatched, 0);
  assert.equal(empty.totalViews, 0);

  // Zero-view pages (no NaN%)
  const zeroViews = api.deriveTopPagesData([{ path: "/", views: 0 }], "");
  assert.equal(zeroViews.items[0].sharePct, 0);
  assert.equal(zeroViews.items[0].barPct, 0);

  // Case-insensitive search filter
  const filtered = api.deriveTopPagesData(vmSingle.topPages, "PRIC");
  assert.equal(filtered.totalMatched, 1);
  assert.equal(filtered.items[0].path, "/pricing");
  assert.equal(filtered.hasFilter, true);

  // No-match filter
  const noMatch = api.deriveTopPagesData(vmSingle.topPages, "does-not-exist");
  assert.equal(noMatch.items.length, 0);
  assert.equal(noMatch.hasFilter, true);

  // XSS escaping in DOM output
  triggerDomReady();
  emitWindowEvent("vt:snapshot", {
    active_site_id: "s1",
    sites: [
      {
        id: "s1",
        name: "Alpha",
        status: "connected",
        history: [],
        stats: {
          active_visitors: 1,
          top_pages: [{ path: "/<script>alert(1)</script>", views: 12 }],
        },
      },
    ],
  });
  const listHtml = element("top-pages-widget-list").innerHTML;
  assert.doesNotMatch(listHtml, /<script>/);
  assert.match(listHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

  // Search filter DOM empty state
  emitWindowEvent("vt:search", "missing-route");
  assert.match(element("top-pages-widget-list").innerHTML, /No top pages match your search/);
  assert.equal(element("top-pages-widget-badge").textContent, "0 pages");
});

test("All Sites aggregates histories, active visitors, and top pages and updates on view switching", async () => {
  const siteA = {
    id: "a",
    name: "Site A",
    status: "connected",
    history: [2, 4, 6],
    last_updated_epoch_ms: 1000,
    stats: {
      active_visitors: 6,
      top_pages: [
        { path: "/", views: 50 },
        { path: "/docs", views: 20 },
      ],
    },
  };
  const siteB = {
    id: "b",
    name: "Site B",
    status: "demo",
    demo_mode: true,
    history: [1, 3],
    last_updated_epoch_ms: 2000,
    stats: {
      active_visitors: 3,
      top_pages: [
        { path: "/", views: 30 },
        { path: "/pricing", views: 40 },
      ],
    },
  };

  const { api, element, triggerDomReady, emitStatsUpdate, emitWindowEvent } = createHarness({
    active_site_id: "a",
    sites: [siteA, siteB],
  });

  // Verify pure aggregation helper
  const allVm = api.deriveViewModel({ active_site_id: "all", sites: [siteA, siteB] });
  assert.equal(allVm.activeVisitors, 9);
  assert.deepEqual(Array.from(allVm.history), [2, 5, 9]);
  assert.deepEqual(
    Array.from(allVm.topPages, (p) => ({ path: p.path, views: p.views })),
    [
      { path: "/", views: 80 },
      { path: "/pricing", views: 40 },
      { path: "/docs", views: 20 },
    ]
  );
  assert.equal(allVm.scopeLabel, "All Sites · 2 apps");
  assert.equal(allVm.status, "connected");

  // Initial load from get_dashboard_snapshot
  triggerDomReady();
  await new Promise(setImmediate);
  assert.equal(element("pulse-active-count").textContent, "6");
  assert.equal(element("pulse-scope-meta").textContent, "Site A");
  assert.equal(element("pulse-stat-min").textContent, "2");
  assert.equal(element("pulse-stat-peak").textContent, "6");
  assert.equal(element("pulse-stat-samples").textContent, "3 polls");
  assert.equal(element("top-pages-widget-badge").textContent, "2 pages");

  // Switch to All Sites via vt:snapshot
  emitWindowEvent("vt:snapshot", { active_site_id: "all", sites: [siteA, siteB] });
  assert.equal(element("pulse-active-count").textContent, "9");
  assert.equal(element("pulse-scope-meta").textContent, "All Sites · 2 apps");
  assert.equal(element("pulse-trend-pill").textContent, "+4 (+80%)");
  assert.equal(element("pulse-stat-min").textContent, "2");
  assert.equal(element("pulse-stat-peak").textContent, "9");
  assert.equal(element("top-pages-widget-badge").textContent, "3 pages");
  assert.match(element("top-pages-widget-list").innerHTML, /80/);

  // Update via stats:update back to Site B (no pages)
  emitStatsUpdate({
    active_site_id: "b",
    sites: [
      siteA,
      { ...siteB, history: [], stats: { active_visitors: 0, top_pages: [] } },
    ],
  });
  assert.equal(element("pulse-active-count").textContent, "0");
  assert.equal(element("pulse-trend-pill").textContent, "Waiting");
  assert.equal(element("pulse-stat-min").textContent, "—");
  assert.equal(element("pulse-stat-peak").textContent, "—");
  assert.equal(element("pulse-stat-samples").textContent, "0 polls");
  assert.match(element("top-pages-widget-list").innerHTML, /No top pages reported yet/);
});

test("index.html wires widget assets and preserves existing Launch Watch and dashboard elements", () => {
  const required = [
    'href="dashboard-widgets.css"',
    'src="dashboard-widgets.js"',
    'src="launch-watch.js"',
    'id="dashboard-widgets"',
    'id="widget-live-pulse"',
    'id="pulse-trend-pill"',
    'id="pulse-dot"',
    'id="pulse-active-count"',
    'id="pulse-scope-meta"',
    'id="pulse-sparkline"',
    'id="pulse-stat-min"',
    'id="pulse-stat-peak"',
    'id="pulse-stat-samples"',
    'id="widget-top-pages"',
    'id="top-pages-widget-badge"',
    'id="top-pages-widget-list"',
    'id="top-pages-widget-footer"',
    'id="launch-watch-title"',
    'id="launch-watch-primary"',
    'id="kpi-active"',
    'id="visitors-chart"',
    'id="pages-bars-visual"',
    'id="top-pages"',
    'id="visitor-feed"',
  ];

  for (const snippet of required) {
    assert.ok(INDEX_HTML.includes(snippet), `Expected ui/index.html to include ${snippet}`);
  }
});
