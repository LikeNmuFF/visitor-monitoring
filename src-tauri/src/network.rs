use std::collections::{HashMap, HashSet};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::config::clamp_poll_interval;
use crate::models::{
    AppState, ConnectionStatus, DashboardSnapshot, RecentVisit, SiteConfig, SiteSnapshot,
    StatsPayload, TopPage, MAX_HISTORY_POINTS,
};

const STATS_UPDATE_EVENT: &str = "stats:update";
const TRAY_ID: &str = "main-tray";

pub fn spawn_polling_task(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .user_agent("VisitorTracker/1.1")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let mut simulators: HashMap<String, DemoSimulator> = HashMap::new();
        let mut last_seen_ids: HashMap<String, String> = HashMap::new();

        loop {
            let (sites, poll_interval_secs, notify_enabled) = {
                let state = app.state::<AppState>();
                let cfg = state.config.read().await;
                (
                    cfg.sites.clone(),
                    cfg.poll_interval_secs,
                    cfg.notify_on_new_visitor,
                )
            };

            let active_ids: HashSet<String> = sites.iter().map(|s| s.id.clone()).collect();
            simulators.retain(|id, _| active_ids.contains(id));
            last_seen_ids.retain(|id, _| active_ids.contains(id));

            let mut results: Vec<(SiteConfig, ConnectionStatus, Option<String>, Option<StatsPayload>)> =
                Vec::with_capacity(sites.len());

            for site in &sites {
                if site.demo_mode {
                    let sim = simulators
                        .entry(site.id.clone())
                        .or_insert_with(|| DemoSimulator::new(&site.id));
                    results.push((
                        site.clone(),
                        ConnectionStatus::Demo,
                        None,
                        Some(sim.next_snapshot()),
                    ));
                } else {
                    match fetch_live_stats(&client, site).await {
                        Ok(stats) => results.push((
                            site.clone(),
                            ConnectionStatus::Connected,
                            None,
                            Some(stats),
                        )),
                        Err(err_msg) => results.push((
                            site.clone(),
                            ConnectionStatus::Error,
                            Some(err_msg),
                            None,
                        )),
                    }
                }
            }

            let now_ms = current_epoch_ms();
            let snapshot: DashboardSnapshot = {
                let state = app.state::<AppState>();
                let mut snap = state.snapshot.write().await;

                // Keep existing history for sites still present.
                let mut prev_map: HashMap<String, SiteSnapshot> = snap
                    .sites
                    .drain(..)
                    .map(|s| (s.id.clone(), s))
                    .collect();

                let mut next_sites = Vec::with_capacity(results.len());
                for (site_cfg, status, error, fetched_stats) in results {
                    let mut entry = prev_map
                        .remove(&site_cfg.id)
                        .unwrap_or_else(|| SiteSnapshot::from_config(&site_cfg));

                    entry.name = site_cfg.name;
                    entry.api_url = site_cfg.api_url;
                    entry.has_api_key = !site_cfg.api_key.trim().is_empty();
                    entry.demo_mode = site_cfg.demo_mode;
                    entry.status = status;
                    entry.error = error;

                    if let Some(stats) = fetched_stats {
                        entry.history.push(stats.active_visitors);
                        if entry.history.len() > MAX_HISTORY_POINTS {
                            let overflow = entry.history.len() - MAX_HISTORY_POINTS;
                            entry.history.drain(0..overflow);
                        }
                        entry.stats = stats;
                        entry.last_updated_epoch_ms = now_ms;
                    }

                    if matches!(
                        entry.status,
                        ConnectionStatus::Connected | ConnectionStatus::Demo
                    ) {
                        if let Some(latest) = entry.stats.recent_visits.first() {
                            let prev_id = last_seen_ids.get(&entry.id).map(String::as_str);
                            if prev_id != Some(latest.id.as_str()) {
                                if prev_id.is_some() && notify_enabled {
                                    send_new_visitor_notification(&app, &entry.name, latest);
                                }
                                last_seen_ids.insert(entry.id.clone(), latest.id.clone());
                            }
                        }
                    }

                    next_sites.push(entry);
                }

                snap.sites = next_sites;
                snap.poll_interval_secs = poll_interval_secs;
                snap.notify_on_new_visitor = notify_enabled;
                snap.clone()
            };

            update_tray_tooltip(&app, &snapshot);
            let _ = app.emit(STATS_UPDATE_EVENT, &snapshot);

            let wait_secs = clamp_poll_interval(poll_interval_secs);
            let state = app.state::<AppState>();
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(wait_secs)) => {}
                _ = state.poll_notify.notified() => {}
            }
        }
    });
}

async fn fetch_live_stats(
    client: &reqwest::Client,
    site: &SiteConfig,
) -> Result<StatsPayload, String> {
    let url = site.api_url.trim();
    if url.is_empty() {
        return Err("Stats URL is empty. Edit this web app to add its endpoint.".into());
    }
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("Stats URL must start with http:// or https://.".into());
    }

    let mut req = client.get(url);
    if !site.api_key.trim().is_empty() {
        req = req.bearer_auth(site.api_key.trim());
    }

    let response = req
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    let status_code = response.status();
    if !status_code.is_success() {
        return Err(format!(
            "Endpoint returned HTTP {} {}",
            status_code.as_u16(),
            status_code.canonical_reason().unwrap_or("")
        )
        .trim()
        .to_string());
    }

    response
        .json::<StatsPayload>()
        .await
        .map_err(|e| format!("Invalid JSON response from endpoint: {e}"))
}

fn update_tray_tooltip(app: &AppHandle, snapshot: &DashboardSnapshot) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let total_active: u64 = snapshot.sites.iter().map(|s| s.stats.active_visitors).sum();
        let site_count = snapshot.sites.len();
        let tooltip = if site_count == 1 {
            format!("Visitor Tracker — {total_active} active")
        } else {
            format!("Visitor Tracker — {total_active} active ({site_count} apps)")
        };
        let _ = tray.set_tooltip(Some(&tooltip));
    }
}

fn send_new_visitor_notification(app: &AppHandle, site_name: &str, visit: &RecentVisit) {
    let country = if visit.country.is_empty() {
        "Unknown"
    } else {
        visit.country.as_str()
    };
    let device = if visit.device.is_empty() {
        "Web"
    } else {
        visit.device.as_str()
    };
    let referrer = if visit.referrer.is_empty() {
        "direct"
    } else {
        visit.referrer.as_str()
    };

    let title = format!("New Visitor • {site_name}");
    let body = format!("{} • {} • {} via {}", visit.path, country, device, referrer);

    let _ = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .show();
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

struct DemoSimulator {
    rng_state: u64,
    active_visitors: u64,
    today_views: u64,
    unique_today: u64,
    next_event_id: u64,
    page_counts: Vec<(&'static str, u64)>,
    recent_visits: Vec<RecentVisit>,
}

impl DemoSimulator {
    fn new(site_id: &str) -> Self {
        let hash_seed = site_id
            .bytes()
            .fold(0x9E37_79B9_7F4A_7C15_u64, |acc, b| acc.wrapping_mul(31).wrapping_add(b as u64));
        let time_seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(1);
        let seed = (hash_seed ^ time_seed) | 1;

        let initial_visits = vec![
            RecentVisit {
                id: "demo-104".into(),
                path: "/projects".into(),
                referrer: "github.com".into(),
                country: "PH".into(),
                device: "Desktop".into(),
                timestamp: "4s ago".into(),
            },
            RecentVisit {
                id: "demo-103".into(),
                path: "/".into(),
                referrer: "google.com".into(),
                country: "US".into(),
                device: "Mobile".into(),
                timestamp: "19s ago".into(),
            },
            RecentVisit {
                id: "demo-102".into(),
                path: "/docs/getting-started".into(),
                referrer: "x.com".into(),
                country: "SG".into(),
                device: "Desktop".into(),
                timestamp: "42s ago".into(),
            },
            RecentVisit {
                id: "demo-101".into(),
                path: "/map".into(),
                referrer: "direct".into(),
                country: "PH".into(),
                device: "Mobile".into(),
                timestamp: "1m ago".into(),
            },
        ];

        Self {
            rng_state: seed,
            active_visitors: 12 + (seed % 9),
            today_views: 310 + (seed % 140),
            unique_today: 118 + (seed % 45),
            next_event_id: 105,
            page_counts: vec![
                ("/", 128),
                ("/map", 79),
                ("/projects", 62),
                ("/about", 43),
                ("/docs/getting-started", 31),
                ("/contact", 18),
            ],
            recent_visits: initial_visits,
        }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.rng_state = x;
        x
    }

    fn next_snapshot(&mut self) -> StatsPayload {
        const REFERRERS: &[&str] = &[
            "github.com",
            "google.com",
            "direct",
            "facebook.com",
            "linkedin.com",
            "x.com",
        ];
        const COUNTRIES: &[&str] = &["PH", "PH", "US", "SG", "GB", "DE", "JP", "CA"];
        const DEVICES: &[&str] = &["Desktop", "Mobile", "Desktop", "Mobile", "Tablet"];
        const AGES: &[&str] = &[
            "just now", "9s ago", "23s ago", "48s ago", "1m ago", "2m ago", "4m ago", "6m ago",
        ];

        let delta = (self.next_u64() % 7) as i64 - 3;
        let next_active = (self.active_visitors as i64 + delta).clamp(2, 54) as u64;
        self.active_visitors = next_active;

        let new_views = 1 + (self.next_u64() % 4);
        self.today_views += new_views;
        if self.next_u64() % 2 == 0 {
            self.unique_today += 1;
        }

        let page_idx = (self.next_u64() as usize) % self.page_counts.len();
        self.page_counts[page_idx].1 += new_views;
        let chosen_path = self.page_counts[page_idx].0;

        if self.next_u64() % 10 < 7 {
            let visit = RecentVisit {
                id: format!("demo-{}", self.next_event_id),
                path: chosen_path.to_string(),
                referrer: REFERRERS[(self.next_u64() as usize) % REFERRERS.len()].to_string(),
                country: COUNTRIES[(self.next_u64() as usize) % COUNTRIES.len()].to_string(),
                device: DEVICES[(self.next_u64() as usize) % DEVICES.len()].to_string(),
                timestamp: "just now".to_string(),
            };
            self.next_event_id += 1;
            self.recent_visits.insert(0, visit);
            self.recent_visits.truncate(12);
        }

        for (i, visit) in self.recent_visits.iter_mut().enumerate() {
            visit.timestamp = AGES.get(i).copied().unwrap_or("8m ago").to_string();
        }

        let mut top_pages: Vec<TopPage> = self
            .page_counts
            .iter()
            .map(|(path, views)| TopPage {
                path: (*path).to_string(),
                views: *views,
            })
            .collect();
        top_pages.sort_by(|a, b| b.views.cmp(&a.views));

        StatsPayload {
            active_visitors: self.active_visitors,
            today_views: self.today_views,
            unique_today: self.unique_today,
            top_pages,
            recent_visits: self.recent_visits.clone(),
        }
    }
}
