use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

use crate::models::{AppConfig, LegacyAppConfig, SiteConfig, ALL_SITES_ID};

pub const MIN_POLL_INTERVAL_SECS: u64 = 2;
pub const MAX_POLL_INTERVAL_SECS: u64 = 300;
const CONFIG_FILE_NAME: &str = "config.json";

pub fn clamp_poll_interval(secs: u64) -> u64 {
    secs.clamp(MIN_POLL_INTERVAL_SECS, MAX_POLL_INTERVAL_SECS)
}

fn config_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    Ok(dir.join(CONFIG_FILE_NAME))
}

fn normalize_config(mut cfg: AppConfig) -> AppConfig {
    cfg.poll_interval_secs = clamp_poll_interval(cfg.poll_interval_secs);

    if cfg.sites.is_empty() {
        cfg.sites.push(SiteConfig::default_demo());
    }

    let valid_active = cfg.active_site_id == ALL_SITES_ID
        || cfg.sites.iter().any(|s| s.id == cfg.active_site_id);

    if !valid_active {
        cfg.active_site_id = cfg.sites[0].id.clone();
    }

    cfg
}

pub fn load_config(app: &AppHandle) -> AppConfig {
    let path = match config_file_path(app) {
        Ok(p) => p,
        Err(_) => return AppConfig::default(),
    };

    let raw = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return AppConfig::default(),
    };

    let value: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return AppConfig::default(),
    };

    if value.get("sites").is_some() {
        return match serde_json::from_value::<AppConfig>(value) {
            Ok(cfg) => normalize_config(cfg),
            Err(_) => AppConfig::default(),
        };
    }

    // Migrate legacy single-site config.json into the new multi-site schema.
    if let Ok(legacy) = serde_json::from_value::<LegacyAppConfig>(value) {
        let name = if legacy.demo_mode || legacy.api_url.trim().is_empty() {
            "Demo Web App".to_string()
        } else {
            derive_name_from_url(&legacy.api_url)
        };

        let migrated = AppConfig {
            sites: vec![SiteConfig {
                id: "primary-site".to_string(),
                name,
                api_url: legacy.api_url,
                api_key: legacy.api_key,
                demo_mode: legacy.demo_mode,
            }],
            active_site_id: "primary-site".to_string(),
            poll_interval_secs: clamp_poll_interval(legacy.poll_interval_secs),
            notify_on_new_visitor: legacy.notify_on_new_visitor,
        };
        let _ = save_config(app, &migrated);
        return migrated;
    }

    AppConfig::default()
}

fn derive_name_from_url(url: &str) -> String {
    let stripped = url
        .trim()
        .strip_prefix("https://")
        .or_else(|| url.trim().strip_prefix("http://"))
        .unwrap_or(url.trim());
    let host = stripped.split('/').next().unwrap_or("Web App");
    if host.is_empty() {
        "Web App".to_string()
    } else {
        host.to_string()
    }
}

pub fn save_config(app: &AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = config_file_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;
    }

    let sanitized = normalize_config(config.clone());
    let json = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("Failed to serialize configuration: {e}"))?;

    fs::write(&path, json).map_err(|e| format!("Failed to write configuration file: {e}"))
}
