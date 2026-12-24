use crate::error::LauncherError;
use crate::fs_utils::atomic_write;
use crate::models::{LauncherConfig, normalize_language};
use std::path::{Path, PathBuf};

pub const DEFAULT_CATALOG_BASE_URL: &str = "https://keoh.github.io/suite-catalog";

pub fn config_path(data_dir: &Path) -> PathBuf {
    data_dir.join("config.json")
}

pub fn load_config(data_dir: &Path) -> LauncherConfig {
    let path = config_path(data_dir);
    let Ok(raw) = std::fs::read_to_string(path) else {
        return LauncherConfig::default();
    };
    let mut cfg: LauncherConfig = serde_json::from_str(&raw).unwrap_or_default();
    cfg.language = normalize_language(&cfg.language).to_string();
    cfg
}

pub fn save_config(data_dir: &Path, config: &LauncherConfig) -> Result<(), LauncherError> {
    let raw = serde_json::to_vec_pretty(config)
        .map_err(|e| LauncherError::Io(format!("No se pudo serializar config.json: {e}")))?;
    atomic_write(&config_path(data_dir), &raw)
}

pub fn effective_catalog_base_url(config: &LauncherConfig) -> String {
    if let Some(override_url) = config.catalog_url_override.as_deref() {
        let trimmed = override_url.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    if let Ok(env_url) = std::env::var("KEOH_CATALOG_URL") {
        let trimmed = env_url.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    DEFAULT_CATALOG_BASE_URL.to_string()
}

pub fn is_local_dev_catalog(base_url: &str) -> bool {
    base_url.starts_with("http://127.0.0.1") || base_url.starts_with("http://localhost")
}

pub fn effective_apps_root(data_dir: &Path, config: &LauncherConfig) -> PathBuf {
    if let Some(custom) = config.custom_install_dir.as_deref() {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    data_dir.join("apps")
}
