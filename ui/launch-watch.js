(() => {
  "use strict";

  const STORAGE_KEY = "visitor-tracker:launch-watch:v1";
  const MAX_SEEN_IDS = 2000;
  const ALL_SITES_ID = "all";
  const dom = {
    description: document.getElementById("launch-watch-description"),
    state: document.getElementById("launch-watch-state"),
    primary: document.getElementById("launch-watch-primary"),
    copy: document.getElementById("launch-watch-copy"),
    metrics: document.getElementById("launch-watch-metrics"),
    views: document.getElementById("launch-watch-views"),
    events: document.getElementById("launch-watch-events"),
    peak: document.getElementById("launch-watch-peak"),
    page: document.getElementById("launch-watch-page"),
    footnote: document.getElementById("launch-watch-footnote"),
  };
  let snapshot = null;
  let watch = loadWatch();

  function loadWatch() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (parsed?.version === 1 && typeof parsed.startedAt === "number" &&
          typeof parsed.scopeId === "string" && parsed.sites && typeof parsed.sites === "object") {
        return parsed;
      }
    } catch { /* The watch still works when local storage is unavailable. */ }
    return null;
  }

  function saveWatch() {
    try {
      if (watch) localStorage.setItem(STORAGE_KEY, JSON.stringify(watch));
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* Keep the current watch in memory. */ }
  }

  function selectedSites(current) {
    const sites = current?.sites || [];
    return current?.active_site_id === ALL_SITES_ID
      ? sites
      : sites.filter((site) => site.id === current?.active_site_id);
  }

  function trackedSites(current) {
    return (current?.sites || []).filter((site) =>
      watch?.scopeId === ALL_SITES_ID || site.id === watch?.scopeId);
  }

  function validSite(site) {
    return site && (site.status === "connected" || site.status === "demo") &&
      Number.isFinite(Number(site.last_updated_epoch_ms)) && Number(site.last_updated_epoch_ms) > 0;
  }

  function initialSite(site) {
    return {
      lastEpoch: Number(site.last_updated_epoch_ms) || 0,
      lastViews: Math.max(0, Number(site.stats?.today_views) || 0),
      views: 0,
      peak: Math.max(0, Number(site.stats?.active_visitors) || 0),
      events: 0,
      paths: {},
      seenIds: (site.stats?.recent_visits || []).map((visit) => String(visit.id || "")).filter(Boolean).slice(0, MAX_SEEN_IDS),
    };
  }

  function startWatch() {
    const sites = selectedSites(snapshot).filter(validSite);
    if (!sites.length) return;
    watch = {
      version: 1,
      scopeId: snapshot.active_site_id,
      scopeName: snapshot.active_site_id === ALL_SITES_ID ? "All apps" : sites[0].name,
      startedAt: Date.now(),
      endedAt: null,
      peakActive: sites.reduce((sum, site) => sum + Math.max(0, Number(site.stats?.active_visitors) || 0), 0),
      sites: Object.fromEntries(sites.map((site) => [site.id, initialSite(site)])),
    };
    saveWatch();
    render();
  }

  function ingest(current) {
    if (!watch || watch.endedAt) return;
    let changed = false;
    if (watch.scopeId === ALL_SITES_ID) {
      const activeNow = trackedSites(current).filter(validSite)
        .reduce((sum, site) => sum + Math.max(0, Number(site.stats?.active_visitors) || 0), 0);
      watch.peakActive = Math.max(watch.peakActive || 0, activeNow);
    }
    for (const site of trackedSites(current)) {
      if (!validSite(site)) continue;
      if (!watch.sites[site.id]) {
        // An app added during an all-apps watch starts at its first observed snapshot.
        watch.sites[site.id] = initialSite(site);
        changed = true;
        continue;
      }
      const record = watch.sites[site.id];
      const epoch = Number(site.last_updated_epoch_ms);
      if (epoch <= record.lastEpoch) continue;

      const currentViews = Math.max(0, Number(site.stats?.today_views) || 0);
      record.views += currentViews >= record.lastViews
        ? currentViews - record.lastViews
        : currentViews; // Today's counter crossed midnight or reset.
      record.lastViews = currentViews;
      record.lastEpoch = epoch;
      record.peak = Math.max(record.peak, Math.max(0, Number(site.stats?.active_visitors) || 0));

      const seen = new Set(record.seenIds);
      for (const visit of site.stats?.recent_visits || []) {
        const id = String(visit.id || "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        record.seenIds.push(id);
        record.events += 1;
        const path = String(visit.path || "/");
        record.paths[path] = (record.paths[path] || 0) + 1;
      }
      if (record.seenIds.length > MAX_SEEN_IDS) {
        record.seenIds.splice(0, record.seenIds.length - MAX_SEEN_IDS);
      }
      changed = true;
    }
    if (changed) saveWatch();
  }

  function totals() {
    const records = Object.values(watch?.sites || {});
    const paths = new Map();
    for (const record of records) {
      for (const [path, count] of Object.entries(record.paths || {})) {
        paths.set(path, (paths.get(path) || 0) + count);
      }
    }
    const topPath = [...paths].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "—";
    return {
      views: records.reduce((sum, record) => sum + (record.views || 0), 0),
      events: records.reduce((sum, record) => sum + (record.events || 0), 0),
      peak: watch?.scopeId === ALL_SITES_ID
        ? watch.peakActive || 0
        : records.reduce((sum, record) => sum + (record.peak || 0), 0),
      topPath,
    };
  }

  function duration() {
    const seconds = Math.max(0, Math.floor(((watch?.endedAt || Date.now()) - watch.startedAt) / 1000));
    if (seconds < 60) return "under a minute";
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }

  function render() {
    if (!dom.primary) return;
    if (!watch) {
      const ready = selectedSites(snapshot).some(validSite);
      dom.description.textContent = "Mark a launch, post, or campaign and see what happened after it went live.";
      dom.state.textContent = ready ? "Ready" : "Waiting for data";
      dom.state.classList.remove("is-live");
      dom.primary.textContent = "Start watch";
      dom.primary.disabled = !ready;
      dom.copy.classList.add("hidden");
      dom.metrics.classList.add("hidden");
      dom.footnote.classList.add("hidden");
      return;
    }

    const total = totals();
    const live = !watch.endedAt;
    dom.description.textContent = `${watch.scopeName} · started ${new Date(watch.startedAt).toLocaleString()} · ${duration()}`;
    dom.state.textContent = live ? "Watching" : "Recap saved";
    dom.state.classList.toggle("is-live", live);
    dom.primary.textContent = live ? "Finish watch" : "Start new watch";
    dom.primary.disabled = false;
    dom.copy.classList.remove("hidden");
    dom.metrics.classList.remove("hidden");
    dom.footnote.classList.remove("hidden");
    dom.views.textContent = total.views.toLocaleString();
    dom.events.textContent = total.events.toLocaleString();
    dom.peak.textContent = total.peak.toLocaleString();
    dom.page.textContent = total.topPath;
    dom.page.title = total.topPath;
  }

  async function copyRecap() {
    if (!watch) return;
    const total = totals();
    const recap = [
      `Launch Watch · ${watch.scopeName}`,
      `Started: ${new Date(watch.startedAt).toLocaleString()}`,
      `Duration: ${duration()}${watch.endedAt ? " (finished)" : " (in progress)"}`,
      `Views since start: ${total.views}`,
      `New events caught: ${total.events}`,
      `Peak active: ${total.peak}`,
      `Most visited path caught: ${total.topPath}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(recap);
      dom.copy.textContent = "Copied!";
    } catch {
      dom.copy.textContent = "Copy failed";
    }
    setTimeout(() => { dom.copy.textContent = "Copy recap"; }, 1800);
  }

  function init() {
    dom.primary.addEventListener("click", () => {
      if (!watch || watch.endedAt) startWatch();
      else { watch.endedAt = Date.now(); saveWatch(); render(); }
    });
    dom.copy.addEventListener("click", copyRecap);
    const tauri = window.__TAURI__;
    if (tauri?.event && tauri?.core) {
      tauri.event.listen("stats:update", (event) => {
        snapshot = event.payload;
        ingest(snapshot);
        render();
      });
      tauri.core.invoke("get_dashboard_snapshot").then((current) => {
        snapshot = current;
        ingest(snapshot);
        render();
      }).catch(() => render());
    }
    setInterval(() => { if (watch && !watch.endedAt) render(); }, 30000);
    render();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
