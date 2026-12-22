use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FundingLink {
    pub provider: String,
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IconMeta {
    pub url: String,
    pub sha256: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactFormat {
    Appimage,
    Zip,
    TarGz,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ArtifactMeta {
    pub format: ArtifactFormat,
    pub url: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub executable: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CatalogApp {
    pub id: String,
    pub name: String,
    pub tagline: String,
    pub description: String,
    pub category: String,
    pub latest_version: String,
    pub min_launcher_version: String,
    pub changelog_url: String,
    pub user_data_identifier: String,
    pub icon: IconMeta,
    #[serde(default)]
    pub funding: Vec<FundingLink>,
    pub artifacts: HashMap<String, ArtifactMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Catalog {
    pub schema_version: u32,
    pub generated_at: String,
    #[serde(default)]
    pub funding: Vec<FundingLink>,
    pub apps: Vec<CatalogApp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogFetchResult {
    pub catalog: Catalog,
    pub from_cache: bool,
    pub offline: bool,
    pub cached_icons: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InstalledApp {
    pub id: String,
    pub version: String,
    pub installed_at: String,
    pub install_dir: String,
    pub executable_rel_path: String,
    pub artifact_sha256: String,
    pub shortcut_path: Option<String>,
    pub user_data_identifier: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledRegistry {
    pub schema_version: u32,
    pub apps: HashMap<String, InstalledApp>,
}

impl Default for InstalledRegistry {
    fn default() -> Self {
        Self {
            schema_version: 1,
            apps: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LauncherConfig {
    pub custom_install_dir: Option<String>,
    pub minimize_to_tray: bool,
    pub autostart: bool,
    pub catalog_url_override: Option<String>,
    pub language: String,
}

impl Default for LauncherConfig {
    fn default() -> Self {
        Self {
            custom_install_dir: None,
            minimize_to_tray: true,
            autostart: false,
            catalog_url_override: None,
            language: "es".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum InstallProgressEvent {
    Downloading {
        received: u64,
        total: u64,
        bytes_per_sec: u64,
    },
    Verifying,
    Extracting,
    CreatingShortcuts,
    Completed {
        version: String,
    },
    Failed {
        error: crate::error::LauncherError,
        can_retry_install_only: bool,
    },
}

#[derive(Debug, Clone, Serialize)]
pub struct CacheStats {
    pub downloads_bytes: u64,
    pub icons_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlatformInfo {
    pub platform_key: String,
    pub os: String,
    pub arch: String,
    pub launcher_version: String,
    pub default_install_dir: String,
    pub effective_install_dir: String,
    pub effective_catalog_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LauncherUpdateInfo {
    pub available: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum LauncherUpdateProgressEvent {
    Downloading {
        received: u64,
        total: Option<u64>,
    },
    Installing,
    Completed,
}
