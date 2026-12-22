use super::{PlatformInstaller, extract_tar_gz_safe};
use crate::error::LauncherError;
use crate::models::{ArtifactFormat, ArtifactMeta, CatalogApp};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub struct MacosInstaller;

impl PlatformInstaller for MacosInstaller {
    fn platform_key(&self) -> &'static str {
        match std::env::consts::ARCH {
            "x86_64" => "macos-x86_64",
            _ => "macos-aarch64",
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
        match artifact.format {
            ArtifactFormat::TarGz => extract_tar_gz_safe(archive_path, staging_dir)?,
            _ => {
                return Err(LauncherError::UnsupportedPlatform(
                    "Solo formato .tar.gz soportado en macOS".into(),
                ));
            }
        }
        let app_path = staging_dir.join(&artifact.executable);
        if !app_path.exists() {
            return Err(LauncherError::Io(format!(
                "No se encontró '{}' tras extraer",
                artifact.executable
            )));
        }
        Ok(app_path)
    }

    fn create_shortcut(
        &self,
        _app: &CatalogApp,
        _executable_path: &Path,
        _icon_path: Option<&Path>,
    ) -> Result<Option<PathBuf>, LauncherError> {
        Ok(None)
    }

    fn remove_shortcut(&self, _shortcut_path: &Path) -> Result<(), LauncherError> {
        Ok(())
    }

    fn launch(&self, executable_path: &Path) -> Result<(), LauncherError> {
        Command::new("open")
            .arg("-a")
            .arg(executable_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| LauncherError::Io(format!("No se pudo lanzar app macOS: {e}")))?;
        Ok(())
    }
}
