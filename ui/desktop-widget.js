(() => {
  "use strict";

  const THEME_KEY = "vt_theme_mode";

  function applyTheme(theme) {
    const normalized = theme === "dark" ? "dark" : "light";
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-theme", normalized);
    }
    return normalized;
  }

  function loadTheme() {
    try {
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem(THEME_KEY) : null;
      return applyTheme(saved === "dark" ? "dark" : "light");
    } catch {
      return applyTheme("light");
    }
  }

  function getWidgetId() {
    const attr =
      typeof document !== "undefined" && document.body
        ? document.body.getAttribute("data-widget")
        : null;
    return attr === "top_pages" ? "top_pages" : "pulse";
  }

  function updatePinButton(isPinned) {
    if (typeof document === "undefined") return;
    const pinBtn = document.getElementById("dw-pin-btn");
    if (!pinBtn) return;
    pinBtn.classList.toggle("is-pinned", Boolean(isPinned));
    pinBtn.setAttribute("aria-pressed", String(Boolean(isPinned)));
    pinBtn.title = isPinned ? "Unpin from top" : "Pin above other windows";
  }

  function init() {
    const widgetId = getWidgetId();
    let isPinned = false;

    loadTheme();

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("storage", (event) => {
        if (!event || event.key === THEME_KEY || event.key === null) {
          applyTheme(event?.newValue === "dark" ? "dark" : loadTheme());
        }
      });
    }

    const syncPinFromSnapshot = (snapshot) => {
      const cfg = snapshot?.desktop_widgets?.[widgetId];
      if (cfg && typeof cfg.always_on_top === "boolean") {
        isPinned = cfg.always_on_top;
        updatePinButton(isPinned);
      }
    };

    const tauri = typeof window !== "undefined" ? window.__TAURI__ : null;
    const invoke = tauri?.core?.invoke;
    const listen = tauri?.event?.listen;

    if (listen) {
      listen("stats:update", (event) => {
        syncPinFromSnapshot(event?.payload);
      });
      listen("theme:changed", (event) => {
        applyTheme(event?.payload === "dark" ? "dark" : "light");
      });
    }

    if (invoke) {
      invoke("get_dashboard_snapshot")
        .then((snapshot) => syncPinFromSnapshot(snapshot))
        .catch(() => {});
    }

    const pinBtn = document.getElementById("dw-pin-btn");
    if (pinBtn) {
      pinBtn.addEventListener("click", async () => {
        const nextPinned = !isPinned;
        isPinned = nextPinned;
        updatePinButton(isPinned);
        if (invoke) {
          try {
            const updated = await invoke("set_desktop_widget_pin", {
              widgetId,
              alwaysOnTop: nextPinned,
            });
            const saved = updated?.[widgetId]?.always_on_top;
            if (typeof saved === "boolean") {
              isPinned = saved;
              updatePinButton(isPinned);
            }
          } catch {
            isPinned = !nextPinned;
            updatePinButton(isPinned);
          }
        }
      });
    }

    const openBtn = document.getElementById("dw-open-btn");
    if (openBtn) {
      openBtn.addEventListener("click", () => {
        if (invoke) {
          invoke("open_main_dashboard").catch(() => {});
        }
      });
    }

    const closeBtn = document.getElementById("dw-close-btn");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        if (invoke) {
          invoke("toggle_desktop_widget", { widgetId, visible: false }).catch(() => {});
        }
      });
    }

    return { widgetId, getIsPinned: () => isPinned };
  }

  const api = {
    THEME_KEY,
    applyTheme,
    loadTheme,
    getWidgetId,
    updatePinButton,
    init,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.DesktopWidgetShell = api;
  }

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
