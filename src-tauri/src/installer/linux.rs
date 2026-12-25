use super::{PlatformInstaller, extract_tar_gz_safe};
use crate::error::LauncherError;
use crate::fs_utils::atomic_write;
use crate::models::{ArtifactFormat, ArtifactMeta, CatalogApp, InstalledRegistry};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub struct LinuxInstaller;

fn xdg_data_home() -> Option<PathBuf> {
    if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        let trimmed = xdg.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share"))
}

fn legacy_desktop_file_stem(app_id: &str) -> String {
    format!("keoh-gamesuite-{app_id}")
}

pub(crate) fn desktop_file_stem(app_id: &str, user_data_identifier: &str) -> String {
    let trimmed = user_data_identifier.trim();
    let stem = trimmed.strip_suffix(".desktop").unwrap_or(trimmed);
    let is_safe = !stem.is_empty()
        && !stem.starts_with('.')
        && !stem.contains('/')
        && !stem.contains('\\')
        && !stem.contains('\0')
        && !stem.contains("..")
        && !stem.chars().any(char::is_whitespace);

    if is_safe {
        stem.to_string()
    } else {
        legacy_desktop_file_stem(app_id)
    }
}

pub(crate) fn refresh_desktop_database(apps_dir: &Path) {
    let _ = Command::new("update-desktop-database")
        .arg(apps_dir)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn create_shortcut_in(
    apps_dir: &Path,
    app: &CatalogApp,
    executable_path: &Path,
    icon_path: Option<&Path>,
) -> Result<PathBuf, LauncherError> {
    std::fs::create_dir_all(apps_dir)
        .map_err(|e| LauncherError::Io(format!("No se pudo crear dir .desktop: {e}")))?;

    let canonical_stem = desktop_file_stem(&app.id, &app.user_data_identifier);
    let canonical_path = apps_dir.join(format!("{canonical_stem}.desktop"));
    let exe_escaped = executable_path.to_string_lossy().replace('"', "\\\"");
    let icon_line = icon_path
        .map(|p| format!("Icon={}\n", p.to_string_lossy()))
        .unwrap_or_default();
    let comment_es_line = app
        .i18n
        .get("es")
        .and_then(|l| l.tagline.as_deref())
        .filter(|s| !s.is_empty())
        .map(|tagline| format!("Comment[es]={tagline}\n"))
        .unwrap_or_default();

    let content = format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name={}\n\
         Comment={}\n\
         {}\
         Exec=\"{}\"\n\
         {}\
         Terminal=false\n\
         Categories=Game;Graphics;Development;\n\
         StartupWMClass={}\n",
        app.name, app.tagline, comment_es_line, exe_escaped, icon_line, app.user_data_identifier
    );

    atomic_write(&canonical_path, content.as_bytes())?;

    let legacy_path = apps_dir.join(format!("{}.desktop", legacy_desktop_file_stem(&app.id)));
    if legacy_path != canonical_path && legacy_path.exists() {
        let _ = std::fs::remove_file(&legacy_path);
    }

    Ok(canonical_path)
}

fn remove_residual_shortcuts_in(
    apps_dir: &Path,
    app_id: &str,
    user_data_identifier: &str,
) -> bool {
    let mut removed = false;
    let canonical_path = apps_dir.join(format!(
        "{}.desktop",
        desktop_file_stem(app_id, user_data_identifier)
    ));
    let legacy_path = apps_dir.join(format!("{}.desktop", legacy_desktop_file_stem(app_id)));

    for path in [canonical_path, legacy_path] {
        if path.exists() && std::fs::remove_file(&path).is_ok() {
            removed = true;
        }
    }

    removed
}

pub(crate) fn remove_residual_shortcuts(app_id: &str, user_data_identifier: &str) {
    let Some(data_home) = xdg_data_home() else {
        return;
    };
    let apps_dir = data_home.join("applications");
    if remove_residual_shortcuts_in(&apps_dir, app_id, user_data_identifier) {
        refresh_desktop_database(&apps_dir);
    }
}

fn migrate_legacy_shortcuts_in(apps_dir: &Path, registry: &mut InstalledRegistry) -> bool {
    let mut changed = false;

    for (app_id, installed) in registry.apps.iter_mut() {
        let canonical_stem = desktop_file_stem(app_id, &installed.user_data_identifier);
        let legacy_stem = legacy_desktop_file_stem(app_id);
        if canonical_stem == legacy_stem {
            continue;
        }

        let canonical_path = apps_dir.join(format!("{canonical_stem}.desktop"));
        let legacy_path = apps_dir.join(format!("{legacy_stem}.desktop"));

        if legacy_path.exists() {
            if let Ok(bytes) = std::fs::read(&legacy_path)
                && atomic_write(&canonical_path, &bytes).is_ok()
            {
                let _ = std::fs::remove_file(&legacy_path);
                installed.shortcut_path = Some(canonical_path.to_string_lossy().to_string());
                changed = true;
            }
        } else if installed.shortcut_path.as_deref()
            == Some(legacy_path.to_string_lossy().as_ref())
            && canonical_path.exists()
        {
            installed.shortcut_path = Some(canonical_path.to_string_lossy().to_string());
            changed = true;
        }
    }

    changed
}

pub(crate) fn migrate_legacy_shortcuts(registry: &mut InstalledRegistry) -> bool {
    let Some(data_home) = xdg_data_home() else {
        return false;
    };
    let apps_dir = data_home.join("applications");
    let changed = migrate_legacy_shortcuts_in(&apps_dir, registry);
    if changed {
        refresh_desktop_database(&apps_dir);
    }
    changed
}

impl PlatformInstaller for LinuxInstaller {
    fn platform_key(&self) -> &'static str {
        match std::env::consts::ARCH {
            "aarch64" => "linux-aarch64",
            _ => "linux-x86_64",
        }
    }

    fn extract_to_staging(
        &self,
        archive_path: &Path,
        artifact: &ArtifactMeta,
        staging_dir: &Path,
    ) -> Result<PathBuf, LauncherError> {
        if staging_dir.exists() {
            std::fs::remove_dir_all(staging_dir)
                .map_err(|e| LauncherError::Io(format!("No se pudo limpiar staging: {e}")))?;
        }
        std::fs::create_dir_all(staging_dir)
            .map_err(|e| LauncherError::Io(format!("No se pudo crear staging: {e}")))?;

        let exe_path = staging_dir.join(&artifact.executable);

        match artifact.format {
            ArtifactFormat::Appimage => {
                std::fs::copy(archive_path, &exe_path).map_err(|e| {
                    LauncherError::Io(format!("No se pudo copiar AppImage a staging: {e}"))
                })?;
            }
            ArtifactFormat::TarGz => {
                extract_tar_gz_safe(archive_path, staging_dir)?;
            }
            ArtifactFormat::Zip => {
                return Err(LauncherError::UnsupportedPlatform(
                    "Formato .zip no soportado en Linux".into(),
                ));
            }
        }

        if !exe_path.exists() {
            return Err(LauncherError::Io(format!(
                "No se encontró el ejecutable esperado '{}' tras extraer",
                artifact.executable
            )));
        }

        std::fs::set_permissions(&exe_path, std::fs::Permissions::from_mode(0o755))
            .map_err(|e| LauncherError::Io(format!("No se pudo aplicar chmod +x: {e}")))?;

        Ok(exe_path)
    }

    fn create_shortcut(
        &self,
        app: &CatalogApp,
        executable_path: &Path,
        icon_path: Option<&Path>,
    ) -> Result<Option<PathBuf>, LauncherError> {
        let Some(data_home) = xdg_data_home() else {
            return Ok(None);
        };
        let apps_dir = data_home.join("applications");
        let desktop_path = create_shortcut_in(&apps_dir, app, executable_path, icon_path)?;
        refresh_desktop_database(&apps_dir);

        Ok(Some(desktop_path))
    }

    fn remove_shortcut(&self, shortcut_path: &Path) -> Result<(), LauncherError> {
        if shortcut_path.exists() {
            std::fs::remove_file(shortcut_path).map_err(|e| {
                LauncherError::Io(format!("No se pudo borrar acceso directo: {e}"))
            })?;
            if let Some(parent) = shortcut_path.parent() {
                refresh_desktop_database(parent);
            }
        }
        Ok(())
    }

    fn launch(&self, executable_path: &Path) -> Result<(), LauncherError> {
        Command::new(executable_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| {
                LauncherError::Io(format!(
                    "No se pudo lanzar '{}': {e}",
                    executable_path.display()
                ))
            })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{IconMeta, InstalledApp};
    use std::collections::HashMap;

    fn sample_app(id: &str, user_data_identifier: &str) -> CatalogApp {
        CatalogApp {
            id: id.into(),
            name: "Animatron".into(),
            tagline: "2D skeletal animation editor".into(),
            description: String::new(),
            category: "Animation".into(),
            i18n: HashMap::new(),
            latest_version: "0.1.0".into(),
            min_launcher_version: "0.1.0".into(),
            changelog_url: String::new(),
            user_data_identifier: user_data_identifier.into(),
            icon: IconMeta {
                url: String::new(),
                sha256: String::new(),
            },
            funding: Vec::new(),
            artifacts: HashMap::new(),
        }
    }

    #[test]
    fn desktop_file_stem_uses_safe_user_data_identifier_or_falls_back() {
        assert_eq!(
            desktop_file_stem("animatron", "dev.animatron.editor"),
            "dev.animatron.editor"
        );
        assert_eq!(desktop_file_stem("celari", "celari"), "celari");
        assert_eq!(desktop_file_stem("divyr", "divyr-studio"), "divyr-studio");
        assert_eq!(
            desktop_file_stem("spritarium", "com.spritarium.studio.desktop"),
            "com.spritarium.studio"
        );

        for invalid in ["", "   ", "../bad", "a/b", r"a\b", ".hidden", "a b", "a\0b"] {
            assert_eq!(
                desktop_file_stem("demo", invalid),
                "keoh-gamesuite-demo",
                "expected fallback for {invalid:?}"
            );
        }
    }

    #[test]
    fn create_shortcut_in_writes_canonical_file_and_removes_legacy() {
        let dir = tempfile::tempdir().unwrap();
        let apps_dir = dir.path().join("applications");
        std::fs::create_dir_all(&apps_dir).unwrap();

        let legacy_path = apps_dir.join("keoh-gamesuite-animatron.desktop");
        std::fs::write(&legacy_path, b"old").unwrap();

        let app = sample_app("animatron", "dev.animatron.editor");
        let exe = dir.path().join("Animatron.AppImage");
        let created = create_shortcut_in(&apps_dir, &app, &exe, None).unwrap();

        assert_eq!(created, apps_dir.join("dev.animatron.editor.desktop"));
        assert!(created.exists());
        assert!(!legacy_path.exists());
        let content = std::fs::read_to_string(&created).unwrap();
        assert!(content.contains("StartupWMClass=dev.animatron.editor"));
        assert!(content.contains(&format!("Exec=\"{}\"", exe.display())));
    }

    #[test]
    fn migrate_legacy_shortcuts_in_replaces_existing_canonical_and_updates_registry() {
        let dir = tempfile::tempdir().unwrap();
        let apps_dir = dir.path().join("applications");
        std::fs::create_dir_all(&apps_dir).unwrap();

        let legacy_path = apps_dir.join("keoh-gamesuite-animatron.desktop");
        let canonical_path = apps_dir.join("dev.animatron.editor.desktop");
        let legacy_content = "[Desktop Entry]\nName=Animatron\nExec=/new/path\n";
        std::fs::write(&legacy_path, legacy_content).unwrap();
        std::fs::write(&canonical_path, "[Desktop Entry]\nName=Animatron\nExec=/old/path\n")
            .unwrap();

        let mut registry = InstalledRegistry::default();
        registry.apps.insert(
            "animatron".into(),
            InstalledApp {
                id: "animatron".into(),
                version: "0.1.1".into(),
                installed_at: "2026-12-24T00:00:00Z".into(),
                install_dir: "/apps/animatron/current".into(),
                executable_rel_path: "Animatron.AppImage".into(),
                artifact_sha256: "a".repeat(64),
                shortcut_path: Some(legacy_path.to_string_lossy().to_string()),
                user_data_identifier: "dev.animatron.editor".into(),
            },
        );

        let changed = migrate_legacy_shortcuts_in(&apps_dir, &mut registry);
        assert!(changed);
        assert!(!legacy_path.exists());
        assert_eq!(std::fs::read_to_string(&canonical_path).unwrap(), legacy_content);
        assert_eq!(
            registry.apps["animatron"].shortcut_path.as_deref(),
            Some(canonical_path.to_string_lossy().as_ref())
        );
    }

    #[test]
    fn remove_residual_shortcuts_in_deletes_canonical_and_legacy() {
        let dir = tempfile::tempdir().unwrap();
        let apps_dir = dir.path().join("applications");
        std::fs::create_dir_all(&apps_dir).unwrap();

        let canonical_path = apps_dir.join("dev.animatron.editor.desktop");
        let legacy_path = apps_dir.join("keoh-gamesuite-animatron.desktop");
        std::fs::write(&canonical_path, b"canonical").unwrap();
        std::fs::write(&legacy_path, b"legacy").unwrap();

        assert!(remove_residual_shortcuts_in(
            &apps_dir,
            "animatron",
            "dev.animatron.editor"
        ));
        assert!(!canonical_path.exists());
        assert!(!legacy_path.exists());
        assert!(!remove_residual_shortcuts_in(
            &apps_dir,
            "animatron",
            "dev.animatron.editor"
        ));
    }
}
