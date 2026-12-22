use crate::error::LauncherError;
use std::io::ErrorKind;
use std::path::Path;
use std::time::Duration;

/// Renames `src` to `dst` with bounded exponential backoff to tolerate transient
/// file locks (e.g. antivirus scanners on Windows).
pub fn rename_with_retry(src: &Path, dst: &Path) -> Result<(), LauncherError> {
    const DELAYS_MS: [u64; 5] = [150, 300, 600, 1200, 2400];

    for (attempt, delay_ms) in DELAYS_MS.iter().enumerate() {
        match std::fs::rename(src, dst) {
            Ok(()) => return Ok(()),
            Err(err) => {
                let is_retryable = matches!(err.kind(), ErrorKind::PermissionDenied)
                    || matches!(err.raw_os_error(), Some(5 | 32));
                if !is_retryable || attempt + 1 == DELAYS_MS.len() {
                    return Err(LauncherError::Io(format!(
                        "No se pudo mover '{}' a '{}': {err}",
                        src.display(),
                        dst.display()
                    )));
                }
                std::thread::sleep(Duration::from_millis(*delay_ms));
            }
        }
    }

    Err(LauncherError::Io(format!(
        "No se pudo mover '{}' a '{}'",
        src.display(),
        dst.display()
    )))
}

/// Atomically writes `bytes` to `path` via a sibling `.tmp` file + rename.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), LauncherError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            LauncherError::Io(format!(
                "No se pudo crear el directorio '{}': {e}",
                parent.display()
            ))
        })?;
    }

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let tmp_path = path.with_file_name(format!(".{file_name}.{}.tmp", std::process::id()));

    std::fs::write(&tmp_path, bytes).map_err(|e| {
        LauncherError::Io(format!(
            "No se pudo escribir archivo temporal '{}': {e}",
            tmp_path.display()
        ))
    })?;

    if let Err(err) = rename_with_retry(&tmp_path, path) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(err);
    }
    Ok(())
}

/// Computes the total size in bytes of all regular files beneath `path`.
pub fn dir_size_bytes(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() {
                    total = total.saturating_add(dir_size_bytes(&entry_path));
                } else if meta.is_file() {
                    total = total.saturating_add(meta.len());
                }
            }
        }
    }
    total
}

/// Enforces HTTPS for remote endpoints. Allows `http://127.0.0.1` and `http://localhost`
/// only when `allow_local_http` is enabled (local dev catalog testing).
pub fn ensure_secure_url(url: &str, allow_local_http: bool) -> Result<(), LauncherError> {
    let trimmed = url.trim();
    if trimmed.starts_with("https://") {
        return Ok(());
    }
    if allow_local_http
        && (trimmed.starts_with("http://127.0.0.1") || trimmed.starts_with("http://localhost"))
    {
        return Ok(());
    }
    Err(LauncherError::Network(format!(
        "URL insegura rechazada (se requiere HTTPS): {trimmed}"
    )))
}
