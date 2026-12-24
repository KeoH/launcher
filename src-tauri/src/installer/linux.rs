use super::{PlatformInstaller, extract_tar_gz_safe};
use crate::error::LauncherError;
use crate::fs_utils::atomic_write;
use crate::models::{ArtifactFormat, ArtifactMeta, CatalogApp};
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
        std::fs::create_dir_all(&apps_dir)
            .map_err(|e| LauncherError::Io(format!("No se pudo crear dir .desktop: {e}")))?;

        let desktop_path = apps_dir.join(format!("keoh-gamesuite-{}.desktop", app.id));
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

        atomic_write(&desktop_path, content.as_bytes())?;
        let _ = Command::new("update-desktop-database")
            .arg(&apps_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();

        Ok(Some(desktop_path))
    }

    fn remove_shortcut(&self, shortcut_path: &Path) -> Result<(), LauncherError> {
        if shortcut_path.exists() {
            std::fs::remove_file(shortcut_path).map_err(|e| {
                LauncherError::Io(format!("No se pudo borrar acceso directo: {e}"))
            })?;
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
