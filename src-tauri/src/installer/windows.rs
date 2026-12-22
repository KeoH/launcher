use super::{PlatformInstaller, extract_zip_safe};
use crate::error::LauncherError;
use crate::models::{ArtifactFormat, ArtifactMeta, CatalogApp};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub struct WindowsInstaller;

impl PlatformInstaller for WindowsInstaller {
    fn platform_key(&self) -> &'static str {
        match std::env::consts::ARCH {
            "aarch64" => "windows-aarch64",
            _ => "windows-x86_64",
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
            ArtifactFormat::Zip => extract_zip_safe(archive_path, staging_dir)?,
            _ => {
                return Err(LauncherError::UnsupportedPlatform(
                    "Solo formato .zip soportado en Windows".into(),
                ));
            }
        }
        let exe_path = staging_dir.join(&artifact.executable);
        if !exe_path.exists() {
            return Err(LauncherError::Io(format!(
                "No se encontró '{}' tras extraer",
                artifact.executable
            )));
        }
        Ok(exe_path)
    }

    fn create_shortcut(
        &self,
        app: &CatalogApp,
        executable_path: &Path,
        _icon_path: Option<&Path>,
    ) -> Result<Option<PathBuf>, LauncherError> {
        let Some(appdata) = std::env::var_os("APPDATA") else {
            return Ok(None);
        };
        let menu_dir = PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("KeoH Game Suite");
        std::fs::create_dir_all(&menu_dir)
            .map_err(|e| LauncherError::Io(format!("No se pudo crear carpeta de accesos: {e}")))?;

        let lnk_path = menu_dir.join(format!("{}.lnk", app.name));
        let sl = mslnk::ShellLink::new(executable_path)
            .map_err(|e| LauncherError::Io(format!("Error creando acceso directo .lnk: {e}")))?;
        sl.create_lnk(&lnk_path)
            .map_err(|e| LauncherError::Io(format!("Error guardando acceso directo .lnk: {e}")))?;
        Ok(Some(lnk_path))
    }

    fn remove_shortcut(&self, shortcut_path: &Path) -> Result<(), LauncherError> {
        if shortcut_path.exists() {
            std::fs::remove_file(shortcut_path).map_err(|e| {
                LauncherError::Io(format!("No se pudo eliminar acceso directo: {e}"))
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
            .map_err(|e| LauncherError::Io(format!("No se pudo lanzar: {e}")))?;
        Ok(())
    }
}
