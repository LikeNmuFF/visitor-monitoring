use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::config::save_config;
use crate::models::{AppState, DesktopWidgetsConfig, WidgetWindowConfig};

pub const PULSE_WIDGET_ID: &str = "pulse";
pub const TOP_PAGES_WIDGET_ID: &str = "top_pages";
pub const PULSE_WINDOW_LABEL: &str = "widget-pulse";
pub const TOP_PAGES_WINDOW_LABEL: &str = "widget-top-pages";

pub const WIDGET_WIDTH: f64 = 340.0;
pub const PULSE_WIDGET_HEIGHT: f64 = 248.0;
pub const TOP_PAGES_WIDGET_HEIGHT: f64 = 304.0;
pub const WIDGET_MARGIN: f64 = 20.0;
pub const WIDGET_STACK_GAP: f64 = 12.0;
const OFF_SCREEN_SENTINEL: f64 = -5000.0;
const STATS_UPDATE_EVENT: &str = "stats:update";

static PULSE_MOVE_SEQ: AtomicU64 = AtomicU64::new(0);
static TOP_PAGES_MOVE_SEQ: AtomicU64 = AtomicU64::new(0);

pub fn label_for_widget(widget_id: &str) -> Option<&'static str> {
    match widget_id {
        PULSE_WIDGET_ID => Some(PULSE_WINDOW_LABEL),
        TOP_PAGES_WIDGET_ID => Some(TOP_PAGES_WINDOW_LABEL),
        _ => None,
    }
}

pub fn widget_id_for_label(label: &str) -> Option<&'static str> {
    match label {
        PULSE_WINDOW_LABEL => Some(PULSE_WIDGET_ID),
        TOP_PAGES_WINDOW_LABEL => Some(TOP_PAGES_WIDGET_ID),
        _ => None,
    }
}

fn html_file_for_widget(widget_id: &str) -> Option<&'static str> {
    match widget_id {
        PULSE_WIDGET_ID => Some("widget-pulse.html"),
        TOP_PAGES_WIDGET_ID => Some("widget-top-pages.html"),
        _ => None,
    }
}

fn title_for_widget(widget_id: &str) -> &'static str {
    match widget_id {
        TOP_PAGES_WIDGET_ID => "Top Pages Widget",
        _ => "Live Visitor Pulse Widget",
    }
}

fn height_for_widget(widget_id: &str) -> f64 {
    match widget_id {
        TOP_PAGES_WIDGET_ID => TOP_PAGES_WIDGET_HEIGHT,
        _ => PULSE_WIDGET_HEIGHT,
    }
}

fn move_counter(widget_id: &str) -> Option<&'static AtomicU64> {
    match widget_id {
        PULSE_WIDGET_ID => Some(&PULSE_MOVE_SEQ),
        TOP_PAGES_WIDGET_ID => Some(&TOP_PAGES_MOVE_SEQ),
        _ => None,
    }
}

fn widget_cfg_mut<'a>(
    widgets: &'a mut DesktopWidgetsConfig,
    widget_id: &str,
) -> Option<&'a mut WidgetWindowConfig> {
    match widget_id {
        PULSE_WIDGET_ID => Some(&mut widgets.pulse),
        TOP_PAGES_WIDGET_ID => Some(&mut widgets.top_pages),
        _ => None,
    }
}

pub fn is_valid_coord(x: f64, y: f64) -> bool {
    x.is_finite() && y.is_finite() && x > OFF_SCREEN_SENTINEL && y > OFF_SCREEN_SENTINEL
}

pub fn compute_default_position(
    widget_id: &str,
    mon_x: i32,
    mon_y: i32,
    mon_w: u32,
    scale: f64,
) -> (f64, f64) {
    let safe_scale = if scale > 0.0 && scale.is_finite() {
        scale
    } else {
        1.0
    };
    let lx = mon_x as f64 / safe_scale;
    let ly = mon_y as f64 / safe_scale;
    let lw = mon_w as f64 / safe_scale;

    let x = (lx + lw - WIDGET_WIDTH - WIDGET_MARGIN).max(lx + WIDGET_MARGIN);
    let y = if widget_id == TOP_PAGES_WIDGET_ID {
        ly + WIDGET_MARGIN + PULSE_WIDGET_HEIGHT + WIDGET_STACK_GAP
    } else {
        ly + WIDGET_MARGIN
    };
    (x.round(), y.round())
}

fn default_position_for_app(app: &AppHandle, widget_id: &str) -> (f64, f64) {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let pos = monitor.position();
        let size = monitor.size();
        let scale = monitor.scale_factor();
        return compute_default_position(widget_id, pos.x, pos.y, size.width, scale);
    }
    if widget_id == TOP_PAGES_WIDGET_ID {
        (40.0, 280.0)
    } else {
        (40.0, 20.0)
    }
}

pub fn ensure_widget_window(
    app: &AppHandle,
    widget_id: &str,
    cfg: &WidgetWindowConfig,
) -> Result<WebviewWindow, String> {
    let label = label_for_widget(widget_id)
        .ok_or_else(|| format!("Unknown desktop widget id: {widget_id}"))?;
    let html_file = html_file_for_widget(widget_id)
        .ok_or_else(|| format!("Unknown desktop widget html for: {widget_id}"))?;

    if let Some(existing) = app.get_webview_window(label) {
        return Ok(existing);
    }

    let (pos_x, pos_y) = match (cfg.x, cfg.y) {
        (Some(x), Some(y)) if is_valid_coord(x, y) => (x, y),
        _ => default_position_for_app(app, widget_id),
    };

    WebviewWindowBuilder::new(app, label, WebviewUrl::App(PathBuf::from(html_file)))
        .title(title_for_widget(widget_id))
        .inner_size(WIDGET_WIDTH, height_for_widget(widget_id))
        .position(pos_x, pos_y)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(cfg.always_on_top)
        .visible(cfg.visible)
        .build()
        .map_err(|e| format!("Failed to create desktop widget window '{label}': {e}"))
}

pub fn init_desktop_widgets(app: &AppHandle, widgets_cfg: &DesktopWidgetsConfig) {
    let _ = ensure_widget_window(app, PULSE_WIDGET_ID, &widgets_cfg.pulse);
    let _ = ensure_widget_window(app, TOP_PAGES_WIDGET_ID, &widgets_cfg.top_pages);
}

pub async fn apply_widget_visibility(
    app: &AppHandle,
    state: &AppState,
    widget_id: &str,
    target_visible: Option<bool>,
) -> Result<DesktopWidgetsConfig, String> {
    let (updated_widgets, widget_cfg) = {
        let mut cfg = state.config.write().await;
        let entry = widget_cfg_mut(&mut cfg.desktop_widgets, widget_id)
            .ok_or_else(|| format!("Unknown desktop widget id: {widget_id}"))?;
        let next_visible = target_visible.unwrap_or(!entry.visible);
        entry.visible = next_visible;
        let cloned_entry = entry.clone();
        save_config(app, &cfg)?;
        (cfg.desktop_widgets.clone(), cloned_entry)
    };

    let snapshot = {
        let mut snap = state.snapshot.write().await;
        snap.desktop_widgets = updated_widgets.clone();
        snap.clone()
    };

    let win = ensure_widget_window(app, widget_id, &widget_cfg)?;
    if widget_cfg.visible {
        let _ = win.set_always_on_top(widget_cfg.always_on_top);
        let _ = win.show();
    } else {
        let _ = win.hide();
    }

    let _ = app.emit(STATS_UPDATE_EVENT, &snapshot);
    Ok(updated_widgets)
}

pub async fn apply_widget_pin(
    app: &AppHandle,
    state: &AppState,
    widget_id: &str,
    always_on_top: bool,
) -> Result<DesktopWidgetsConfig, String> {
    let updated_widgets = {
        let mut cfg = state.config.write().await;
        let entry = widget_cfg_mut(&mut cfg.desktop_widgets, widget_id)
            .ok_or_else(|| format!("Unknown desktop widget id: {widget_id}"))?;
        entry.always_on_top = always_on_top;
        save_config(app, &cfg)?;
        cfg.desktop_widgets.clone()
    };

    let snapshot = {
        let mut snap = state.snapshot.write().await;
        snap.desktop_widgets = updated_widgets.clone();
        snap.clone()
    };

    if let Some(label) = label_for_widget(widget_id) {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.set_always_on_top(always_on_top);
        }
    }

    let _ = app.emit(STATS_UPDATE_EVENT, &snapshot);
    Ok(updated_widgets)
}

pub async fn reset_widget_positions(
    app: &AppHandle,
    state: &AppState,
) -> Result<DesktopWidgetsConfig, String> {
    let updated_widgets = {
        let mut cfg = state.config.write().await;
        cfg.desktop_widgets.pulse.x = None;
        cfg.desktop_widgets.pulse.y = None;
        cfg.desktop_widgets.pulse.visible = true;
        cfg.desktop_widgets.top_pages.x = None;
        cfg.desktop_widgets.top_pages.y = None;
        cfg.desktop_widgets.top_pages.visible = true;
        save_config(app, &cfg)?;
        cfg.desktop_widgets.clone()
    };

    let snapshot = {
        let mut snap = state.snapshot.write().await;
        snap.desktop_widgets = updated_widgets.clone();
        snap.clone()
    };

    for (widget_id, wcfg) in [
        (PULSE_WIDGET_ID, &updated_widgets.pulse),
        (TOP_PAGES_WIDGET_ID, &updated_widgets.top_pages),
    ] {
        let (x, y) = default_position_for_app(app, widget_id);
        if let Ok(win) = ensure_widget_window(app, widget_id, wcfg) {
            let _ = win.set_position(LogicalPosition::new(x, y));
            let _ = win.set_always_on_top(wcfg.always_on_top);
            let _ = win.show();
        }
    }

    let _ = app.emit(STATS_UPDATE_EVENT, &snapshot);
    Ok(updated_widgets)
}

pub fn handle_widget_moved(
    app: AppHandle,
    widget_id: &'static str,
    phys_x: i32,
    phys_y: i32,
    scale: f64,
) {
    let safe_scale = if scale > 0.0 && scale.is_finite() {
        scale
    } else {
        1.0
    };
    let lx = phys_x as f64 / safe_scale;
    let ly = phys_y as f64 / safe_scale;
    if !is_valid_coord(lx, ly) {
        return;
    }

    let Some(counter) = move_counter(widget_id) else {
        return;
    };
    let seq = counter.fetch_add(1, Ordering::Relaxed) + 1;
    let rounded_x = lx.round();
    let rounded_y = ly.round();

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if counter.load(Ordering::Relaxed) != seq {
            return;
        }
        let state = app.state::<AppState>();
        let updated_widgets = {
            let mut cfg = state.config.write().await;
            if let Some(entry) = widget_cfg_mut(&mut cfg.desktop_widgets, widget_id) {
                entry.x = Some(rounded_x);
                entry.y = Some(rounded_y);
            }
            let _ = save_config(&app, &cfg);
            cfg.desktop_widgets.clone()
        };
        let mut snap = state.snapshot.write().await;
        snap.desktop_widgets = updated_widgets;
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compute_default_position_handles_dpi_scales() {
        // 1920x1080 @ 100%
        assert_eq!(
            compute_default_position(PULSE_WIDGET_ID, 0, 0, 1920, 1.0),
            (1560.0, 20.0)
        );
        assert_eq!(
            compute_default_position(TOP_PAGES_WIDGET_ID, 0, 0, 1920, 1.0),
            (1560.0, 280.0)
        );

        // 1920x1080 @ 125% -> logical width 1536
        assert_eq!(
            compute_default_position(PULSE_WIDGET_ID, 0, 0, 1920, 1.25),
            (1176.0, 20.0)
        );

        // 2880x1800 @ 150% -> logical width 1920
        assert_eq!(
            compute_default_position(PULSE_WIDGET_ID, 0, 0, 2880, 1.5),
            (1560.0, 20.0)
        );
        assert_eq!(
            compute_default_position(TOP_PAGES_WIDGET_ID, 0, 0, 2880, 1.5),
            (1560.0, 280.0)
        );

        // Invalid scale falls back to 1.0
        assert_eq!(
            compute_default_position(PULSE_WIDGET_ID, 0, 0, 1920, 0.0),
            (1560.0, 20.0)
        );
    }

    #[test]
    fn is_valid_coord_filters_minimized_sentinel_and_non_finite() {
        assert!(is_valid_coord(0.0, 0.0));
        assert!(is_valid_coord(1200.0, 25.0));
        assert!(is_valid_coord(-1200.0, 100.0)); // secondary monitor left of primary
        assert!(!is_valid_coord(-32000.0, -32000.0));
        assert!(!is_valid_coord(-5000.0, 10.0));
        assert!(!is_valid_coord(f64::NAN, 10.0));
        assert!(!is_valid_coord(10.0, f64::INFINITY));
    }

    #[test]
    fn label_and_widget_id_mapping_round_trips() {
        assert_eq!(label_for_widget(PULSE_WIDGET_ID), Some(PULSE_WINDOW_LABEL));
        assert_eq!(
            label_for_widget(TOP_PAGES_WIDGET_ID),
            Some(TOP_PAGES_WINDOW_LABEL)
        );
        assert_eq!(label_for_widget("unknown"), None);
        assert_eq!(
            widget_id_for_label(PULSE_WINDOW_LABEL),
            Some(PULSE_WIDGET_ID)
        );
        assert_eq!(
            widget_id_for_label(TOP_PAGES_WINDOW_LABEL),
            Some(TOP_PAGES_WIDGET_ID)
        );
        assert_eq!(widget_id_for_label("main"), None);
    }
}
