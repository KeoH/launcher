use crate::AppState;
use crate::installer::current_installer;
use crate::models::normalize_language;
use std::path::Path;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub const TRAY_ID: &str = "keoh-gamesuite-tray";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TrayLabels {
    pub open_suite: &'static str,
    pub open_app_prefix: &'static str,
    pub check_updates: &'static str,
    pub quit: &'static str,
}

pub fn tray_labels(lang: &str) -> TrayLabels {
    match normalize_language(lang) {
        "es" => TrayLabels {
            open_suite: "Abrir KeoH Game Suite",
            open_app_prefix: "Abrir",
            check_updates: "Buscar actualizaciones",
            quit: "Salir",
        },
        _ => TrayLabels {
            open_suite: "Open KeoH Game Suite",
            open_app_prefix: "Open",
            check_updates: "Check for updates",
            quit: "Quit",
        },
    }
}

pub fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    let lang = app.state::<AppState>().config.lock().unwrap().language.clone();
    let labels = tray_labels(&lang);

    let open_item = MenuItem::with_id(app, "tray_open", labels.open_suite, true, None::<&str>)?;
    menu.append(&open_item)?;

    let installed_apps: Vec<(String, String)> = {
        let state = app.state::<AppState>();
        let reg = state.registry.lock().unwrap();
        let catalog = state.catalog.lock().unwrap();
        let mut items: Vec<(String, String)> = reg
            .apps
            .values()
            .map(|inst| {
                let name = catalog
                    .as_ref()
                    .and_then(|c| c.apps.iter().find(|a| a.id == inst.id))
                    .map(|a| a.name.clone())
                    .unwrap_or_else(|| inst.id.clone());
                (inst.id.clone(), name)
            })
            .collect();
        items.sort_by(|a, b| a.1.cmp(&b.1));
        items
    };

    if !installed_apps.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        for (app_id, name) in installed_apps {
            let item = MenuItem::with_id(
                app,
                format!("launch:{app_id}"),
                format!("{} {name}", labels.open_app_prefix),
                true,
                None::<&str>,
            )?;
            menu.append(&item)?;
        }
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let refresh_item =
        MenuItem::with_id(app, "tray_refresh", labels.check_updates, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", labels.quit, true, None::<&str>)?;
    menu.append(&refresh_item)?;
    menu.append(&quit_item)?;

    Ok(menu)
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_tray_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("KeoH Game Suite")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id.as_ref();
            if id == "tray_open" {
                show_main_window(app);
            } else if id == "tray_refresh" {
                show_main_window(app);
                let _ = app.emit("suite://refresh-catalog", ());
            } else if id == "tray_quit" {
                app.exit(0);
            } else if let Some(app_id) = id.strip_prefix("launch:") {
                let exe_path = {
                    let state = app.state::<AppState>();
                    let reg = state.registry.lock().unwrap();
                    reg.apps
                        .get(app_id)
                        .map(|inst| Path::new(&inst.install_dir).join(&inst.executable_rel_path))
                };
                if let Some(path) = exe_path {
                    let _ = current_installer().launch(&path);
                }
            }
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
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn rebuild_tray_menu(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID)
        && let Ok(menu) = build_tray_menu(app)
    {
        let _ = tray.set_menu(Some(menu));
    }
}

#[cfg(test)]
mod tests {
    use super::tray_labels;

    #[test]
    fn tray_labels_returns_localized_strings_with_english_fallback() {
        let en = tray_labels("en");
        assert_eq!(en.open_suite, "Open KeoH Game Suite");
        assert_eq!(en.open_app_prefix, "Open");
        assert_eq!(en.check_updates, "Check for updates");
        assert_eq!(en.quit, "Quit");

        let es = tray_labels("es");
        assert_eq!(es.open_suite, "Abrir KeoH Game Suite");
        assert_eq!(es.open_app_prefix, "Abrir");
        assert_eq!(es.check_updates, "Buscar actualizaciones");
        assert_eq!(es.quit, "Salir");

        assert_eq!(tray_labels("de"), en);
    }
}
