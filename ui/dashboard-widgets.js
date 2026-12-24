(() => {
  "use strict";

  const ALL_SITES_ID = "all";
  const MAX_HISTORY = 24;
  const MAX_TOP_PAGES = 5;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toNonNegInt(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return 0;
    return Math.max(0, Math.round(num));
  }

  function formatNumber(value) {
    return toNonNegInt(value).toLocaleString();
  }

  function sanitizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    const cleaned = [];
    for (const item of raw) {
      const num = Number(item);
      if (Number.isFinite(num) && num >= 0) {
        cleaned.push(Math.round(num));
      }
    }
    return cleaned.slice(-MAX_HISTORY);
  }

  function mergeTopPages(siteList) {
    const pageMap = new Map();
    for (const site of siteList) {
      const pages = Array.isArray(site?.stats?.top_pages) ? site.stats.top_pages : [];
      for (const entry of pages) {
        if (!entry || typeof entry !== "object") continue;
        const rawPath = typeof entry.path === "string" ? entry.path.trim() : "";
        const path = rawPath || "/";
        const views = toNonNegInt(entry.views);
        pageMap.set(path, (pageMap.get(path) || 0) + views);
      }
    }
    return Array.from(pageMap.entries())
      .map(([path, views]) => ({ path, views }))
      .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path));
  }

  function combineHistories(siteList) {
    const histories = siteList.map((site) => sanitizeHistory(site?.history));
    const maxLen = Math.min(MAX_HISTORY, Math.max(0, ...histories.map((h) => h.length)));
    if (maxLen === 0) return [];
    const combined = [];
    for (let i = 0; i < maxLen; i += 1) {
      const offsetFromEnd = maxLen - 1 - i;
      let sum = 0;
      for (const h of histories) {
        const idx = h.length - 1 - offsetFromEnd;
        if (idx >= 0) sum += h[idx];
      }
      combined.push(sum);
    }
    return combined;
  }

  function deriveViewModel(snapshot) {
    const sites = Array.isArray(snapshot?.sites) ? snapshot.sites : [];
    if (!sites.length) {
      return {
        hasData: false,
        activeVisitors: 0,
        history: [],
        topPages: [],
        status: "connecting",
        siteCount: 0,
        scopeLabel: "No apps configured",
        lastUpdatedMs: 0,
      };
    }

    const activeId = snapshot.active_site_id;
    if (activeId === ALL_SITES_ID) {
      const activeVisitors = sites.reduce(
        (sum, site) => sum + toNonNegInt(site?.stats?.active_visitors),
        0
      );
      const history = combineHistories(sites);
      const topPages = mergeTopPages(sites);
      const lastUpdatedMs = Math.max(
        0,
        ...sites.map((site) => toNonNegInt(site?.last_updated_epoch_ms))
      );

      const errorSites = sites.filter((s) => s?.status === "error");
      const healthySites = sites.filter(
        (s) => s?.status === "connected" || s?.status === "demo"
      );

      let status = "connecting";
      if (healthySites.length > 0 && errorSites.length === 0) {
        status = healthySites.every((s) => Boolean(s?.demo_mode) || s?.status === "demo")
          ? "demo"
          : "connected";
      } else if (errorSites.length > 0 && healthySites.length === 0) {
        status = "error";
      } else if (healthySites.length > 0) {
        status = "connected";
      }

      return {
        hasData: true,
        activeVisitors,
        history,
        topPages,
        status,
        siteCount: sites.length,
        scopeLabel: `All Sites · ${sites.length} ${sites.length === 1 ? "app" : "apps"}`,
        lastUpdatedMs,
      };
    }

    const site = sites.find((s) => s?.id === activeId) || sites[0];
    const validStatuses = new Set(["connected", "demo", "error", "connecting"]);
    const status = validStatuses.has(site?.status) ? site.status : "connecting";

    return {
      hasData: true,
      activeVisitors: toNonNegInt(site?.stats?.active_visitors),
      history: sanitizeHistory(site?.history),
      topPages: mergeTopPages([site]),
      status,
      siteCount: 1,
      scopeLabel: typeof site?.name === "string" && site.name.trim() ? site.name.trim() : "Tracked App",
      lastUpdatedMs: toNonNegInt(site?.last_updated_epoch_ms),
    };
  }

  function computePulseTrend(history) {
    const samples = Array.isArray(history) ? history : [];
    if (samples.length === 0) {
      return { label: "Waiting", tone: "neutral", delta: null, pct: null, min: null, max: null, samples: 0 };
    }
    if (samples.length === 1) {
      return {
        label: "1st poll",
        tone: "neutral",
        delta: null,
        pct: null,
        min: samples[0],
        max: samples[0],
        samples: 1,
      };
    }

    const latest = samples[samples.length - 1];
    const prev = samples[samples.length - 2];
    const delta = latest - prev;
    const pct = prev > 0 ? Math.round((delta / prev) * 100) : null;
    const min = Math.min(...samples);
    const max = Math.max(...samples);

    if (delta > 0) {
      return {
        label: pct !== null ? `+${delta} (+${pct}%)` : `+${delta} vs prev`,
        tone: "up",
        delta,
        pct,
        min,
        max,
        samples: samples.length,
      };
    }
    if (delta < 0) {
      return {
        label: pct !== null ? `${delta} (${pct}%)` : `${delta} vs prev`,
        tone: "down",
        delta,
        pct,
        min,
        max,
        samples: samples.length,
      };
    }
    return {
      label: "Steady (0)",
      tone: "steady",
      delta: 0,
      pct: prev > 0 ? 0 : null,
      min,
      max,
      samples: samples.length,
    };
  }

  function fmtCoord(n) {
    return Number(n.toFixed(2));
  }

  function buildSparklineMarkup(history) {
    const samples = Array.isArray(history) ? history : [];
    if (samples.length === 0) {
      return '<div class="widget-empty">No history samples yet. Sparkline appears once polling starts.</div>';
    }

    const width = 280;
    const height = 68;
    const padX = 8;
    const padY = 10;

    if (samples.length === 1) {
      const val = samples[0];
      const cx = width / 2;
      const cy = val === 0 ? height - padY : height / 2;
      const ariaLabel = `Active visitors sparkline with 1 poll recorded, latest ${formatNumber(val)}`;
      return [
        `<svg class="pulse-sparkline-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">`,
        `<line class="pulse-spark-guide" x1="${padX}" y1="${fmtCoord(cy)}" x2="${width - padX}" y2="${fmtCoord(cy)}" />`,
        `<circle class="pulse-spark-dot" cx="${fmtCoord(cx)}" cy="${fmtCoord(cy)}" r="4" />`,
        "</svg>",
        '<div class="pulse-single-caption">1 poll recorded &middot; trend starts on next poll</div>',
      ].join("");
    }

    const min = Math.min(...samples);
    const max = Math.max(...samples);
    const span = max - min;
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;
    const baselineY = height - padY;

    const coords = samples.map((val, i) => {
      const x = padX + (i / (samples.length - 1)) * plotW;
      const y = span === 0 ? (max === 0 ? baselineY : height / 2) : padY + (1 - (val - min) / span) * plotH;
      return { x, y };
    });

    const linePoints = coords.map((pt) => `${fmtCoord(pt.x)},${fmtCoord(pt.y)}`).join(" ");
    const first = coords[0];
    const last = coords[coords.length - 1];
    const areaPoints = [
      `${fmtCoord(first.x)},${fmtCoord(baselineY)}`,
      linePoints,
      `${fmtCoord(last.x)},${fmtCoord(baselineY)}`,
    ].join(" ");
    const midY = fmtCoord(padY + plotH / 2);
    const ariaLabel = `Active visitors sparkline across ${samples.length} polls, ranging from ${formatNumber(min)} to ${formatNumber(max)}, latest ${formatNumber(samples[samples.length - 1])}`;

    return [
      `<svg class="pulse-sparkline-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">`,
      "<defs>",
      '<linearGradient id="pulse-spark-grad" x1="0" y1="0" x2="0" y2="1">',
      '<stop offset="0%" stop-color="var(--chart-area-top)" />',
      '<stop offset="100%" stop-color="var(--chart-area-bot)" />',
      "</linearGradient>",
      "</defs>",
      `<line class="pulse-spark-guide" x1="${padX}" y1="${midY}" x2="${width - padX}" y2="${midY}" />`,
      `<line class="pulse-spark-guide" x1="${padX}" y1="${fmtCoord(baselineY)}" x2="${width - padX}" y2="${fmtCoord(baselineY)}" />`,
      `<polygon class="pulse-spark-area" points="${areaPoints}" />`,
      `<polyline class="pulse-spark-line" points="${linePoints}" />`,
      `<circle class="pulse-spark-dot" cx="${fmtCoord(last.x)}" cy="${fmtCoord(last.y)}" r="3.8" />`,
      "</svg>",
    ].join("");
  }

  function deriveTopPagesData(topPages, searchFilter, limit = MAX_TOP_PAGES) {
    const raw = Array.isArray(topPages) ? topPages : [];
    const q = typeof searchFilter === "string" ? searchFilter.trim().toLowerCase() : "";
    const filtered = q
      ? raw.filter((entry) => String(entry?.path || "").toLowerCase().includes(q))
      : raw;

    const totalMatched = filtered.length;
    const totalViews = filtered.reduce((sum, entry) => sum + toNonNegInt(entry?.views), 0);
    const items = filtered.slice(0, limit).map((entry, idx) => ({
      rank: idx + 1,
      path: typeof entry?.path === "string" && entry.path.trim() ? entry.path.trim() : "/",
      views: toNonNegInt(entry?.views),
      sharePct: 0,
      barPct: 0,
    }));

    const maxViews = items.length ? Math.max(...items.map((item) => item.views)) : 0;
    for (const item of items) {
      item.sharePct = totalViews > 0 ? Math.round((item.views / totalViews) * 100) : 0;
      item.barPct = item.views > 0 && maxViews > 0 ? Math.max(4, Math.round((item.views / maxViews) * 100)) : 0;
    }

    return {
      items,
      totalMatched,
      totalAll: raw.length,
      totalViews,
      hasFilter: Boolean(q),
    };
  }

  function getDom() {
    if (typeof document === "undefined") return null;
    return {
      activeCount: document.getElementById("pulse-active-count"),
      scopeMeta: document.getElementById("pulse-scope-meta"),
      dot: document.getElementById("pulse-dot"),
      trendPill: document.getElementById("pulse-trend-pill"),
      sparkline: document.getElementById("pulse-sparkline"),
      statMin: document.getElementById("pulse-stat-min"),
      statPeak: document.getElementById("pulse-stat-peak"),
      statSamples: document.getElementById("pulse-stat-samples"),
      pagesBadge: document.getElementById("top-pages-widget-badge"),
      pagesList: document.getElementById("top-pages-widget-list"),
      pagesFooter: document.getElementById("top-pages-widget-footer"),
      searchInput: document.getElementById("dashboard-search"),
    };
  }

  function statusDotClass(status) {
    if (status === "connected") return "pulse-dot pulse-dot-live";
    if (status === "demo") return "pulse-dot pulse-dot-demo";
    if (status === "error") return "pulse-dot pulse-dot-error";
    return "pulse-dot pulse-dot-idle";
  }

  let latestSnapshot = null;
  let latestFilter = "";

  function render(snapshot, filter) {
    if (snapshot !== undefined) latestSnapshot = snapshot;
    if (filter !== undefined) latestFilter = typeof filter === "string" ? filter : "";

    const dom = getDom();
    if (!dom || (!dom.activeCount && !dom.pagesList)) return;

    const vm = deriveViewModel(latestSnapshot);
    const trend = computePulseTrend(vm.history);

    if (dom.activeCount) dom.activeCount.textContent = formatNumber(vm.activeVisitors);
    if (dom.scopeMeta) dom.scopeMeta.textContent = vm.scopeLabel;
    if (dom.dot) dom.dot.className = statusDotClass(vm.status);
    if (dom.trendPill) {
      dom.trendPill.textContent = trend.label;
      dom.trendPill.className = `widget-pill widget-pill-${trend.tone}`;
    }
    if (dom.sparkline) {
      dom.sparkline.innerHTML = buildSparklineMarkup(vm.history);
    }
    if (dom.statMin) {
      dom.statMin.textContent = trend.min === null ? "—" : formatNumber(trend.min);
    }
    if (dom.statPeak) {
      dom.statPeak.textContent = trend.max === null ? "—" : formatNumber(trend.max);
    }
    if (dom.statSamples) {
      dom.statSamples.textContent = `${trend.samples} ${trend.samples === 1 ? "poll" : "polls"}`;
    }

    const pagesData = deriveTopPagesData(vm.topPages, latestFilter, MAX_TOP_PAGES);
    if (dom.pagesBadge) {
      dom.pagesBadge.textContent = `${pagesData.totalMatched} ${pagesData.totalMatched === 1 ? "page" : "pages"}`;
    }
    if (dom.pagesList) {
      if (pagesData.items.length === 0) {
        const message = pagesData.hasFilter
          ? "No top pages match your search."
          : "No top pages reported yet.";
        dom.pagesList.innerHTML = `<div class="widget-empty">${message}</div>`;
      } else {
        dom.pagesList.innerHTML = pagesData.items
          .map((item) => {
            const safePath = escapeHtml(item.path);
            const rankClass = item.rank === 1 ? "widget-page-rank is-leader" : "widget-page-rank";
            return [
              `<div class="widget-page-row">`,
              `<div class="widget-page-top">`,
              `<div class="widget-page-left">`,
              `<span class="${rankClass}">${item.rank}</span>`,
              `<span class="widget-page-path" title="${safePath}">${safePath}</span>`,
              `</div>`,
              `<div class="widget-page-metrics">`,
              `<span class="widget-page-views">${formatNumber(item.views)}</span>`,
              `<span class="widget-page-share">${item.sharePct}%</span>`,
              `</div>`,
              `</div>`,
              `<div class="widget-page-track" aria-hidden="true">`,
              `<div class="widget-page-fill" style="width: ${item.barPct}%"></div>`,
              `</div>`,
              `</div>`,
            ].join("");
          })
          .join("");
      }
    }
    if (dom.pagesFooter) {
      if (pagesData.items.length === 0) {
        dom.pagesFooter.textContent = pagesData.hasFilter
          ? `0 of ${formatNumber(pagesData.totalAll)} reported paths match`
          : "Waiting for page data from top_pages";
      } else {
        const showingText = `Showing top ${pagesData.items.length} of ${formatNumber(pagesData.totalMatched)}`;
        const totalText = `${formatNumber(pagesData.totalViews)} ${pagesData.totalViews === 1 ? "view" : "views"} total`;
        dom.pagesFooter.textContent = `${showingText} · ${totalText}`;
      }
    }
  }

  function init() {
    const dom = getDom();
    if (dom?.searchInput) {
      latestFilter = dom.searchInput.value || "";
      dom.searchInput.addEventListener("input", () => {
        render(undefined, dom.searchInput.value || "");
      });
    }

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("vt:snapshot", (event) => {
        render(event?.detail, undefined);
      });
      window.addEventListener("vt:search", (event) => {
        render(undefined, typeof event?.detail === "string" ? event.detail : "");
      });
    }

    const tauri = typeof window !== "undefined" ? window.__TAURI__ : null;
    if (tauri?.event && tauri?.core) {
      tauri.event.listen("stats:update", (event) => {
        render(event?.payload, undefined);
      });
      tauri.core
        .invoke("get_dashboard_snapshot")
        .then((current) => {
          if (latestSnapshot === null) {
            render(current, undefined);
          }
        })
        .catch(() => render(latestSnapshot, latestFilter));
    }

    render(latestSnapshot, latestFilter);
  }

  const api = {
    ALL_SITES_ID,
    MAX_HISTORY,
    MAX_TOP_PAGES,
    escapeHtml,
    toNonNegInt,
    deriveViewModel,
    computePulseTrend,
    buildSparklineMarkup,
    deriveTopPagesData,
    render,
    init,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.DashboardWidgets = api;
  }

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
