use crate::error::LauncherError;
use crate::fs_utils::{ensure_secure_url, rename_with_retry};
use crate::models::InstallProgressEvent;
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

pub fn compute_file_sha256(path: &Path) -> Result<String, LauncherError> {
    let mut file = std::fs::File::open(path)
        .map_err(|e| LauncherError::Io(format!("No se pudo abrir '{}': {e}", path.display())))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| LauncherError::Io(format!("Error leyendo '{}': {e}", path.display())))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn verified_cache_path(downloads_dir: &Path, expected_sha256: &str) -> PathBuf {
    downloads_dir.join(format!("{}.verified", expected_sha256.to_lowercase()))
}

/// Checks if a verified artifact is already cached and still matches its SHA-256 hash.
pub fn find_valid_cached_artifact(downloads_dir: &Path, expected_sha256: &str) -> Option<PathBuf> {
    let expected = expected_sha256.to_lowercase();
    let path = verified_cache_path(downloads_dir, &expected);
    if !path.exists() {
        return None;
    }
    match compute_file_sha256(&path) {
        Ok(actual) if actual == expected => Some(path),
        _ => {
            let _ = std::fs::remove_file(&path);
            None
        }
    }
}

pub async fn download_verified<F>(
    client: &reqwest::Client,
    url: &str,
    expected_sha256: &str,
    downloads_dir: &Path,
    allow_local_http: bool,
    cancel_token: CancellationToken,
    mut on_progress: F,
) -> Result<PathBuf, LauncherError>
where
    F: FnMut(InstallProgressEvent),
{
    let expected = expected_sha256.to_lowercase();
    if expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(LauncherError::InvalidCatalog(format!(
            "SHA-256 inválido en catálogo: {expected_sha256}"
        )));
    }

    std::fs::create_dir_all(downloads_dir).map_err(|e| {
        LauncherError::Io(format!(
            "No se pudo crear '{}': {e}",
            downloads_dir.display()
        ))
    })?;

    // Reuse verified download if extraction/install previously failed
    if let Some(cached) = find_valid_cached_artifact(downloads_dir, &expected) {
        on_progress(InstallProgressEvent::Verifying);
        return Ok(cached);
    }

    ensure_secure_url(url, allow_local_http)?;

    let part_path = downloads_dir.join(format!("{expected}.part"));
    let final_path = verified_cache_path(downloads_dir, &expected);

    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| LauncherError::Network(e.to_string()))?;

    if !response.status().is_success() {
        return Err(LauncherError::Network(format!(
            "HTTP {} al descargar artefacto",
            response.status()
        )));
    }

    let total = response.content_length().unwrap_or(0);
    let mut file = tokio::fs::File::create(&part_path).await.map_err(|e| {
        LauncherError::Io(format!(
            "No se pudo crear '{}': {e}",
            part_path.display()
        ))
    })?;

    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let mut last_emitted_bytes: u64 = 0;

    let mut stream = response.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        if cancel_token.is_cancelled() {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(LauncherError::Cancelled);
        }

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(err) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(LauncherError::Network(err.to_string()));
            }
        };

        if let Err(err) = file.write_all(&chunk).await {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(LauncherError::Io(err.to_string()));
        }

        hasher.update(&chunk);
        received = received.saturating_add(chunk.len() as u64);

        let since_emit = last_emit.elapsed().as_millis();
        if since_emit >= 100 || received.saturating_sub(last_emitted_bytes) >= 64 * 1024 {
            let secs = started.elapsed().as_secs_f64().max(0.001);
            let bytes_per_sec = (received as f64 / secs) as u64;
            on_progress(InstallProgressEvent::Downloading {
                received,
                total,
                bytes_per_sec,
            });
            last_emit = Instant::now();
            last_emitted_bytes = received;
        }
    }

    file.flush()
        .await
        .map_err(|e| LauncherError::Io(format!("Error al volcar archivo descargado: {e}")))?;
    drop(file);

    on_progress(InstallProgressEvent::Verifying);

    let actual = hex::encode(hasher.finalize());
    if actual != expected {
        let _ = std::fs::remove_file(&part_path);
        return Err(LauncherError::ChecksumMismatch { expected, actual });
    }

    rename_with_retry(&part_path, &final_path)?;
    Ok(final_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_verified_artifact_hit_and_tamper_eviction() {
        let dir = tempfile::tempdir().unwrap();
        let data = b"hello keoh game suite";
        let expected = hex::encode(Sha256::digest(data));
        let path = verified_cache_path(dir.path(), &expected);
        std::fs::write(&path, data).unwrap();

        assert_eq!(
            find_valid_cached_artifact(dir.path(), &expected),
            Some(path.clone())
        );

        // Tamper with cached file -> must be rejected and evicted
        std::fs::write(&path, b"corrupted").unwrap();
        assert_eq!(find_valid_cached_artifact(dir.path(), &expected), None);
        assert!(!path.exists());
    }
}
