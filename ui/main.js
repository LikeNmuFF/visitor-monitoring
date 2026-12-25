(() => {
  "use strict";

  const MAX_BARS = 24;
  const ALL_SITES_ID = "all";
  const THEME_KEY = "vt_theme_mode";

  const PROMPT_STACKS = {
    nextjs: {
      title: "Next.js (App Router + Supabase)",
      desc: "Adds server-only Supabase tracking routes, Bearer auth, and a silent client beacon.",
      build: (siteUrl) => {
        const target = siteUrl || "https://your-app.vercel.app";
        return `Integrate real-time visitor tracking into this Next.js + Supabase repository so it works with my Visitor Tracker desktop app.

Target URL: ${target}

1. Inspect this repo first:
   - Detect App Router (app/ or src/app/) vs Pages Router and how Supabase is initialized.
   - If middleware.ts / proxy.ts exists, exclude /api/track and /api/visitor-stats from auth redirects.

2. Database migration (public.visitor_events):
   - id bigint generated always as identity primary key
   - session_id text not null
   - path text not null
   - referrer text not null default 'direct'
   - country text not null default 'Unknown'
   - device text not null default 'Desktop'
   - is_pageview boolean not null default true
   - created_at timestamptz not null default now()
   - Indexes on (created_at desc) and (session_id, created_at desc).
   - Enable RLS with no public anon policies (server uses SUPABASE_SERVICE_ROLE_KEY).

3. Public tracking route: POST /api/track
   - Accept JSON: { "session_id", "path", "referrer", "pageview" }.
   - Ignore bots/crawlers, empty session_id, and /api/* paths (return 204).
   - Derive country from x-vercel-ip-country / cf-ipcountry and device (Desktop, Mobile, Tablet) from User-Agent.
   - Insert into visitor_events and return 204 No Content.

4. Protected stats route: GET /api/visitor-stats
   - Export dynamic = "force-dynamic".
   - Require Authorization: Bearer <VISITOR_TRACKER_API_KEY> checked with crypto.timingSafeEqual (return 401 if invalid).
   - Return this exact JSON contract:
     {
       "active_visitors": 12,
       "today_views": 340,
       "unique_today": 128,
       "top_pages": [{ "path": "/", "views": 120 }],
       "recent_visits": [
         { "id": "evt-101", "path": "/projects", "referrer": "github.com", "country": "PH", "device": "Desktop", "timestamp": "2s ago" }
       ]
     }
   - active_visitors: distinct session_id in the last 2 minutes.
   - today_views / unique_today: pageviews and distinct sessions since midnight today.
   - recent_visits: latest 12 pageviews newest-first with stable unique id ("evt-<id>").

5. Client component (VisitorBeacon):
   - "use client" component mounted in root layout.
   - Store session_id in sessionStorage ("vt_sid").
   - Send pageview: true on load and pathname change, and pageview: false every 30s while visible via navigator.sendBeacon.

6. Add SUPABASE_SERVICE_ROLE_KEY and VISITOR_TRACKER_API_KEY to .env.example, run npm run build, and print the final SQL + endpoint URL (${target}/api/visitor-stats).`;
      },
    },
    flask: {
      title: "Flask (Python + SQLite)",
      desc: "Adds lightweight SQLite visitor logging, /api/track, and Bearer-protected /api/visitor-stats.",
      build: (siteUrl) => {
        const target = siteUrl || "https://your-flask-app.com";
        return `Add real-time visitor tracking to this Python Flask web app so it connects to my Visitor Tracker desktop app.

Target URL: ${target}

1. Create a lightweight SQLite table visitor_events (use existing DB if configured):
   - id INTEGER PRIMARY KEY AUTOINCREMENT
   - session_id TEXT NOT NULL
   - path TEXT NOT NULL
   - referrer TEXT NOT NULL DEFAULT 'direct'
   - country TEXT NOT NULL DEFAULT 'Unknown'
   - device TEXT NOT NULL DEFAULT 'Desktop'
   - is_pageview INTEGER NOT NULL DEFAULT 1
   - created_at TEXT NOT NULL (UTC ISO-8601)

2. Create POST /api/track:
   - Parse JSON { "session_id", "path", "referrer", "pageview" }.
   - Ignore bots/crawlers, missing session_id, or /api/* paths (return 204).
   - Read country from CF-IPCountry / X-Vercel-IP-Country (default "Unknown").
   - Parse device from User-Agent (Tablet, Mobile, or Desktop).
   - Insert event into SQLite and return 204 No Content.

3. Create GET /api/visitor-stats:
   - Validate Authorization: Bearer <VISITOR_TRACKER_API_KEY> from os.environ using hmac.compare_digest (return 401 if invalid).
   - Return this exact JSON format:
     {
       "active_visitors": 12,
       "today_views": 340,
       "unique_today": 128,
       "top_pages": [{ "path": "/", "views": 120 }],
       "recent_visits": [
         { "id": "evt-101", "path": "/", "referrer": "google.com", "country": "PH", "device": "Desktop", "timestamp": "5s ago" }
       ]
     }
   - active_visitors: distinct session_id in last 2 minutes.
   - today_views / unique_today: counts since midnight today.
   - top_pages: top 10 paths today descending.
   - recent_visits: latest 12 pageviews newest-first with stable id "evt-<id>".

4. Inject a small JS beacon in base.html that stores vt_sid in sessionStorage, sends pageview: true on load, and sends pageview: false every 30s while tab is visible via navigator.sendBeacon("/api/track", ...).

5. Verify both routes locally and output the final stats URL (${target}/api/visitor-stats).`;
      },
    },
    django: {
      title: "Django (Python)",
      desc: "Adds a Django model, migration, CSRF-safe tracking endpoint, and Bearer-protected stats view.",
      build: (siteUrl) => {
        const target = siteUrl || "https://your-django-app.com";
        return `Add real-time visitor tracking to this Django project so it works with my Visitor Tracker desktop app.

Target URL: ${target}

1. Add a VisitorEvent model and migration:
   - session_id (CharField, max_length=64, db_index=True)
   - path (CharField, max_length=200)
   - referrer (CharField, max_length=120, default="direct")
   - country (CharField, max_length=16, default="Unknown")
   - device (CharField, max_length=16, default="Desktop")
   - is_pageview (BooleanField, default=True)
   - created_at (DateTimeField, auto_now_add=True, db_index=True)

2. Add POST /api/track (exempt from CSRF for sendBeacon JSON):
   - Accept { "session_id", "path", "referrer", "pageview" }.
   - Ignore bots/crawlers, empty session_id, and /api/* or /admin/* paths (return 204).
   - Derive country from HTTP_CF_IPCOUNTRY / HTTP_X_VERCEL_IP_COUNTRY and device from HTTP_USER_AGENT.
   - Save VisitorEvent and return HttpResponse(status=204).

3. Add GET /api/visitor-stats:
   - Require Authorization: Bearer <VISITOR_TRACKER_API_KEY> from os.environ / settings using hmac.compare_digest (return JsonResponse 401 if invalid).
   - Return this exact JSON schema:
     {
       "active_visitors": 12,
       "today_views": 340,
       "unique_today": 128,
       "top_pages": [{ "path": "/", "views": 120 }],
       "recent_visits": [
         { "id": "evt-101", "path": "/", "referrer": "direct", "country": "PH", "device": "Mobile", "timestamp": "12s ago" }
       ]
     }
   - active_visitors: distinct session_id in last 2 minutes.
   - today_views / unique_today: counts since local midnight today.
   - top_pages: top 10 paths descending; recent_visits: latest 12 pageviews newest-first with id "evt-<id>".

4. Add a lightweight tracking beacon script in the base template using sessionStorage ("vt_sid") and navigator.sendBeacon("/api/track", ...) on load + 30s visible heartbeat.

5. Wire URLs in urls.py, run makemigrations / check, and confirm ${target}/api/visitor-stats.`;
      },
    },
    typescript: {
      title: "TypeScript (Node / Express + SQLite)",
      desc: "Adds typed Express routes, constant-time Bearer auth, and SQLite storage for any Node API.",
      build: (siteUrl) => {
        const target = siteUrl || "https://your-api.com";
        return `Integrate real-time visitor tracking into this TypeScript Node.js / Express backend so it matches my Visitor Tracker desktop app.

Target URL: ${target}

1. Create a typed visitor_events storage layer (use the project's existing DB/ORM, or better-sqlite3 / sqlite3 if none exists):
   - id (integer PK autoincrement)
   - session_id (string, indexed)
   - path (string)
   - referrer (string, default "direct")
   - country (string, default "Unknown")
   - device ("Desktop" | "Mobile" | "Tablet")
   - is_pageview (boolean)
   - created_at (UTC ISO timestamp, indexed)

2. Add POST /api/track:
   - Validate body { session_id: string, path: string, referrer?: string, pageview: boolean }.
   - Ignore bots/crawlers, empty session_id, and /api/* paths (return 204).
   - Detect country from cf-ipcountry / x-vercel-ip-country and device from User-Agent.
   - Insert event and return 204 No Content.

3. Add GET /api/visitor-stats:
   - Validate Authorization: Bearer <VISITOR_TRACKER_API_KEY> using crypto.timingSafeEqual (return 401 if missing/invalid).
   - Return this exact typed JSON response:
     {
       "active_visitors": number,
       "today_views": number,
       "unique_today": number,
       "top_pages": [{ "path": string, "views": number }],
       "recent_visits": [
         { "id": "evt-<id>", "path": string, "referrer": string, "country": string, "device": string, "timestamp": string }
       ]
     }
   - active_visitors: distinct session_id in last 2 minutes.
   - top_pages: top 10 paths today descending.
   - recent_visits: latest 12 pageviews newest-first with relative timestamps.

4. Provide the tiny client beacon snippet for the frontend (sessionStorage "vt_sid" + navigator.sendBeacon on load and 30s heartbeat).

5. Run TypeScript typecheck/build and document VISITOR_TRACKER_API_KEY in .env.example.`;
      },
    },
    react: {
      title: "React (Vite / SPA + API)",
      desc: "Adds a React useVisitorTracker hook that logs SPA route changes plus matching backend spec.",
      build: (siteUrl) => {
        const target = siteUrl || "https://your-react-app.com";
        return `Add real-time visitor tracking to this React application so it reports activity to my Visitor Tracker desktop app.

Target URL: ${target}

1. Create a reusable hook or component (src/components/VisitorBeacon.tsx) and mount it once inside App.tsx / root router:
   - Persist a random session_id in sessionStorage under "vt_sid".
   - Track initial load and every SPA route change (window.location.pathname via react-router useLocation or History API).
   - Send POST /api/track with { session_id, path, referrer, pageview: true } on route changes and { ..., pageview: false } every 30s while document.visibilityState === "visible".
   - Use navigator.sendBeacon (fallback fetch with keepalive: true) and fail silently on errors.
   - Never embed VISITOR_TRACKER_API_KEY or any secret token in React/Vite env vars!

2. On the backend (or serverless function at /api/track & /api/visitor-stats):
   - POST /api/track stores session_id, path, referrer, country, device, is_pageview, created_at and returns 204.
   - GET /api/visitor-stats verifies Authorization: Bearer <VISITOR_TRACKER_API_KEY> server-side (401 if invalid) and returns:
     {
       "active_visitors": 12,
       "today_views": 340,
       "unique_today": 128,
       "top_pages": [{ "path": "/", "views": 120 }],
       "recent_visits": [
         { "id": "evt-101", "path": "/", "referrer": "direct", "country": "PH", "device": "Desktop", "timestamp": "just now" }
       ]
     }

3. Run npm run build to confirm no TypeScript/Vite errors, and share the final stats endpoint URL (${target}/api/visitor-stats).`;
      },
    },
    php: {
      title: "PHP (Pure PHP + SQLite)",
      desc: "Creates standalone track.php and visitor-stats.php scripts with PDO SQLite and Bearer auth.",
      build: (siteUrl) => {
        const target = siteUrl || "https://your-php-site.com";
        return `Add real-time visitor tracking to this PHP web app using lightweight PDO SQLite so it connects to my Visitor Tracker desktop app.

Target URL: ${target}

1. Create a shared DB helper (db.php) using SQLite (storage/visitor_tracker.sqlite) with table visitor_events:
   - id INTEGER PRIMARY KEY AUTOINCREMENT
   - session_id TEXT NOT NULL
   - path TEXT NOT NULL
   - referrer TEXT NOT NULL DEFAULT 'direct'
   - country TEXT NOT NULL DEFAULT 'Unknown'
   - device TEXT NOT NULL DEFAULT 'Desktop'
   - is_pageview INTEGER NOT NULL DEFAULT 1
   - created_at TEXT NOT NULL (UTC ISO-8601)

2. Create api/track.php (POST):
   - Read JSON body { "session_id", "path", "referrer", "pageview" }.
   - Ignore bots/crawlers, empty session_id, and /api/* paths (HTTP 204).
   - Read country from HTTP_CF_IPCOUNTRY or default "Unknown"; detect device (Tablet, Mobile, Desktop) from HTTP_USER_AGENT.
   - Insert using prepared statements and return HTTP 204.

3. Create api/visitor-stats.php (GET):
   - Read VISITOR_TRACKER_API_KEY from getenv() (never hardcode in frontend).
   - Verify Authorization: Bearer <token> using hash_equals() (return HTTP 401 JSON if invalid).
   - Return Content-Type: application/json with this exact structure:
     {
       "active_visitors": 12,
       "today_views": 340,
       "unique_today": 128,
       "top_pages": [{ "path": "/", "views": 120 }],
       "recent_visits": [
         { "id": "evt-101", "path": "/", "referrer": "google.com", "country": "PH", "device": "Desktop", "timestamp": "4s ago" }
       ]
     }
   - active_visitors: distinct session_id in last 2 minutes.
   - recent_visits: latest 12 pageviews newest-first with id "evt-<id>".

4. Add a tiny JS beacon snippet before </body> that stores vt_sid in sessionStorage and sends pageview + 30s heartbeats to /api/track.php via navigator.sendBeacon.

5. Protect storage/ from public HTTP access and confirm the final URL (${target}/api/visitor-stats.php).`;
      },
    },
  };

  const dom = {
    sidebarSummary: document.getElementById("sidebar-summary"),
    navAllSites: document.getElementById("nav-all-sites"),
    navAllCount: document.getElementById("nav-all-count"),
    siteList: document.getElementById("site-list"),
    sidebarAddBtn: document.getElementById("sidebar-add-btn"),
    addSiteBtn: document.getElementById("add-site-btn"),
    navPromptsBtn: document.getElementById("nav-prompts-btn"),
    settingsBtn: document.getElementById("settings-btn"),

    viewDashboard: document.getElementById("view-dashboard"),
    viewPrompts: document.getElementById("view-prompts"),

    activeTitle: document.getElementById("active-title"),
    lastUpdated: document.getElementById("last-updated"),
    dashboardSearch: document.getElementById("dashboard-search"),
    statusPill: document.getElementById("status-pill"),
    statusText: document.getElementById("status-text"),
    themeToggleBtn: document.getElementById("theme-toggle-btn"),
    themeToggleBtnPrompts: document.getElementById("theme-toggle-btn-prompts"),
    themeIconSun: document.getElementById("theme-icon-sun"),
    themeIconMoon: document.getElementById("theme-icon-moon"),
    editSiteBtn: document.getElementById("edit-site-btn"),
    quickPromptsBtn: document.getElementById("quick-prompts-btn"),
    errorBanner: document.getElementById("error-banner"),
    errorMessage: document.getElementById("error-message"),
    errorActionBtn: document.getElementById("error-action-btn"),

    kpiActive: document.getElementById("kpi-active"),
    kpiTrendPill: document.getElementById("kpi-trend-pill"),
    kpiViews: document.getElementById("kpi-views"),
    kpiPeak: document.getElementById("kpi-peak"),
    kpiAvg: document.getElementById("kpi-avg"),
    kpiUnique: document.getElementById("kpi-unique"),
    kpiRatio: document.getElementById("kpi-ratio"),
    chartCanvas: document.getElementById("visitors-chart"),
    chartSummary: document.getElementById("chart-summary"),
    chartTooltip: document.getElementById("chart-tooltip"),
    pagesBarsVisual: document.getElementById("pages-bars-visual"),
    visitorFeed: document.getElementById("visitor-feed"),
    feedCount: document.getElementById("feed-count"),
    topPages: document.getElementById("top-pages"),
    pagesCount: document.getElementById("pages-count"),

    sidebarWidgetsReset: document.getElementById("sidebar-widgets-reset"),
    sidebarWidgetPulse: document.getElementById("sidebar-widget-pulse"),
    sidebarWidgetPulseBadge: document.getElementById("sidebar-widget-pulse-badge"),
    sidebarWidgetTopPages: document.getElementById("sidebar-widget-top-pages"),
    sidebarWidgetTopPagesBadge: document.getElementById("sidebar-widget-top-pages-badge"),
    popoutWidgetPulse: document.getElementById("popout-widget-pulse"),
    popoutWidgetTopPages: document.getElementById("popout-widget-top-pages"),

    backToDashboardBtn: document.getElementById("back-to-dashboard-btn"),
    promptSiteUrl: document.getElementById("prompt-site-url"),
    promptTitle: document.getElementById("prompt-title"),
    promptDesc: document.getElementById("prompt-desc"),
    promptCode: document.getElementById("prompt-code"),
    promptCodeLines: document.getElementById("prompt-code-lines"),
    copiedToast: document.getElementById("copied-toast"),
    copyPromptBtn: document.getElementById("copy-prompt-btn"),
    copyPromptLabel: document.getElementById("copy-prompt-label"),
    stackPills: Array.from(document.querySelectorAll(".stack-pill")),

    siteModal: document.getElementById("site-modal"),
    siteModalTitle: document.getElementById("site-modal-title"),
    siteForm: document.getElementById("site-form"),
    siteId: document.getElementById("site-id"),
    siteName: document.getElementById("site-name"),
    siteDemoMode: document.getElementById("site-demo-mode"),
    siteApiUrl: document.getElementById("site-api-url"),
    siteApiKey: document.getElementById("site-api-key"),
    siteKeyHint: document.getElementById("site-key-hint"),
    siteClearKeyRow: document.getElementById("site-clear-key-row"),
    siteClearApiKey: document.getElementById("site-clear-api-key"),
    siteDeleteWrap: document.getElementById("site-delete-wrap"),
    siteDeleteBtn: document.getElementById("site-delete-btn"),
    siteError: document.getElementById("site-error"),
    siteCancelBtn: document.getElementById("site-cancel-btn"),
    siteSaveBtn: document.getElementById("site-save-btn"),

    settingsModal: document.getElementById("settings-modal"),
    settingsForm: document.getElementById("settings-form"),
    cfgPollInterval: document.getElementById("cfg-poll-interval"),
    cfgNotify: document.getElementById("cfg-notify"),
    settingsError: document.getElementById("settings-error"),
    modalCancelBtn: document.getElementById("modal-cancel-btn"),
    modalSaveBtn: document.getElementById("modal-save-btn"),
  };

  let currentSnapshot = null;
  let activeView = "dashboard";
  let activePromptStack = "nextjs";
  let searchFilter = "";
  let barRects = [];
  let hoveredBarIndex = -1;
  let currentHistory = [];
  let toastTimer = null;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatNumber(n) {
    const num = Number(n);
    return Number.isFinite(num) ? num.toLocaleString() : "0";
  }

  function formatUpdatedTime(epochMs) {
    if (!epochMs) {
      return "Waiting for first poll...";
    }
    const date = new Date(epochMs);
    return `Updated ${date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })}`;
  }

  function getCssVar(name, fallback) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return val || fallback;
  }

  function applyTheme(theme) {
    const normalized = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", normalized);
    try {
      localStorage.setItem(THEME_KEY, normalized);
    } catch {
      // ignore storage restrictions
    }
    try {
      window.__TAURI__?.event?.emit?.("theme:changed", normalized);
    } catch {
      // ignore if outside Tauri event bridge
    }
    const isDark = normalized === "dark";
    dom.themeIconSun.classList.toggle("hidden", isDark);
    dom.themeIconMoon.classList.toggle("hidden", !isDark);
    requestAnimationFrame(() => renderChart(currentHistory));
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {
      saved = null;
    }
    applyTheme(saved === "dark" ? "dark" : "light");
  }

  function getTauriApis() {
    const tauri = window.__TAURI__;
    if (!tauri || !tauri.core || !tauri.event) {
      throw new Error("Tauri global API is unavailable. Ensure withGlobalTauri is enabled.");
    }
    return {
      invoke: tauri.core.invoke,
      listen: tauri.event.listen,
    };
  }

  function buildAggregatedView(sites) {
    const totalActive = sites.reduce((s, site) => s + (site.stats?.active_visitors || 0), 0);
    const totalViews = sites.reduce((s, site) => s + (site.stats?.today_views || 0), 0);
    const totalUnique = sites.reduce((s, site) => s + (site.stats?.unique_today || 0), 0);

    const maxLen = Math.min(MAX_BARS, Math.max(0, ...sites.map((s) => (s.history || []).length)));
    const combinedHistory = [];
    for (let i = 0; i < maxLen; i += 1) {
      const offsetFromEnd = maxLen - 1 - i;
      let sum = 0;
      for (const site of sites) {
        const h = site.history || [];
        const idx = h.length - 1 - offsetFromEnd;
        if (idx >= 0) sum += Number(h[idx]) || 0;
      }
      combinedHistory.push(sum);
    }

    const pageMap = new Map();
    for (const site of sites) {
      for (const p of site.stats?.top_pages || []) {
        pageMap.set(p.path, (pageMap.get(p.path) || 0) + (Number(p.views) || 0));
      }
    }
    const topPages = Array.from(pageMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([path, views]) => ({ path, views }));

    const recentVisits = [];
    const maxVisitLen = Math.max(0, ...sites.map((s) => (s.stats?.recent_visits || []).length));
    for (let i = 0; i < maxVisitLen && recentVisits.length < 18; i += 1) {
      for (const site of sites) {
        const v = site.stats?.recent_visits?.[i];
        if (v) {
          recentVisits.push({ ...v, site_name: site.name });
        }
      }
    }

    const latestEpoch = Math.max(0, ...sites.map((s) => s.last_updated_epoch_ms || 0));
    const errorSites = sites.filter((s) => s.status === "error");
    const connectedCount = sites.filter((s) => s.status === "connected" || s.status === "demo").length;

    let status = "connecting";
    if (connectedCount > 0 && errorSites.length === 0) {
      status = sites.every((s) => s.demo_mode) ? "demo" : "connected";
    } else if (errorSites.length > 0 && connectedCount === 0) {
      status = "error";
    } else if (connectedCount > 0) {
      status = "connected";
    }

    const errorMsg =
      errorSites.length > 0
        ? `${errorSites.length} ${errorSites.length === 1 ? "app" : "apps"} offline: ${errorSites.map((s) => s.name).join(", ")}`
        : null;

    return {
      title: "All Sites",
      status,
      error: errorMsg,
      lastUpdatedMs: latestEpoch,
      stats: {
        active_visitors: totalActive,
        today_views: totalViews,
        unique_today: totalUnique,
        top_pages: topPages,
        recent_visits: recentVisits,
      },
      history: combinedHistory,
      isAll: true,
    };
  }

  function renderSidebar() {
    if (!currentSnapshot) return;
    const sites = currentSnapshot.sites || [];
    const activeId = currentSnapshot.active_site_id;
    const totalActive = sites.reduce((s, site) => s + (site.stats?.active_visitors || 0), 0);

    dom.sidebarSummary.textContent = `${sites.length} ${sites.length === 1 ? "app" : "apps"} tracked`;
    dom.navAllCount.textContent = formatNumber(totalActive);
    dom.navAllSites.classList.toggle("active", activeView === "dashboard" && activeId === ALL_SITES_ID);
    dom.navPromptsBtn.classList.toggle("active", activeView === "prompts");

    dom.siteList.innerHTML = sites
      .map((site) => {
        const isActive = activeView === "dashboard" && activeId === site.id;
        const dotClass = `site-dot site-dot-${escapeHtml(site.status || "connecting")}`;
        const activeCount = formatNumber(site.stats?.active_visitors || 0);
        return `
          <button class="nav-item ${isActive ? "active" : ""}" type="button" data-site-id="${escapeHtml(site.id)}">
            <span class="${dotClass}" aria-hidden="true"></span>
            <span class="nav-text">${escapeHtml(site.name)}</span>
            <span class="nav-badge">${activeCount}</span>
          </button>
        `;
      })
      .join("");

    dom.siteList.querySelectorAll("[data-site-id]").forEach((btn) => {
      btn.addEventListener("click", () => handleSelectSite(btn.getAttribute("data-site-id")));
    });

    renderDesktopWidgetControls(currentSnapshot.desktop_widgets);
  }

  function renderDesktopWidgetControls(widgets) {
    const pulseOn = widgets?.pulse?.visible ?? true;
    const pagesOn = widgets?.top_pages?.visible ?? true;

    if (dom.sidebarWidgetPulse) {
      dom.sidebarWidgetPulse.setAttribute("aria-pressed", String(Boolean(pulseOn)));
    }
    if (dom.sidebarWidgetPulseBadge) {
      dom.sidebarWidgetPulseBadge.textContent = pulseOn ? "On" : "Off";
      dom.sidebarWidgetPulseBadge.classList.toggle("is-on", Boolean(pulseOn));
    }
    if (dom.sidebarWidgetTopPages) {
      dom.sidebarWidgetTopPages.setAttribute("aria-pressed", String(Boolean(pagesOn)));
    }
    if (dom.sidebarWidgetTopPagesBadge) {
      dom.sidebarWidgetTopPagesBadge.textContent = pagesOn ? "On" : "Off";
      dom.sidebarWidgetTopPagesBadge.classList.toggle("is-on", Boolean(pagesOn));
    }
    if (dom.popoutWidgetPulse) {
      dom.popoutWidgetPulse.classList.toggle("is-on", Boolean(pulseOn));
      dom.popoutWidgetPulse.setAttribute("aria-pressed", String(Boolean(pulseOn)));
      dom.popoutWidgetPulse.textContent = pulseOn ? "Desktop On" : "Desktop Off";
    }
    if (dom.popoutWidgetTopPages) {
      dom.popoutWidgetTopPages.classList.toggle("is-on", Boolean(pagesOn));
      dom.popoutWidgetTopPages.setAttribute("aria-pressed", String(Boolean(pagesOn)));
      dom.popoutWidgetTopPages.textContent = pagesOn ? "Desktop On" : "Desktop Off";
    }
  }

  async function handleToggleDesktopWidget(widgetId) {
    try {
      const { invoke } = getTauriApis();
      const updated = await invoke("toggle_desktop_widget", { widgetId, visible: null });
      if (currentSnapshot && updated) {
        currentSnapshot.desktop_widgets = updated;
        renderDesktopWidgetControls(updated);
      }
    } catch (err) {
      renderStatus("error", String(err));
    }
  }

  async function handleResetDesktopWidgets() {
    try {
      const { invoke } = getTauriApis();
      const updated = await invoke("reset_desktop_widgets_layout");
      if (currentSnapshot && updated) {
        currentSnapshot.desktop_widgets = updated;
        renderDesktopWidgetControls(updated);
      }
    } catch (err) {
      renderStatus("error", String(err));
    }
  }

  function renderStatus(status, error) {
    const labels = {
      connected: "Connected",
      demo: "Demo Mode",
      connecting: "Connecting",
      error: "Offline",
    };
    const normalized = labels[status] ? status : "connecting";
    dom.statusPill.className = `status-pill status-${normalized}`;
    dom.statusText.textContent = labels[normalized];

    if (error) {
      dom.errorMessage.textContent = error;
      dom.errorBanner.classList.remove("hidden");
    } else {
      dom.errorMessage.textContent = "";
      dom.errorBanner.classList.add("hidden");
    }
  }

  function renderVisitorFeed(visits, showSiteBadge) {
    const q = searchFilter.trim().toLowerCase();
    const rawList = Array.isArray(visits) ? visits : [];
    const list = q
      ? rawList.filter((v) => {
          const hay = `${v.path || ""} ${v.referrer || ""} ${v.country || ""} ${v.device || ""} ${v.site_name || ""}`.toLowerCase();
          return hay.includes(q);
        })
      : rawList;

    dom.feedCount.textContent = `${list.length} ${list.length === 1 ? "event" : "events"}`;

    if (list.length === 0) {
      dom.visitorFeed.innerHTML = q
        ? '<div class="empty-state">No visits match your search.</div>'
        : '<div class="empty-state">No recent visits yet.</div>';
      return;
    }

    dom.visitorFeed.innerHTML = list
      .map((visit) => {
        const path = escapeHtml(visit.path || "/");
        const country = escapeHtml(visit.country || "—");
        const device = escapeHtml(visit.device || "Unknown");
        const referrer = escapeHtml(visit.referrer || "direct");
        const timestamp = escapeHtml(visit.timestamp || "");
        const siteTag =
          showSiteBadge && visit.site_name
            ? `<span class="tag tag-site">${escapeHtml(visit.site_name)}</span>`
            : "";

        return `
          <div class="feed-item">
            <div class="feed-main">
              <div class="feed-path" title="${path}">${path}</div>
              <div class="feed-meta">
                ${siteTag}
                <span class="tag">${country}</span>
                <span class="tag">${device}</span>
                <span>${referrer}</span>
              </div>
            </div>
            <div class="feed-time">${timestamp}</div>
          </div>
        `;
      })
      .join("");
  }

  function renderTopPages(pages) {
    const q = searchFilter.trim().toLowerCase();
    const rawList = Array.isArray(pages) ? pages : [];
    const list = q
      ? rawList.filter((p) => String(p.path || "").toLowerCase().includes(q))
      : rawList;

    dom.pagesCount.textContent = `${list.length} ${list.length === 1 ? "page" : "pages"}`;

    if (list.length === 0) {
      dom.pagesBarsVisual.innerHTML = '<div class="empty-state" style="grid-column:1/-1;padding:24px 0;">No page data yet.</div>';
      dom.topPages.innerHTML = '<div class="empty-state">No page data yet.</div>';
      return;
    }

    const top5 = list.slice(0, 5);
    const maxViews = Math.max(1, ...top5.map((p) => Number(p.views) || 0));

    dom.pagesBarsVisual.innerHTML = top5
      .map((page, idx) => {
        const path = escapeHtml(page.path || "/");
        const views = Number(page.views) || 0;
        const pct = Math.max(16, Math.round((views / maxViews) * 68));
        return `
          <div class="vbar-col" title="${path}: ${formatNumber(views)} views">
            <span class="vbar-val">${formatNumber(views)}</span>
            <div class="vbar-stick vbar-stick-${idx}" style="height: ${pct}px"></div>
            <span class="vbar-lbl">${path}</span>
          </div>
        `;
      })
      .join("");

    dom.topPages.innerHTML = list
      .map((page) => {
        const path = escapeHtml(page.path || "/");
        const views = Number(page.views) || 0;
        return `
          <div class="page-item">
            <div class="page-row">
              <span class="page-path" title="${path}">${path}</span>
              <span class="page-views">${formatNumber(views)}</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function drawRoundedTopBar(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height);
    ctx.beginPath();
    ctx.moveTo(x, y + height);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height);
    ctx.closePath();
    ctx.fill();
  }

  function renderChart(history) {
    currentHistory = Array.isArray(history) ? history.slice(-MAX_BARS) : [];
    const canvas = dom.chartCanvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const cssWidth = Math.max(1, Math.floor(rect.width));
    const cssHeight = Math.max(1, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (canvas.width !== Math.floor(cssWidth * dpr) || canvas.height !== Math.floor(cssHeight * dpr)) {
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const raw = currentHistory;
    const peak = raw.length ? Math.max(...raw) : 0;
    const avg = raw.length ? Math.round(raw.reduce((sum, v) => sum + v, 0) / raw.length) : 0;
    dom.chartSummary.textContent = `Peak ${formatNumber(peak)} \u00B7 Avg ${formatNumber(avg)}`;
    dom.kpiPeak.textContent = formatNumber(peak);
    dom.kpiAvg.textContent = formatNumber(avg);

    const padded = Array(Math.max(0, MAX_BARS - raw.length)).fill(null).concat(raw);
    const maxVal = Math.max(5, Math.ceil(peak * 1.18));

    const padLeft = 32;
    const padRight = 10;
    const padTop = 22;
    const padBottom = 24;
    const plotW = Math.max(1, cssWidth - padLeft - padRight);
    const plotH = Math.max(1, cssHeight - padTop - padBottom);

    const gridColor = getCssVar("--chart-grid", "rgba(15, 23, 42, 0.08)");
    const labelColor = getCssVar("--chart-label", "#7b889c");
    const emptyBarColor = getCssVar("--chart-empty", "rgba(15, 23, 42, 0.07)");
    const barColor = getCssVar("--chart-bar", "rgba(56, 152, 255, 0.42)");
    const barPeakColor = getCssVar("--chart-bar-peak", "#007aff");
    const barHoverColor = getCssVar("--chart-bar-hover", "#0062cc");
    const lineColor = getCssVar("--chart-line", "#007aff");
    const areaTop = getCssVar("--chart-area-top", "rgba(0, 122, 255, 0.18)");
    const areaBot = getCssVar("--chart-area-bot", "rgba(0, 122, 255, 0.01)");

    const gridSteps = 4;
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= gridSteps; i += 1) {
      const ratio = i / gridSteps;
      const y = padTop + plotH - ratio * plotH;
      const labelVal = Math.round(ratio * maxVal);

      ctx.save();
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      if (i > 0) ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, Math.round(y) + 0.5);
      ctx.lineTo(cssWidth - padRight, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = labelColor;
      ctx.fillText(String(labelVal), padLeft - 8, y);
    }

    const slotW = plotW / MAX_BARS;
    const barGap = Math.max(4, Math.min(10, slotW * 0.32));
    const barW = Math.max(4, slotW - barGap);
    barRects = [];

    // Find peak index for video-style highlight bar
    let peakIdx = -1;
    let peakSeen = -1;
    for (let i = 0; i < MAX_BARS; i += 1) {
      if (padded[i] !== null && padded[i] >= peakSeen) {
        peakSeen = padded[i];
        peakIdx = i;
      }
    }

    const points = [];
    for (let i = 0; i < MAX_BARS; i += 1) {
      const val = padded[i];
      const x = padLeft + i * slotW + (slotW - barW) / 2;
      if (val !== null) {
        const barH = Math.max(5, (val / maxVal) * plotH);
        const y = padTop + plotH - barH;
        points.push({ x: x + barW / 2, y, val, index: i });
      }
    }

    // 1. Soft translucent area curve behind bars (matching video 00:00)
    if (points.length >= 2) {
      const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      areaGrad.addColorStop(0, areaTop);
      areaGrad.addColorStop(1, areaBot);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, padTop + plotH);
      ctx.lineTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i += 1) {
        const prev = points[i - 1];
        const curr = points[i];
        const cx = (prev.x + curr.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + curr.y) / 2);
      }
      const last = points[points.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.lineTo(last.x, padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();
      ctx.restore();
    }

    // 2. Frosted blue bars + vivid peak highlight
    for (let i = 0; i < MAX_BARS; i += 1) {
      const val = padded[i];
      const x = padLeft + i * slotW + (slotW - barW) / 2;

      if (val === null) {
        ctx.fillStyle = emptyBarColor;
        drawRoundedTopBar(ctx, x, padTop + plotH - 3, barW, 3, 2);
        continue;
      }

      const barH = Math.max(5, (val / maxVal) * plotH);
      const y = padTop + plotH - barH;

      if (i === hoveredBarIndex) {
        ctx.fillStyle = barHoverColor;
      } else if (i === peakIdx && peak > 0) {
        ctx.fillStyle = barPeakColor;
      } else {
        ctx.fillStyle = barColor;
      }

      drawRoundedTopBar(ctx, x, y, barW, barH, 5);

      barRects.push({
        index: i,
        x,
        y,
        width: barW,
        height: barH,
        value: val,
        pollsAgo: MAX_BARS - 1 - i,
      });
    }

    // 3. Crisp spline line & peak callout dot
    if (points.length >= 2) {
      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i += 1) {
        const prev = points[i - 1];
        const curr = points[i];
        const cx = (prev.x + curr.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + curr.y) / 2);
      }
      const last = points[points.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();

      // Peak label callout above peak bar
      const peakPt = points.find((p) => p.index === peakIdx);
      if (peakPt && peak > 0) {
        ctx.fillStyle = barPeakColor;
        ctx.beginPath();
        ctx.arc(peakPt.x, peakPt.y, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(formatNumber(peakPt.val), peakPt.x, Math.max(12, peakPt.y - 6));
      }
      ctx.restore();
    }

    ctx.fillStyle = labelColor;
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("24 polls ago", padLeft, padTop + plotH + 8);
    ctx.textAlign = "right";
    ctx.fillText("Now", cssWidth - padRight, padTop + plotH + 8);
  }

  function renderDashboard() {
    if (!currentSnapshot) return;
    const sites = currentSnapshot.sites || [];
    const activeId = currentSnapshot.active_site_id;

    let vm;
    if (activeId === ALL_SITES_ID) {
      vm = buildAggregatedView(sites);
      dom.editSiteBtn.textContent = "Add App";
      dom.errorActionBtn.textContent = "Add App";
    } else {
      const site = sites.find((s) => s.id === activeId) || sites[0];
      if (!site) return;
      vm = {
        title: site.name,
        status: site.status,
        error: site.error,
        lastUpdatedMs: site.last_updated_epoch_ms,
        stats: site.stats || {},
        history: site.history || [],
        isAll: false,
      };
      dom.editSiteBtn.textContent = "Edit App";
      dom.errorActionBtn.textContent = "Fix Endpoint";
    }

    dom.activeTitle.textContent = vm.title;
    dom.lastUpdated.textContent = formatUpdatedTime(vm.lastUpdatedMs);
    renderStatus(vm.status, vm.error);

    const active = Number(vm.stats.active_visitors) || 0;
    const views = Number(vm.stats.today_views) || 0;
    const unique = Number(vm.stats.unique_today) || 0;

    dom.kpiActive.textContent = formatNumber(active);
    dom.kpiViews.textContent = formatNumber(views);
    dom.kpiUnique.textContent = formatNumber(unique);

    const ratio = unique > 0 ? (views / unique).toFixed(1) : "0.0";
    dom.kpiRatio.textContent = ratio;

    // Trend badge vs rolling average (like "+24%" pill in video)
    const hist = vm.history || [];
    const avg = hist.length > 1 ? hist.reduce((s, v) => s + v, 0) / hist.length : 0;
    if (avg > 0) {
      const delta = Math.round(((active - avg) / avg) * 100);
      if (delta >= 0) {
        dom.kpiTrendPill.textContent = `+${delta}%`;
        dom.kpiTrendPill.className = "trend-pill trend-live";
      } else {
        dom.kpiTrendPill.textContent = `${delta}%`;
        dom.kpiTrendPill.className = "trend-pill trend-down";
      }
    } else {
      dom.kpiTrendPill.textContent = "Live";
      dom.kpiTrendPill.className = "trend-pill trend-live";
    }

    renderChart(vm.history);
    renderVisitorFeed(vm.stats.recent_visits || [], vm.isAll);
    renderTopPages(vm.stats.top_pages || []);
  }

  function renderPrompt() {
    const stack = PROMPT_STACKS[activePromptStack] || PROMPT_STACKS.nextjs;
    const customUrl = dom.promptSiteUrl.value.trim().replace(/\/+$/, "");
    const text = stack.build(customUrl);

    dom.promptTitle.textContent = stack.title;
    dom.promptDesc.textContent = stack.desc;
    dom.promptCode.textContent = text;

    // Render crisp line-numbered code rows (Video Frame 00:06)
    const lines = text.split("\n");
    dom.promptCodeLines.innerHTML = lines
      .map(
        (line, idx) =>
          `<div class="code-line"><span class="code-ln">${idx + 1}</span><span class="code-txt">${escapeHtml(line) || "&nbsp;"}</span></div>`
      )
      .join("");

    dom.stackPills.forEach((btn) => {
      const active = btn.getAttribute("data-stack") === activePromptStack;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  function switchView(view) {
    activeView = view;
    const showPrompts = view === "prompts";
    dom.viewDashboard.classList.toggle("hidden", showPrompts);
    dom.viewPrompts.classList.toggle("hidden", !showPrompts);
    if (showPrompts) {
      renderPrompt();
    } else {
      requestAnimationFrame(() => renderChart(currentHistory));
    }
    renderSidebar();
  }

  function renderSnapshot(snapshot) {
    if (!snapshot) return;
    currentSnapshot = snapshot;
    window.dispatchEvent(new CustomEvent("vt:snapshot", { detail: snapshot }));
    renderSidebar();
    if (activeView === "dashboard") {
      renderDashboard();
    }
  }

  async function handleSelectSite(siteId) {
    if (!siteId) return;
    activeView = "dashboard";
    dom.viewDashboard.classList.remove("hidden");
    dom.viewPrompts.classList.add("hidden");
    try {
      const { invoke } = getTauriApis();
      const updated = await invoke("select_site", { siteId });
      renderSnapshot(updated);
    } catch (err) {
      renderStatus("error", String(err));
    }
  }

  function openSiteModal(mode) {
    const isEdit = mode === "edit" && currentSnapshot && currentSnapshot.active_site_id !== ALL_SITES_ID;
    const site = isEdit
      ? (currentSnapshot.sites || []).find((s) => s.id === currentSnapshot.active_site_id)
      : null;

    dom.siteModalTitle.textContent = site ? "Edit Web App" : "Add Web App";
    dom.siteId.value = site ? site.id : "";
    dom.siteName.value = site ? site.name : "";
    dom.siteDemoMode.checked = site ? Boolean(site.demo_mode) : false;
    dom.siteApiUrl.value = site ? site.api_url || "" : "";
    dom.siteApiKey.value = "";
    dom.siteClearApiKey.checked = false;

    if (site && site.has_api_key) {
      dom.siteApiKey.placeholder = "Saved (leave blank to keep)";
      dom.siteKeyHint.textContent = "A Bearer token is stored securely in config.json.";
      dom.siteClearKeyRow.classList.remove("hidden");
    } else {
      dom.siteApiKey.placeholder = "Optional Bearer token";
      dom.siteKeyHint.textContent = "Requests and Bearer tokens stay strictly inside the Rust backend.";
      dom.siteClearKeyRow.classList.add("hidden");
    }

    const canDelete = Boolean(site && (currentSnapshot?.sites?.length || 0) > 1);
    dom.siteDeleteWrap.classList.toggle("hidden", !canDelete);
    dom.siteError.classList.add("hidden");
    dom.siteModal.classList.remove("hidden");
    dom.siteModal.setAttribute("aria-hidden", "false");
    dom.siteName.focus();
  }

  function closeSiteModal() {
    dom.siteModal.classList.add("hidden");
    dom.siteModal.setAttribute("aria-hidden", "true");
  }

  async function handleSiteSubmit(event) {
    event.preventDefault();
    dom.siteError.classList.add("hidden");

    const id = dom.siteId.value.trim() || null;
    const name = dom.siteName.value.trim();
    const demoMode = dom.siteDemoMode.checked;
    const apiUrl = dom.siteApiUrl.value.trim();
    const apiKey = dom.siteApiKey.value.trim();
    const clearApiKey = dom.siteClearApiKey.checked;

    if (!name) {
      dom.siteError.textContent = "Enter a name for this web app.";
      dom.siteError.classList.remove("hidden");
      return;
    }
    if (!demoMode && !apiUrl) {
      dom.siteError.textContent = "Enter a Stats URL or turn on Demo Mode.";
      dom.siteError.classList.remove("hidden");
      return;
    }

    dom.siteSaveBtn.disabled = true;
    dom.siteSaveBtn.textContent = "Saving";

    try {
      const { invoke } = getTauriApis();
      const updated = await invoke("upsert_site", {
        payload: {
          id,
          name,
          api_url: apiUrl,
          api_key: apiKey ? apiKey : null,
          clear_api_key: clearApiKey,
          demo_mode: demoMode,
        },
      });
      activeView = "dashboard";
      dom.viewDashboard.classList.remove("hidden");
      dom.viewPrompts.classList.add("hidden");
      renderSnapshot(updated);
      closeSiteModal();
    } catch (err) {
      dom.siteError.textContent = String(err);
      dom.siteError.classList.remove("hidden");
    } finally {
      dom.siteSaveBtn.disabled = false;
      dom.siteSaveBtn.textContent = "Save";
    }
  }

  async function handleDeleteSite() {
    const id = dom.siteId.value.trim();
    if (!id) return;
    dom.siteError.classList.add("hidden");
    try {
      const { invoke } = getTauriApis();
      const updated = await invoke("delete_site", { siteId: id });
      renderSnapshot(updated);
      closeSiteModal();
    } catch (err) {
      dom.siteError.textContent = String(err);
      dom.siteError.classList.remove("hidden");
    }
  }

  function openSettingsModal() {
    dom.cfgPollInterval.value = String(currentSnapshot?.poll_interval_secs || 5);
    dom.cfgNotify.checked = Boolean(currentSnapshot?.notify_on_new_visitor ?? true);
    dom.settingsError.classList.add("hidden");
    dom.settingsModal.classList.remove("hidden");
    dom.settingsModal.setAttribute("aria-hidden", "false");
  }

  function closeSettingsModal() {
    dom.settingsModal.classList.add("hidden");
    dom.settingsModal.setAttribute("aria-hidden", "true");
  }

  async function handleSettingsSubmit(event) {
    event.preventDefault();
    dom.settingsError.classList.add("hidden");

    const pollInterval = Number.parseInt(dom.cfgPollInterval.value, 10);
    if (!Number.isFinite(pollInterval) || pollInterval < 2 || pollInterval > 300) {
      dom.settingsError.textContent = "Poll interval must be between 2 and 300 seconds.";
      dom.settingsError.classList.remove("hidden");
      return;
    }

    dom.modalSaveBtn.disabled = true;
    dom.modalSaveBtn.textContent = "Saving";

    try {
      const { invoke } = getTauriApis();
      const updated = await invoke("update_settings", {
        payload: {
          poll_interval_secs: pollInterval,
          notify_on_new_visitor: dom.cfgNotify.checked,
        },
      });
      renderSnapshot(updated);
      closeSettingsModal();
    } catch (err) {
      dom.settingsError.textContent = String(err);
      dom.settingsError.classList.remove("hidden");
    } finally {
      dom.modalSaveBtn.disabled = false;
      dom.modalSaveBtn.textContent = "Done";
    }
  }

  async function handleCopyPrompt() {
    const text = dom.promptCode.textContent || "";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }

    // Trigger floating frosted "✓ Copied" toast pill (Video Frame 00:07)
    if (toastTimer) clearTimeout(toastTimer);
    dom.copiedToast.classList.remove("hidden");
    dom.copyPromptLabel.textContent = "Copied to Clipboard";

    toastTimer = setTimeout(() => {
      dom.copiedToast.classList.add("hidden");
      dom.copyPromptLabel.textContent = "Copy Prompt";
    }, 1700);
  }

  function bindChartInteractions() {
    dom.chartCanvas.addEventListener("mousemove", (event) => {
      const rect = dom.chartCanvas.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;

      const hit = barRects.find(
        (bar) => mx >= bar.x - 2 && mx <= bar.x + bar.width + 2 && my >= bar.y - 6 && my <= bar.y + bar.height + 6
      );

      if (hit) {
        if (hoveredBarIndex !== hit.index) {
          hoveredBarIndex = hit.index;
          renderChart(currentHistory);
        }
        const agoLabel = hit.pollsAgo === 0 ? "Now" : `${hit.pollsAgo} polls ago`;
        dom.chartTooltip.textContent = `${formatNumber(hit.value)} active \u00B7 ${agoLabel}`;
        dom.chartTooltip.style.left = `${hit.x + hit.width / 2}px`;
        dom.chartTooltip.style.top = `${Math.max(24, hit.y - 8)}px`;
        dom.chartTooltip.classList.remove("hidden");
      } else {
        if (hoveredBarIndex !== -1) {
          hoveredBarIndex = -1;
          renderChart(currentHistory);
        }
        dom.chartTooltip.classList.add("hidden");
      }
    });

    dom.chartCanvas.addEventListener("mouseleave", () => {
      if (hoveredBarIndex !== -1) {
        hoveredBarIndex = -1;
        renderChart(currentHistory);
      }
      dom.chartTooltip.classList.add("hidden");
    });

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => renderChart(currentHistory));
      observer.observe(dom.chartCanvas);
    } else {
      window.addEventListener("resize", () => renderChart(currentHistory));
    }
  }

  function bindEvents() {
    dom.navAllSites.addEventListener("click", () => handleSelectSite(ALL_SITES_ID));
    dom.sidebarAddBtn.addEventListener("click", () => openSiteModal("add"));
    dom.addSiteBtn.addEventListener("click", () => openSiteModal("add"));
    dom.editSiteBtn.addEventListener("click", () =>
      openSiteModal(currentSnapshot?.active_site_id === ALL_SITES_ID ? "add" : "edit")
    );
    dom.errorActionBtn.addEventListener("click", () =>
      openSiteModal(currentSnapshot?.active_site_id === ALL_SITES_ID ? "add" : "edit")
    );

    dom.themeToggleBtn.addEventListener("click", toggleTheme);
    dom.themeToggleBtnPrompts.addEventListener("click", toggleTheme);

    dom.sidebarWidgetPulse?.addEventListener("click", () => handleToggleDesktopWidget("pulse"));
    dom.popoutWidgetPulse?.addEventListener("click", () => handleToggleDesktopWidget("pulse"));
    dom.sidebarWidgetTopPages?.addEventListener("click", () => handleToggleDesktopWidget("top_pages"));
    dom.popoutWidgetTopPages?.addEventListener("click", () => handleToggleDesktopWidget("top_pages"));
    dom.sidebarWidgetsReset?.addEventListener("click", handleResetDesktopWidgets);

    dom.dashboardSearch.addEventListener("input", () => {
      searchFilter = dom.dashboardSearch.value || "";
      window.dispatchEvent(new CustomEvent("vt:search", { detail: searchFilter }));
      renderDashboard();
    });

    dom.navPromptsBtn.addEventListener("click", () => switchView("prompts"));
    dom.quickPromptsBtn.addEventListener("click", () => switchView("prompts"));
    dom.backToDashboardBtn.addEventListener("click", () => switchView("dashboard"));

    dom.stackPills.forEach((btn) => {
      btn.addEventListener("click", () => {
        activePromptStack = btn.getAttribute("data-stack") || "nextjs";
        renderPrompt();
      });
    });
    dom.promptSiteUrl.addEventListener("input", renderPrompt);
    dom.copyPromptBtn.addEventListener("click", handleCopyPrompt);

    dom.siteCancelBtn.addEventListener("click", closeSiteModal);
    dom.siteForm.addEventListener("submit", handleSiteSubmit);
    dom.siteDeleteBtn.addEventListener("click", handleDeleteSite);
    dom.siteModal.addEventListener("click", (e) => {
      if (e.target === dom.siteModal) closeSiteModal();
    });

    dom.settingsBtn.addEventListener("click", openSettingsModal);
    dom.modalCancelBtn.addEventListener("click", closeSettingsModal);
    dom.settingsForm.addEventListener("submit", handleSettingsSubmit);
    dom.settingsModal.addEventListener("click", (e) => {
      if (e.target === dom.settingsModal) closeSettingsModal();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!dom.siteModal.classList.contains("hidden")) closeSiteModal();
        if (!dom.settingsModal.classList.contains("hidden")) closeSettingsModal();
      }
    });

    bindChartInteractions();
  }

  async function init() {
    initTheme();
    bindEvents();
    renderPrompt();

    try {
      const { invoke, listen } = getTauriApis();
      await listen("stats:update", (event) => renderSnapshot(event.payload));
      const initial = await invoke("get_dashboard_snapshot");
      renderSnapshot(initial);
    } catch (err) {
      renderStatus("error", String(err));
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
