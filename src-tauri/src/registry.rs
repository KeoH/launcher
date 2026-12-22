use crate::error::LauncherError;
use crate::fs_utils::atomic_write;
use crate::models::InstalledRegistry;
use std::path::{Path, PathBuf};

pub fn registry_path(data_dir: &Path) -> PathBuf {
    data_dir.join("installed.json")
}

pub fn load_registry(data_dir: &Path) -> InstalledRegistry {
    let path = registry_path(data_dir);
    let Ok(raw) = std::fs::read_to_string(path) else {
        return InstalledRegistry::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_registry(data_dir: &Path, registry: &InstalledRegistry) -> Result<(), LauncherError> {
    let raw = serde_json::to_vec_pretty(registry)
        .map_err(|e| LauncherError::Io(format!("No se pudo serializar installed.json: {e}")))?;
    atomic_write(&registry_path(data_dir), &raw)
}

/// Verifies every registered app still exists on disk and removes entries deleted manually.
pub fn reconcile_on_disk(registry: &mut InstalledRegistry) -> Vec<String> {
    let mut removed = Vec::new();
    registry.apps.retain(|id, app| {
        let exe_path = Path::new(&app.install_dir).join(&app.executable_rel_path);
        let exists = exe_path.exists();
        if !exists {
            removed.push(id.clone());
        }
        exists
    });
    removed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::InstalledApp;

    #[test]
    fn atomic_save_and_reconcile_removes_missing_apps() {
        let dir = tempfile::tempdir().unwrap();
        let existing_dir = dir.path().join("apps/present/current");
        std::fs::create_dir_all(&existing_dir).unwrap();
        std::fs::write(existing_dir.join("App.AppImage"), b"bin").unwrap();

        let mut reg = InstalledRegistry::default();
        reg.apps.insert(
            "present".into(),
            InstalledApp {
                id: "present".into(),
                version: "1.0.0".into(),
                installed_at: "2026-12-22T00:00:00Z".into(),
                install_dir: existing_dir.to_string_lossy().to_string(),
                executable_rel_path: "App.AppImage".into(),
                artifact_sha256: "a".repeat(64),
                shortcut_path: None,
                user_data_identifier: "dev.fmanzano.present".into(),
            },
        );
        reg.apps.insert(
            "deleted".into(),
            InstalledApp {
                id: "deleted".into(),
                version: "1.0.0".into(),
                installed_at: "2026-12-22T00:00:00Z".into(),
                install_dir: dir.path().join("apps/deleted/current").to_string_lossy().to_string(),
                executable_rel_path: "Missing.AppImage".into(),
                artifact_sha256: "b".repeat(64),
                shortcut_path: None,
                user_data_identifier: "dev.fmanzano.deleted".into(),
            },
        );

        save_registry(dir.path(), &reg).unwrap();
        let mut loaded = load_registry(dir.path());
        let removed = reconcile_on_disk(&mut loaded);

        assert_eq!(removed, vec!["deleted".to_string()]);
        assert!(loaded.apps.contains_key("present"));
        assert!(!loaded.apps.contains_key("deleted"));
    }
}
