use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

use crate::config::{clamp_poll_interval, save_config};
use crate::models::{
    AppState, ConnectionStatus, DashboardSnapshot, DesktopWidgetsConfig, SiteConfig, SiteSnapshot,
    UpdateSettingsPayload, UpsertSitePayload, ALL_SITES_ID,
};
use crate::widgets;

const STATS_UPDATE_EVENT: &str = "stats:update";

fn make_site_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("site-{nanos}")
}

#[tauri::command]
pub async fn get_dashboard_snapshot(
    state: State<'_, AppState>,
) -> Result<DashboardSnapshot, String> {
    let snap = state.snapshot.read().await;
    Ok(snap.clone())
}

#[tauri::command]
pub async fn select_site(
    app: AppHandle,
    state: State<'_, AppState>,
    site_id: String,
) -> Result<DashboardSnapshot, String> {
    {
        let mut cfg = state.config.write().await;
        let is_valid = site_id == ALL_SITES_ID || cfg.sites.iter().any(|s| s.id == site_id);
        if !is_valid {
            return Err("Selected web app was not found.".to_string());
        }
        cfg.active_site_id = site_id.clone();
        save_config(&app, &cfg)?;
    }

    let updated = {
        let mut snap = state.snapshot.write().await;
        snap.active_site_id = site_id;
        snap.clone()
    };

    let _ = app.emit(STATS_UPDATE_EVENT, &updated);
    Ok(updated)
}

#[tauri::command]
pub async fn upsert_site(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: UpsertSitePayload,
) -> Result<DashboardSnapshot, String> {
    let trimmed_name = payload.name.trim().to_string();
    if trimmed_name.is_empty() {
        return Err("Enter a name for this web app.".to_string());
    }

    let trimmed_url = payload.api_url.trim().to_string();
    if !payload.demo_mode && trimmed_url.is_empty() {
        return Err("Enter a Stats Endpoint URL or enable Demo Mode.".to_string());
    }

    let target_id = {
        let mut cfg = state.config.write().await;
        let site_id = if let Some(existing_id) = payload.id.filter(|id| !id.trim().is_empty()) {
            if let Some(existing) = cfg.sites.iter_mut().find(|s| s.id == existing_id) {
                let next_key = if payload.clear_api_key {
                    String::new()
                } else if let Some(k) = payload.api_key {
                    let t = k.trim().to_string();
                    if t.is_empty() {
                        existing.api_key.clone()
                    } else {
                        t
                    }
                } else {
                    existing.api_key.clone()
                };

                existing.name = trimmed_name.clone();
                existing.api_url = trimmed_url.clone();
                existing.api_key = next_key;
                existing.demo_mode = payload.demo_mode;
                existing.id.clone()
            } else {
                return Err("Web app to update was not found.".to_string());
            }
        } else {
            let new_id = make_site_id();
            let new_key = if payload.clear_api_key {
                String::new()
            } else {
                payload.api_key.unwrap_or_default().trim().to_string()
            };

            cfg.sites.push(SiteConfig {
                id: new_id.clone(),
                name: trimmed_name.clone(),
                api_url: trimmed_url.clone(),
                api_key: new_key,
                demo_mode: payload.demo_mode,
            });
            cfg.active_site_id = new_id.clone();
            new_id
        };

        save_config(&app, &cfg)?;
        site_id
    };

    let updated_snapshot = {
        let cfg = state.config.read().await;
        let mut snap = state.snapshot.write().await;

        if let Some(entry) = snap.sites.iter_mut().find(|s| s.id == target_id) {
            if let Some(site_cfg) = cfg.sites.iter().find(|s| s.id == target_id) {
                entry.name = site_cfg.name.clone();
                entry.api_url = site_cfg.api_url.clone();
                entry.has_api_key = !site_cfg.api_key.trim().is_empty();
                entry.demo_mode = site_cfg.demo_mode;
                entry.status = if site_cfg.demo_mode {
                    ConnectionStatus::Demo
                } else {
                    ConnectionStatus::Connecting
                };
                if site_cfg.demo_mode {
                    entry.error = None;
                }
            }
        } else if let Some(site_cfg) = cfg.sites.iter().find(|s| s.id == target_id) {
            snap.sites.push(SiteSnapshot::from_config(site_cfg));
        }

        snap.active_site_id = cfg.active_site_id.clone();
        snap.clone()
    };

    state.poll_notify.notify_one();
    let _ = app.emit(STATS_UPDATE_EVENT, &updated_snapshot);
    Ok(updated_snapshot)
}

#[tauri::command]
pub async fn delete_site(
    app: AppHandle,
    state: State<'_, AppState>,
    site_id: String,
) -> Result<DashboardSnapshot, String> {
    {
        let mut cfg = state.config.write().await;
        if cfg.sites.len() <= 1 {
            return Err("Keep at least one web app configured.".to_string());
        }

        let before = cfg.sites.len();
        cfg.sites.retain(|s| s.id != site_id);
        if cfg.sites.len() == before {
            return Err("Web app was not found.".to_string());
        }

        if cfg.active_site_id == site_id {
            cfg.active_site_id = cfg.sites[0].id.clone();
        }
        save_config(&app, &cfg)?;
    }

    let updated = {
        let cfg = state.config.read().await;
        let mut snap = state.snapshot.write().await;
        snap.sites.retain(|s| s.id != site_id);
        snap.active_site_id = cfg.active_site_id.clone();
        snap.clone()
    };

    state.poll_notify.notify_one();
    let _ = app.emit(STATS_UPDATE_EVENT, &updated);
    Ok(updated)
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: UpdateSettingsPayload,
) -> Result<DashboardSnapshot, String> {
    let clamped = clamp_poll_interval(payload.poll_interval_secs);

    {
        let mut cfg = state.config.write().await;
        cfg.poll_interval_secs = clamped;
        cfg.notify_on_new_visitor = payload.notify_on_new_visitor;
        save_config(&app, &cfg)?;
    }

    let updated = {
        let mut snap = state.snapshot.write().await;
        snap.poll_interval_secs = clamped;
        snap.notify_on_new_visitor = payload.notify_on_new_visitor;
        snap.clone()
    };

    state.poll_notify.notify_one();
    let _ = app.emit(STATS_UPDATE_EVENT, &updated);
    Ok(updated)
}

#[tauri::command]
pub async fn toggle_desktop_widget(
    app: AppHandle,
    state: State<'_, AppState>,
    widget_id: String,
    visible: Option<bool>,
) -> Result<DesktopWidgetsConfig, String> {
    widgets::apply_widget_visibility(&app, &state, &widget_id, visible).await
}

#[tauri::command]
pub async fn set_desktop_widget_pin(
    app: AppHandle,
    state: State<'_, AppState>,
    widget_id: String,
    always_on_top: bool,
) -> Result<DesktopWidgetsConfig, String> {
    widgets::apply_widget_pin(&app, &state, &widget_id, always_on_top).await
}

#[tauri::command]
pub async fn reset_desktop_widgets_layout(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DesktopWidgetsConfig, String> {
    widgets::reset_widget_positions(&app, &state).await
}

#[tauri::command]
pub async fn open_main_dashboard(app: AppHandle) -> Result<(), String> {
    crate::show_main_window(&app);
    Ok(())
}
