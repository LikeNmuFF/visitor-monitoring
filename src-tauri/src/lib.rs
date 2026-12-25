mod commands;
mod config;
mod models;
mod network;
mod widgets;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

use crate::models::AppState;

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let initial_config = config::load_config(app.handle());
            let initial_widgets = initial_config.desktop_widgets.clone();
            app.manage(AppState::new(initial_config));

            let open_item =
                MenuItem::with_id(app, "open", "Open Dashboard", true, None::<&str>)?;
            let toggle_pulse_item = MenuItem::with_id(
                app,
                "toggle-widget-pulse",
                "Toggle Live Pulse Widget",
                true,
                None::<&str>,
            )?;
            let toggle_pages_item = MenuItem::with_id(
                app,
                "toggle-widget-top-pages",
                "Toggle Top Pages Widget",
                true,
                None::<&str>,
            )?;
            let reset_widgets_item = MenuItem::with_id(
                app,
                "reset-widgets",
                "Reset Widget Positions",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[
                    &open_item,
                    &toggle_pulse_item,
                    &toggle_pages_item,
                    &reset_widgets_item,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&tray_menu)
                .tooltip("Visitor Tracker — Connecting...")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "toggle-widget-pulse" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = handle.state::<AppState>();
                            let _ = widgets::apply_widget_visibility(
                                &handle,
                                &state,
                                widgets::PULSE_WIDGET_ID,
                                None,
                            )
                            .await;
                        });
                    }
                    "toggle-widget-top-pages" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = handle.state::<AppState>();
                            let _ = widgets::apply_widget_visibility(
                                &handle,
                                &state,
                                widgets::TOP_PAGES_WIDGET_ID,
                                None,
                            )
                            .await;
                        });
                    }
                    "reset-widgets" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = handle.state::<AppState>();
                            let _ = widgets::reset_widget_positions(&handle, &state).await;
                        });
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            tray_builder.build(app)?;

            widgets::init_desktop_widgets(app.handle(), &initial_widgets);

            network::spawn_polling_task(app.handle().clone());

            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                } else if let Some(widget_id) = widgets::widget_id_for_label(window.label()) {
                    api.prevent_close();
                    let _ = window.hide();
                    let handle = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move {
                        let state = handle.state::<AppState>();
                        let _ = widgets::apply_widget_visibility(
                            &handle,
                            &state,
                            widget_id,
                            Some(false),
                        )
                        .await;
                    });
                }
            }
            WindowEvent::Moved(pos) => {
                if let Some(widget_id) = widgets::widget_id_for_label(window.label()) {
                    let scale = window.scale_factor().unwrap_or(1.0);
                    widgets::handle_widget_moved(
                        window.app_handle().clone(),
                        widget_id,
                        pos.x,
                        pos.y,
                        scale,
                    );
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard_snapshot,
            commands::select_site,
            commands::upsert_site,
            commands::delete_site,
            commands::update_settings,
            commands::toggle_desktop_widget,
            commands::set_desktop_widget_pin,
            commands::reset_desktop_widgets_layout,
            commands::open_main_dashboard
        ])
        .run(tauri::generate_context!())
        .expect("error while running Visitor Tracker");
}
