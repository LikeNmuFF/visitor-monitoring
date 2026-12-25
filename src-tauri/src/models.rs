use serde::{Deserialize, Serialize};
use tokio::sync::{Notify, RwLock};

pub const MAX_HISTORY_POINTS: usize = 24;
pub const ALL_SITES_ID: &str = "all";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SiteConfig {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub api_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub demo_mode: bool,
}

impl SiteConfig {
    pub fn default_demo() -> Self {
        Self {
            id: "demo-site".to_string(),
            name: "Demo Web App".to_string(),
            api_url: String::new(),
            api_key: String::new(),
            demo_mode: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct WidgetWindowConfig {
    pub visible: bool,
    pub always_on_top: bool,
    pub x: Option<f64>,
    pub y: Option<f64>,
}

impl Default for WidgetWindowConfig {
    fn default() -> Self {
        Self {
            visible: true,
            always_on_top: false,
            x: None,
            y: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct DesktopWidgetsConfig {
    pub pulse: WidgetWindowConfig,
    pub top_pages: WidgetWindowConfig,
}

impl Default for DesktopWidgetsConfig {
    fn default() -> Self {
        Self {
            pulse: WidgetWindowConfig::default(),
            top_pages: WidgetWindowConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub sites: Vec<SiteConfig>,
    pub active_site_id: String,
    pub poll_interval_secs: u64,
    pub notify_on_new_visitor: bool,
    #[serde(default)]
    pub desktop_widgets: DesktopWidgetsConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            sites: vec![SiteConfig::default_demo()],
            active_site_id: "demo-site".to_string(),
            poll_interval_secs: 5,
            notify_on_new_visitor: true,
            desktop_widgets: DesktopWidgetsConfig::default(),
        }
    }
}

/// Legacy single-site config format kept for seamless migration on load.
#[derive(Debug, Clone, Deserialize)]
pub struct LegacyAppConfig {
    #[serde(default)]
    pub api_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_poll_interval")]
    pub poll_interval_secs: u64,
    #[serde(default = "default_notify")]
    pub notify_on_new_visitor: bool,
    #[serde(default = "default_demo")]
    pub demo_mode: bool,
}

fn default_poll_interval() -> u64 {
    5
}
fn default_notify() -> bool {
    true
}
fn default_demo() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertSitePayload {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    pub api_url: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
    pub demo_mode: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateSettingsPayload {
    pub poll_interval_secs: u64,
    pub notify_on_new_visitor: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopPage {
    pub path: String,
    pub views: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentVisit {
    pub id: String,
    pub path: String,
    #[serde(default)]
    pub referrer: String,
    #[serde(default)]
    pub country: String,
    #[serde(default)]
    pub device: String,
    #[serde(default)]
    pub timestamp: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StatsPayload {
    pub active_visitors: u64,
    pub today_views: u64,
    pub unique_today: u64,
    #[serde(default)]
    pub top_pages: Vec<TopPage>,
    #[serde(default)]
    pub recent_visits: Vec<RecentVisit>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionStatus {
    Connecting,
    Connected,
    Demo,
    Error,
}

/// Safe public snapshot for a single tracked web app.
/// Never exposes the raw Bearer token (`api_key`) to JavaScript.
#[derive(Debug, Clone, Serialize)]
pub struct SiteSnapshot {
    pub id: String,
    pub name: String,
    pub api_url: String,
    pub has_api_key: bool,
    pub demo_mode: bool,
    pub status: ConnectionStatus,
    pub error: Option<String>,
    pub stats: StatsPayload,
    pub history: Vec<u64>,
    pub last_updated_epoch_ms: u64,
}

impl SiteSnapshot {
    pub fn from_config(cfg: &SiteConfig) -> Self {
        Self {
            id: cfg.id.clone(),
            name: cfg.name.clone(),
            api_url: cfg.api_url.clone(),
            has_api_key: !cfg.api_key.trim().is_empty(),
            demo_mode: cfg.demo_mode,
            status: if cfg.demo_mode {
                ConnectionStatus::Demo
            } else {
                ConnectionStatus::Connecting
            },
            error: None,
            stats: StatsPayload::default(),
            history: Vec::with_capacity(MAX_HISTORY_POINTS),
            last_updated_epoch_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DashboardSnapshot {
    pub active_site_id: String,
    pub sites: Vec<SiteSnapshot>,
    pub poll_interval_secs: u64,
    pub notify_on_new_visitor: bool,
    pub desktop_widgets: DesktopWidgetsConfig,
}

pub struct AppState {
    pub config: RwLock<AppConfig>,
    pub snapshot: RwLock<DashboardSnapshot>,
    pub poll_notify: Notify,
}

impl AppState {
    pub fn new(initial_config: AppConfig) -> Self {
        let site_snapshots = initial_config
            .sites
            .iter()
            .map(SiteSnapshot::from_config)
            .collect();

        Self {
            snapshot: RwLock::new(DashboardSnapshot {
                active_site_id: initial_config.active_site_id.clone(),
                sites: site_snapshots,
                poll_interval_secs: initial_config.poll_interval_secs,
                notify_on_new_visitor: initial_config.notify_on_new_visitor,
                desktop_widgets: initial_config.desktop_widgets.clone(),
            }),
            config: RwLock::new(initial_config),
            poll_notify: Notify::new(),
        }
    }
}
