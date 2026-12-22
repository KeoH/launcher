use crate::error::LauncherError;
use crate::fs_utils::rename_with_retry;
use crate::models::{ArtifactMeta, CatalogApp};
use flate2::read::GzDecoder;
use std::path::{Component, Path, PathBuf};
use tar::Archive;

#[cfg(target_os = "linux")]
pub mod linux;
#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "windows")]
pub mod windows;

pub trait PlatformInstaller: Send + Sync {
    fn platform_key(&self) -> &'static str;

    fn extract_to_staging(
        &self,
        archive_path: &Path,
        artifact: &ArtifactMeta,
        staging_dir: &Path,
    ) -> Result<PathBuf, LauncherError>;

    fn create_shortcut(
        &self,
        app: &CatalogApp,
        executable_path: &Path,
        icon_path: Option<&Path>,
    ) -> Result<Option<PathBuf>, LauncherError>;

    fn remove_shortcut(&self, shortcut_path: &Path) -> Result<(), LauncherError>;

    fn launch(&self, executable_path: &Path) -> Result<(), LauncherError>;
}

pub fn current_installer() -> Box<dyn PlatformInstaller> {
    #[cfg(target_os = "linux")]
    {
        Box::new(linux::LinuxInstaller)
    }
    #[cfg(target_os = "windows")]
    {
        Box::new(windows::WindowsInstaller)
    }
    #[cfg(target_os = "macos")]
    {
        Box::new(macos::MacosInstaller)
    }
}

pub fn current_platform_key() -> String {
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;
    format!("{os}-{arch}")
}

/// Validates that an archive entry path stays strictly within `dest_dir` (blocks Zip/Tar Slip).
pub fn safe_join(dest_dir: &Path, entry_path: &Path) -> Result<PathBuf, LauncherError> {
    if entry_path.is_absolute() {
        return Err(LauncherError::UnsafeArchivePath(
            entry_path.display().to_string(),
        ));
    }
    let mut clean = PathBuf::new();
    for component in entry_path.components() {
        match component {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(LauncherError::UnsafeArchivePath(
                    entry_path.display().to_string(),
                ));
            }
        }
    }
    Ok(dest_dir.join(clean))
}

/// Safely extracts a `.zip` archive into `dest_dir`, rejecting any path traversal entry.
pub fn extract_zip_safe(archive_path: &Path, dest_dir: &Path) -> Result<(), LauncherError> {
    let file = std::fs::File::open(archive_path)
        .map_err(|e| LauncherError::Io(format!("No se pudo abrir ZIP: {e}")))?;
    let mut zip = zip::ZipArchive::new(file)
        .map_err(|e| LauncherError::Io(format!("Archivo ZIP inválido: {e}")))?;

    std::fs::create_dir_all(dest_dir)
        .map_err(|e| LauncherError::Io(format!("No se pudo crear staging: {e}")))?;

    for i in 0..zip.len() {
        let mut entry = zip
            .by_index(i)
            .map_err(|e| LauncherError::Io(format!("Error leyendo entrada ZIP: {e}")))?;
        let Some(enclosed) = entry.enclosed_name() else {
            return Err(LauncherError::UnsafeArchivePath(entry.name().to_string()));
        };
        let out_path = safe_join(dest_dir, &enclosed)?;

        if entry.is_dir() {
            std::fs::create_dir_all(&out_path)
                .map_err(|e| LauncherError::Io(format!("No se pudo crear dir: {e}")))?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| LauncherError::Io(format!("No se pudo crear dir: {e}")))?;
            }
            let mut out_file = std::fs::File::create(&out_path)
                .map_err(|e| LauncherError::Io(format!("No se pudo crear archivo: {e}")))?;
            std::io::copy(&mut entry, &mut out_file)
                .map_err(|e| LauncherError::Io(format!("Error extrayendo archivo: {e}")))?;
            #[cfg(unix)]
            if let Some(mode) = entry.unix_mode() {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&out_path, std::fs::Permissions::from_mode(mode));
            }
        }
    }

    Ok(())
}

/// Safely extracts a `.tar.gz` archive into `dest_dir`, rejecting path traversal entries.
pub fn extract_tar_gz_safe(archive_path: &Path, dest_dir: &Path) -> Result<(), LauncherError> {
    let file = std::fs::File::open(archive_path)
        .map_err(|e| LauncherError::Io(format!("No se pudo abrir tar.gz: {e}")))?;
    let decoder = GzDecoder::new(file);
    let mut archive = Archive::new(decoder);

    std::fs::create_dir_all(dest_dir)
        .map_err(|e| LauncherError::Io(format!("No se pudo crear staging: {e}")))?;

    let entries = archive
        .entries()
        .map_err(|e| LauncherError::Io(format!("Archivo tar.gz inválido: {e}")))?;

    for entry_res in entries {
        let mut entry = entry_res
            .map_err(|e| LauncherError::Io(format!("Error leyendo entrada tar: {e}")))?;
        let rel_path = entry
            .path()
            .map_err(|e| LauncherError::Io(format!("Ruta inválida en tar: {e}")))?
            .into_owned();
        let out_path = safe_join(dest_dir, &rel_path)?;

        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| LauncherError::Io(format!("No se pudo crear dir: {e}")))?;
        }
        entry
            .unpack(&out_path)
            .map_err(|e| LauncherError::Io(format!("Error extrayendo tar: {e}")))?;
    }

    Ok(())
}

/// Atomically swaps `staging/` into `current/` using `backup/` for rollback safety.
pub fn swap_staging_to_current(app_root: &Path) -> Result<PathBuf, LauncherError> {
    let current = app_root.join("current");
    let staging = app_root.join("staging");
    let backup = app_root.join("backup");

    if !staging.exists() {
        return Err(LauncherError::Io(
            "El directorio staging no existe para completar la instalación".into(),
        ));
    }

    if backup.exists() {
        std::fs::remove_dir_all(&backup)
            .map_err(|e| LauncherError::Io(format!("No se pudo limpiar backup previo: {e}")))?;
    }

    let had_current = current.exists();
    if had_current {
        rename_with_retry(&current, &backup)?;
    }

    if let Err(err) = rename_with_retry(&staging, &current) {
        if had_current && backup.exists() {
            let _ = rename_with_retry(&backup, &current);
        }
        return Err(err);
    }

    if backup.exists() {
        let _ = std::fs::remove_dir_all(&backup);
    }

    Ok(current)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn safe_join_rejects_traversal_and_absolute_paths() {
        let base = Path::new("/tmp/staging");
        assert!(matches!(
            safe_join(base, Path::new("../evil")),
            Err(LauncherError::UnsafeArchivePath(_))
        ));
        assert!(matches!(
            safe_join(base, Path::new("/etc/passwd")),
            Err(LauncherError::UnsafeArchivePath(_))
        ));
        assert_eq!(
            safe_join(base, Path::new("bin/app")).unwrap(),
            PathBuf::from("/tmp/staging/bin/app")
        );
    }

    #[test]
    fn extract_zip_safe_blocks_zip_slip() {
        let dir = tempfile::tempdir().unwrap();
        let zip_path = dir.path().join("slip.zip");
        {
            let file = std::fs::File::create(&zip_path).unwrap();
            let mut writer = zip::ZipWriter::new(file);
            writer
                .start_file("../escape.txt", zip::write::SimpleFileOptions::default())
                .unwrap();
            writer.write_all(b"pwn").unwrap();
            writer.finish().unwrap();
        }

        let dest = dir.path().join("out");
        let err = extract_zip_safe(&zip_path, &dest).expect_err("Zip Slip must be rejected");
        assert!(matches!(err, LauncherError::UnsafeArchivePath(_)));
        assert!(!dir.path().join("escape.txt").exists());
    }

    #[test]
    fn extract_tar_gz_safe_blocks_tar_slip() {
        let dir = tempfile::tempdir().unwrap();
        let tar_path = dir.path().join("slip.tar.gz");
        {
            let file = std::fs::File::create(&tar_path).unwrap();
            let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::fast());
            let mut builder = tar::Builder::new(encoder);
            let mut header = tar::Header::new_gnu();
            let payload = b"pwn";
            header.set_size(payload.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            // Write raw header name with `..` manually since Builder::append_data rejects it
            header.as_gnu_mut().unwrap().name[..13].copy_from_slice(b"../escape.txt");
            header.set_cksum();
            builder.append(&header, &payload[..]).unwrap();
            builder.finish().unwrap();
        }

        let dest = dir.path().join("out");
        let err = extract_tar_gz_safe(&tar_path, &dest).expect_err("Tar Slip must be rejected");
        assert!(matches!(err, LauncherError::UnsafeArchivePath(_)));
        assert!(!dir.path().join("escape.txt").exists());
    }

    #[test]
    fn atomic_swap_replaces_current_and_cleans_backup() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join("current");
        let staging = dir.path().join("staging");
        std::fs::create_dir_all(&current).unwrap();
        std::fs::create_dir_all(&staging).unwrap();
        std::fs::write(current.join("ver.txt"), b"1.0.0").unwrap();
        std::fs::write(staging.join("ver.txt"), b"2.0.0").unwrap();

        swap_staging_to_current(dir.path()).unwrap();
        assert_eq!(std::fs::read_to_string(current.join("ver.txt")).unwrap(), "2.0.0");
        assert!(!dir.path().join("backup").exists());
        assert!(!staging.exists());
    }

    #[test]
    fn swap_fails_without_destroying_current_when_staging_missing() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join("current");
        std::fs::create_dir_all(&current).unwrap();
        std::fs::write(current.join("ver.txt"), b"1.0.0").unwrap();

        let err = swap_staging_to_current(dir.path());
        assert!(err.is_err());
        assert_eq!(std::fs::read_to_string(current.join("ver.txt")).unwrap(), "1.0.0");
    }
}
