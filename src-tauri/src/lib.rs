pub mod catalog;
pub mod config;
pub mod downloader;
pub mod error;
pub mod fs_utils;
pub mod installer;
pub mod models;
pub mod process_guard;
pub mod registry;
pub mod tray;

use crate::error::LauncherError;
use crate::fs_utils::dir_size_bytes;
use crate::installer::{current_installer, current_platform_key, swap_staging_to_current};
use crate::models::{
    CacheStats, Catalog, CatalogFetchResult, InstallProgressEvent, InstalledApp,
    InstalledRegistry, LauncherConfig, LauncherUpdateInfo, LauncherUpdateProgressEvent,
    PlatformInfo,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use tokio_util::sync::CancellationToken;

pub struct AppState {
    pub data_dir: PathBuf,
    pub client: reqwest::Client,
    pub catalog: Mutex<Option<Catalog>>,
    pub registry: Mutex<InstalledRegistry>,
    pub config: Mutex<LauncherConfig>,
    pub active_tasks: Mutex<HashMap<String, CancellationToken>>,
    pub pending_launcher_update: Mutex<Option<tauri_plugin_updater::Update>>,
}

fn has_updater_pubkey(plugins: &HashMap<String, serde_json::Value>) -> bool {
    plugins
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.trim().is_empty())
}

fn is_updater_configured(config: &tauri::Config) -> bool {
    has_updater_pubkey(&config.plugins.0)
}

#[cfg(target_os = "linux")]
const APP_ID: &str = "dev.fmanzano.gamesuite";
#[cfg(target_os = "linux")]
const APP_ICON_PNG: &[u8] = include_bytes!("../icons/icon.png");
#[cfg(target_os = "linux")]
const SYSTEM_DESKTOP_FILENAMES: &[&str] = &[
    "dev.fmanzano.gamesuite.desktop",
    "KeoH Game Suite.desktop",
    "keoh-game-suite-launcher.desktop",
];

#[cfg(target_os = "linux")]
fn system_application_dirs(xdg_data_dirs: Option<&str>, data_home: Option<&Path>) -> Vec<PathBuf> {
    let raw = xdg_data_dirs
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("/usr/local/share:/usr/share");

    raw.split(':')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .filter(|dir| data_home != Some(dir.as_path()))
        .map(|dir| dir.join("applications"))
        .collect()
}

#[cfg(target_os = "linux")]
fn has_system_desktop_entry(system_app_dirs: &[PathBuf]) -> bool {
    system_app_dirs.iter().any(|dir| {
        SYSTEM_DESKTOP_FILENAMES
            .iter()
            .any(|name| dir.join(name).exists())
    })
}

#[cfg(target_os = "linux")]
fn ensure_linux_desktop_entry_with(
    system_app_dirs: &[PathBuf],
    data_home: Option<PathBuf>,
    exe_path: Option<PathBuf>,
) -> bool {
    if has_system_desktop_entry(system_app_dirs) {
        if let Some(data_home) = data_home {
            let user_desktop_path = data_home
                .join("applications")
                .join(format!("{APP_ID}.desktop"));
            if user_desktop_path.exists() && std::fs::remove_file(&user_desktop_path).is_ok() {
                return true;
            }
        }
        return false;
    }

    let (Some(data_home), Some(exe_path)) = (data_home, exe_path) else {
        return false;
    };

    let icon_dir = data_home.join("icons/hicolor/512x512/apps");
    let apps_dir = data_home.join("applications");
    let _ = std::fs::create_dir_all(&icon_dir);
    let _ = std::fs::create_dir_all(&apps_dir);

    let icon_path = icon_dir.join(format!("{APP_ID}.png"));
    if std::fs::read(&icon_path).ok().as_deref() != Some(APP_ICON_PNG) {
        let _ = std::fs::write(&icon_path, APP_ICON_PNG);
    }

    let exe_escaped = exe_path.to_string_lossy().replace('"', "\\\"");
    let content = format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=KeoH Game Suite\n\
         Comment=Launcher for KeoH Game Suite\n\
         Comment[es]=Launcher para KeoH Game Suite\n\
         Exec=\"{exe_escaped}\"\n\
         Icon={}\n\
         Terminal=false\n\
         Categories=Game;Development;Graphics;\n\
         StartupWMClass={APP_ID}\n",
        icon_path.to_string_lossy()
    );

    let desktop_path = apps_dir.join(format!("{APP_ID}.desktop"));
    if std::fs::read_to_string(&desktop_path).ok().as_deref() != Some(content.as_str()) {
        return std::fs::write(&desktop_path, content).is_ok();
    }

    false
}

#[cfg(target_os = "linux")]
fn ensure_linux_desktop_entry() {
    let data_home = std::env::var("XDG_DATA_HOME")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")));

    let exe_path = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok());

    let xdg_data_dirs = std::env::var("XDG_DATA_DIRS").ok();
    let system_app_dirs =
        system_application_dirs(xdg_data_dirs.as_deref(), data_home.as_deref());

    if ensure_linux_desktop_entry_with(&system_app_dirs, data_home.clone(), exe_path)
        && let Some(data_home) = data_home
    {
        installer::linux::refresh_desktop_database(&data_home.join("applications"));
    }
}

fn resolve_user_data_dir(identifier: &str) -> Option<PathBuf> {
    if identifier.is_empty()
        || identifier.contains("..")
        || identifier.contains('/')
        || identifier.contains('\\')
    {
        return None;
    }

    #[cfg(target_os = "linux")]
    {
        let base = std::env::var("XDG_DATA_HOME")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))?;
        Some(base.join(identifier))
    }
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join(identifier))
    }
    #[cfg(target_os = "macos")]
    {
        std::env::var_os("HOME")
            .map(|h| PathBuf::from(h).join("Library/Application Support").join(identifier))
    }
}

#[tauri::command]
async fn fetch_catalog(
    force_refresh: bool,
    state: State<'_, AppState>,
) -> Result<CatalogFetchResult, LauncherError> {
    let cfg = state.config.lock().unwrap().clone();
    let base_url = config::effective_catalog_base_url(&cfg);
    let allow_local = config::is_local_dev_catalog(&base_url);
    let cache_dir = state.data_dir.join("cache");

    let result = catalog::fetch_catalog(
        &state.client,
        &base_url,
        &cache_dir,
        force_refresh,
        allow_local,
        &catalog::CATALOG_PUBLIC_KEY,
    )
    .await?;

    *state.catalog.lock().unwrap() = Some(result.catalog.clone());
    Ok(result)
}

#[tauri::command]
async fn get_installed_apps(
    state: State<'_, AppState>,
) -> Result<HashMap<String, InstalledApp>, LauncherError> {
    let mut reg = state.registry.lock().unwrap();
    let removed = registry::reconcile_on_disk(&mut reg);
    if !removed.is_empty() {
        let _ = registry::save_registry(&state.data_dir, &reg);
    }
    Ok(reg.apps.clone())
}

#[tauri::command]
async fn install_or_update_app(
    app_id: String,
    on_progress: Channel<InstallProgressEvent>,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<InstalledApp, LauncherError> {
    let catalog_app = {
        let guard = state.catalog.lock().unwrap();
        let catalog = guard
            .as_ref()
            .ok_or_else(|| LauncherError::InvalidCatalog("El catálogo no está cargado".into()))?;
        catalog
            .apps
            .iter()
            .find(|a| a.id == app_id)
            .cloned()
            .ok_or_else(|| LauncherError::AppNotFound(app_id.clone()))?
    };

    let installer = current_installer();
    let platform_key = installer.platform_key();
    let artifact = catalog_app
        .artifacts
        .get(platform_key)
        .cloned()
        .ok_or_else(|| LauncherError::UnsupportedPlatform(platform_key.to_string()))?;

    // Process guard before updating an already installed app
    if let Some(existing) = state.registry.lock().unwrap().apps.get(&app_id).cloned() {
        let install_dir = PathBuf::from(&existing.install_dir);
        let exe_path = install_dir.join(&existing.executable_rel_path);
        if process_guard::is_executable_running(&install_dir, &exe_path) {
            return Err(LauncherError::AppIsRunning { app_id });
        }
    }

    let token = CancellationToken::new();
    {
        let mut tasks = state.active_tasks.lock().unwrap();
        if tasks.contains_key(&app_id) {
            return Err(LauncherError::TaskAlreadyRunning(app_id));
        }
        tasks.insert(app_id.clone(), token.clone());
    }

    let cfg = state.config.lock().unwrap().clone();
    let base_url = config::effective_catalog_base_url(&cfg);
    let allow_local = config::is_local_dev_catalog(&base_url);
    let downloads_dir = state.data_dir.join("cache/downloads");
    let apps_root = config::effective_apps_root(&state.data_dir, &cfg);
    let app_root = apps_root.join(&app_id);
    let staging_dir = app_root.join("staging");
    let icon_path = state
        .data_dir
        .join("cache/icons")
        .join(format!("{}.png", catalog_app.icon.sha256.to_lowercase()));

    let download_result = downloader::download_verified(
        &state.client,
        &artifact.url,
        &artifact.sha256,
        &downloads_dir,
        allow_local,
        token,
        |event| {
            let _ = on_progress.send(event);
        },
    )
    .await;

    let archive_path = match download_result {
        Ok(p) => p,
        Err(err) => {
            state.active_tasks.lock().unwrap().remove(&app_id);
            let _ = on_progress.send(InstallProgressEvent::Failed {
                error: err.clone(),
                can_retry_install_only: false,
            });
            return Err(err);
        }
    };

    let _ = on_progress.send(InstallProgressEvent::Extracting);

    let extract_res = installer.extract_to_staging(&archive_path, &artifact, &staging_dir);
    if let Err(err) = extract_res {
        state.active_tasks.lock().unwrap().remove(&app_id);
        let _ = on_progress.send(InstallProgressEvent::Failed {
            error: err.clone(),
            can_retry_install_only: true,
        });
        return Err(err);
    }

    let current_dir = match swap_staging_to_current(&app_root) {
        Ok(dir) => dir,
        Err(err) => {
            state.active_tasks.lock().unwrap().remove(&app_id);
            let _ = on_progress.send(InstallProgressEvent::Failed {
                error: err.clone(),
                can_retry_install_only: true,
            });
            return Err(err);
        }
    };

    let _ = on_progress.send(InstallProgressEvent::CreatingShortcuts);
    let final_exe = current_dir.join(&artifact.executable);
    let shortcut_path = installer
        .create_shortcut(
            &catalog_app,
            &final_exe,
            icon_path.exists().then_some(icon_path.as_path()),
        )
        .ok()
        .flatten()
        .map(|p| p.to_string_lossy().to_string());

    let installed = InstalledApp {
        id: app_id.clone(),
        version: catalog_app.latest_version.clone(),
        installed_at: chrono::Utc::now().to_rfc3339(),
        install_dir: current_dir.to_string_lossy().to_string(),
        executable_rel_path: artifact.executable.clone(),
        artifact_sha256: artifact.sha256.clone(),
        shortcut_path,
        user_data_identifier: catalog_app.user_data_identifier.clone(),
    };

    {
        let mut reg = state.registry.lock().unwrap();
        reg.apps.insert(app_id.clone(), installed.clone());
        registry::save_registry(&state.data_dir, &reg)?;
    }

    // Remove verified cache artifact after a fully committed installation
    let _ = std::fs::remove_file(&archive_path);
    state.active_tasks.lock().unwrap().remove(&app_id);
    tray::rebuild_tray_menu(&app_handle);

    let _ = on_progress.send(InstallProgressEvent::Completed {
        version: installed.version.clone(),
    });
    Ok(installed)
}

#[tauri::command]
async fn cancel_task(app_id: String, state: State<'_, AppState>) -> Result<(), LauncherError> {
    if let Some(token) = state.active_tasks.lock().unwrap().get(&app_id) {
        token.cancel();
    }
    Ok(())
}

#[tauri::command]
async fn uninstall_app(
    app_id: String,
    purge_user_data: bool,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), LauncherError> {
    let installed = state
        .registry
        .lock()
        .unwrap()
        .apps
        .get(&app_id)
        .cloned()
        .ok_or_else(|| LauncherError::NotInstalled(app_id.clone()))?;

    let install_dir = PathBuf::from(&installed.install_dir);
    let exe_path = install_dir.join(&installed.executable_rel_path);
    if process_guard::is_executable_running(&install_dir, &exe_path) {
        return Err(LauncherError::AppIsRunning { app_id });
    }

    let installer = current_installer();
    if let Some(shortcut) = installed.shortcut_path.as_deref() {
        let _ = installer.remove_shortcut(Path::new(shortcut));
    }
    #[cfg(target_os = "linux")]
    installer::linux::remove_residual_shortcuts(&app_id, &installed.user_data_identifier);

    if let Some(app_root) = install_dir.parent()
        && app_root.exists()
    {
        std::fs::remove_dir_all(app_root).map_err(|e| {
            LauncherError::Io(format!(
                "No se pudo eliminar '{}': {e}",
                app_root.display()
            ))
        })?;
    }

    if purge_user_data
        && let Some(user_data) = resolve_user_data_dir(&installed.user_data_identifier)
        && user_data.exists()
    {
        std::fs::remove_dir_all(&user_data).map_err(|e| {
            LauncherError::Io(format!(
                "No se pudo borrar datos de usuario '{}': {e}",
                user_data.display()
            ))
        })?;
    }

    {
        let mut reg = state.registry.lock().unwrap();
        reg.apps.remove(&app_id);
        registry::save_registry(&state.data_dir, &reg)?;
    }

    tray::rebuild_tray_menu(&app_handle);
    Ok(())
}

#[tauri::command]
async fn launch_app(app_id: String, state: State<'_, AppState>) -> Result<(), LauncherError> {
    let installed = state
        .registry
        .lock()
        .unwrap()
        .apps
        .get(&app_id)
        .cloned()
        .ok_or_else(|| LauncherError::NotInstalled(app_id.clone()))?;

    let exe_path = Path::new(&installed.install_dir).join(&installed.executable_rel_path);
    if !exe_path.exists() {
        return Err(LauncherError::NotInstalled(app_id));
    }
    current_installer().launch(&exe_path)
}

#[tauri::command]
async fn open_app_folder(
    app_id: String,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), LauncherError> {
    let installed = state
        .registry
        .lock()
        .unwrap()
        .apps
        .get(&app_id)
        .cloned()
        .ok_or_else(|| LauncherError::NotInstalled(app_id.clone()))?;

    app_handle
        .opener()
        .open_path(&installed.install_dir, None::<&str>)
        .map_err(|e| LauncherError::Io(format!("No se pudo abrir carpeta: {e}")))
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<LauncherConfig, LauncherError> {
    Ok(state.config.lock().unwrap().clone())
}

#[tauri::command]
async fn update_settings(
    mut new_config: LauncherConfig,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<LauncherConfig, LauncherError> {
    new_config.language = models::normalize_language(&new_config.language).to_string();
    config::save_config(&state.data_dir, &new_config)?;
    *state.config.lock().unwrap() = new_config.clone();
    tray::rebuild_tray_menu(&app_handle);
    Ok(new_config)
}

#[tauri::command]
async fn get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats, LauncherError> {
    let downloads_bytes = dir_size_bytes(&state.data_dir.join("cache/downloads"));
    let icons_bytes = dir_size_bytes(&state.data_dir.join("cache/icons"));
    Ok(CacheStats {
        downloads_bytes,
        icons_bytes,
        total_bytes: downloads_bytes.saturating_add(icons_bytes),
    })
}

#[tauri::command]
async fn clear_cache(state: State<'_, AppState>) -> Result<CacheStats, LauncherError> {
    let downloads = state.data_dir.join("cache/downloads");
    let icons = state.data_dir.join("cache/icons");
    if downloads.exists() {
        let _ = std::fs::remove_dir_all(&downloads);
    }
    if icons.exists() {
        let _ = std::fs::remove_dir_all(&icons);
    }
    let _ = std::fs::create_dir_all(&downloads);
    let _ = std::fs::create_dir_all(&icons);
    get_cache_stats(state).await
}

#[tauri::command]
async fn get_platform_info(
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<PlatformInfo, LauncherError> {
    let cfg = state.config.lock().unwrap().clone();
    let default_install_dir = state.data_dir.join("apps");
    let effective_install_dir = config::effective_apps_root(&state.data_dir, &cfg);
    Ok(PlatformInfo {
        platform_key: current_platform_key(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        launcher_version: app_handle.package_info().version.to_string(),
        default_install_dir: default_install_dir.to_string_lossy().to_string(),
        effective_install_dir: effective_install_dir.to_string_lossy().to_string(),
        effective_catalog_url: config::effective_catalog_base_url(&cfg),
    })
}

#[tauri::command]
async fn check_launcher_update(
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<LauncherUpdateInfo, LauncherError> {
    if !is_updater_configured(app_handle.config()) {
        return Err(LauncherError::UpdaterUnavailable(
            "Configura plugins.updater.pubkey en src-tauri/tauri.conf.json (pnpm tauri signer generate)"
                .into(),
        ));
    }

    let current_version = app_handle.package_info().version.to_string();
    let updater = app_handle
        .updater()
        .map_err(|e| LauncherError::UpdaterUnavailable(e.to_string()))?;

    let update = updater
        .check()
        .await
        .map_err(|e| LauncherError::UpdaterUnavailable(e.to_string()))?;

    Ok(match update {
        Some(u) => {
            *state.pending_launcher_update.lock().unwrap() = Some(u.clone());
            LauncherUpdateInfo {
                available: true,
                current_version,
                latest_version: Some(u.version),
                notes: u.body,
                pub_date: u.date.map(|d| d.to_string()),
            }
        }
        None => {
            *state.pending_launcher_update.lock().unwrap() = None;
            LauncherUpdateInfo {
                available: false,
                current_version,
                latest_version: None,
                notes: None,
                pub_date: None,
            }
        }
    })
}

#[tauri::command]
async fn install_launcher_update(
    on_progress: Channel<LauncherUpdateProgressEvent>,
    app_handle: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), LauncherError> {
    if !is_updater_configured(app_handle.config()) {
        return Err(LauncherError::UpdaterUnavailable(
            "Configura plugins.updater.pubkey en src-tauri/tauri.conf.json (pnpm tauri signer generate)"
                .into(),
        ));
    }

    let cached_update = state.pending_launcher_update.lock().unwrap().clone();
    let update = match cached_update {
        Some(u) => u,
        None => {
            let updater = app_handle
                .updater()
                .map_err(|e| LauncherError::UpdaterUnavailable(e.to_string()))?;
            updater
                .check()
                .await
                .map_err(|e| LauncherError::UpdaterUnavailable(e.to_string()))?
                .ok_or_else(|| {
                    LauncherError::UpdaterUnavailable(
                        "No hay ninguna actualización disponible".into(),
                    )
                })?
        }
    };

    let mut received: u64 = 0;
    let mut last_emit: Option<Instant> = None;
    let progress_chunk = on_progress.clone();
    let progress_finish = on_progress.clone();

    update
        .download_and_install(
            move |chunk_len, content_length| {
                received = received.saturating_add(chunk_len as u64);
                let now = Instant::now();
                let is_complete = content_length.is_some_and(|t| received >= t);
                let should_emit = is_complete
                    || last_emit
                        .is_none_or(|prev| now.duration_since(prev) >= Duration::from_millis(100));
                if should_emit {
                    last_emit = Some(now);
                    let _ = progress_chunk.send(LauncherUpdateProgressEvent::Downloading {
                        received,
                        total: content_length,
                    });
                }
            },
            move || {
                let _ = progress_finish.send(LauncherUpdateProgressEvent::Installing);
            },
        )
        .await
        .map_err(|e| LauncherError::UpdaterUnavailable(e.to_string()))?;

    *state.pending_launcher_update.lock().unwrap() = None;
    let _ = on_progress.send(LauncherUpdateProgressEvent::Completed);
    Ok(())
}

#[tauri::command]
fn restart_launcher(app_handle: AppHandle) {
    app_handle.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_log::Builder::default().build())
        .setup(|app| {
            if is_updater_configured(app.config()) {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }

            #[cfg(target_os = "linux")]
            ensure_linux_desktop_entry();

            let data_dir = app
                .path()
                .app_data_dir()
                .expect("No se pudo resolver app_data_dir");
            let _ = std::fs::create_dir_all(data_dir.join("cache/icons"));
            let _ = std::fs::create_dir_all(data_dir.join("cache/downloads"));
            let _ = std::fs::create_dir_all(data_dir.join("apps"));

            let cfg = config::load_config(&data_dir);
            let mut reg = registry::load_registry(&data_dir);
            let removed = registry::reconcile_on_disk(&mut reg);
            #[cfg(target_os = "linux")]
            let migrated = installer::linux::migrate_legacy_shortcuts(&mut reg);
            #[cfg(not(target_os = "linux"))]
            let migrated = false;
            if !removed.is_empty() || migrated {
                let _ = registry::save_registry(&data_dir, &reg);
            }

            let client = reqwest::Client::builder()
                .user_agent(concat!(
                    "KeoH-Game-Suite-Launcher/",
                    env!("CARGO_PKG_VERSION")
                ))
                .timeout(Duration::from_secs(120))
                .build()
                .expect("No se pudo construir cliente HTTP");

            app.manage(AppState {
                data_dir,
                client,
                catalog: Mutex::new(None),
                registry: Mutex::new(reg),
                config: Mutex::new(cfg),
                active_tasks: Mutex::new(HashMap::new()),
                pending_launcher_update: Mutex::new(None),
            });

            let _ = tray::setup_tray(app.handle());

            if std::env::args().any(|a| a == "--minimized")
                && let Some(window) = app.get_webview_window("main")
            {
                let _ = window.hide();
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let minimize = window
                    .app_handle()
                    .state::<AppState>()
                    .config
                    .lock()
                    .unwrap()
                    .minimize_to_tray;
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            fetch_catalog,
            get_installed_apps,
            install_or_update_app,
            cancel_task,
            uninstall_app,
            launch_app,
            open_app_folder,
            get_settings,
            update_settings,
            get_cache_stats,
            clear_cache,
            get_platform_info,
            check_launcher_update,
            install_launcher_update,
            restart_launcher,
        ])
        .run(tauri::generate_context!())
        .expect("error while running KeoH Game Suite Launcher");
}

#[cfg(test)]
mod tests {
    use super::has_updater_pubkey;
    use serde_json::json;
    use std::collections::HashMap;

    #[test]
    fn has_updater_pubkey_requires_non_empty_pubkey() {
        let mut plugins = HashMap::new();
        assert!(!has_updater_pubkey(&plugins));

        plugins.insert("updater".to_string(), json!({ "endpoints": [] }));
        assert!(!has_updater_pubkey(&plugins));

        plugins.insert("updater".to_string(), json!({ "pubkey": "" }));
        assert!(!has_updater_pubkey(&plugins));

        plugins.insert("updater".to_string(), json!({ "pubkey": "   " }));
        assert!(!has_updater_pubkey(&plugins));

        plugins.insert("updater".to_string(), json!({ "pubkey": "dW50cnVzdGVk" }));
        assert!(has_updater_pubkey(&plugins));
    }

    #[cfg(target_os = "linux")]
    mod linux_desktop_entry {
        use super::super::{
            APP_ID, ensure_linux_desktop_entry_with, system_application_dirs,
        };
        use std::path::{Path, PathBuf};

        #[test]
        fn system_application_dirs_defaults_and_excludes_data_home() {
            assert_eq!(
                system_application_dirs(None, None),
                vec![
                    PathBuf::from("/usr/local/share/applications"),
                    PathBuf::from("/usr/share/applications"),
                ]
            );
            assert_eq!(
                system_application_dirs(
                    Some("/home/user/.local/share:/usr/share: :/opt/share"),
                    Some(Path::new("/home/user/.local/share"))
                ),
                vec![
                    PathBuf::from("/usr/share/applications"),
                    PathBuf::from("/opt/share/applications"),
                ]
            );
        }

        #[test]
        fn skips_and_removes_user_entry_when_system_package_entry_exists() {
            let dir = tempfile::tempdir().unwrap();
            let sys_apps = dir.path().join("sys/applications");
            let data_home = dir.path().join("data");
            let user_apps = data_home.join("applications");
            std::fs::create_dir_all(&sys_apps).unwrap();
            std::fs::create_dir_all(&user_apps).unwrap();

            std::fs::write(sys_apps.join("KeoH Game Suite.desktop"), b"system").unwrap();
            let stale_user_desktop = user_apps.join(format!("{APP_ID}.desktop"));
            std::fs::write(&stale_user_desktop, b"stale").unwrap();

            let changed = ensure_linux_desktop_entry_with(
                &[sys_apps],
                Some(data_home.clone()),
                Some(PathBuf::from("/usr/bin/keoh-game-suite-launcher")),
            );
            assert!(changed);
            assert!(!stale_user_desktop.exists());
            assert!(!data_home.join("icons").exists());
        }

        #[test]
        fn skips_creation_when_system_app_id_entry_exists() {
            let dir = tempfile::tempdir().unwrap();
            let sys_apps = dir.path().join("sys/applications");
            let data_home = dir.path().join("data");
            std::fs::create_dir_all(&sys_apps).unwrap();
            std::fs::write(sys_apps.join(format!("{APP_ID}.desktop")), b"system").unwrap();

            let changed = ensure_linux_desktop_entry_with(
                &[sys_apps],
                Some(data_home.clone()),
                Some(PathBuf::from("/usr/bin/keoh-game-suite-launcher")),
            );
            assert!(!changed);
            assert!(!data_home.join("applications").exists());
        }

        #[test]
        fn creates_user_entry_and_icon_when_no_system_entry_exists() {
            let dir = tempfile::tempdir().unwrap();
            let sys_apps = dir.path().join("sys/applications");
            let data_home = dir.path().join("data");
            std::fs::create_dir_all(&sys_apps).unwrap();

            let exe = PathBuf::from("/tmp/KeoH.AppImage");
            let changed = ensure_linux_desktop_entry_with(
                &[sys_apps.clone()],
                Some(data_home.clone()),
                Some(exe.clone()),
            );
            assert!(changed);
            let desktop_path = data_home.join("applications").join(format!("{APP_ID}.desktop"));
            let icon_path = data_home
                .join("icons/hicolor/512x512/apps")
                .join(format!("{APP_ID}.png"));
            assert!(desktop_path.exists());
            assert!(icon_path.exists());
            assert!(
                std::fs::read_to_string(&desktop_path)
                    .unwrap()
                    .contains(&format!("Exec=\"{}\"", exe.display()))
            );

            // Second call with identical contents makes no changes.
            assert!(!ensure_linux_desktop_entry_with(
                &[sys_apps],
                Some(data_home),
                Some(exe),
            ));
        }
    }
}
