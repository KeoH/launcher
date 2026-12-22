use crate::error::LauncherError;
use crate::fs_utils::{atomic_write, ensure_secure_url};
use crate::models::{Catalog, CatalogFetchResult};
use base64::Engine;
use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::header::{ETAG, IF_NONE_MATCH};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;

/// Clave pública Ed25519 (desarrollo). Reemplazar por la clave de producción antes de publicar.
pub const CATALOG_PUBLIC_KEY: [u8; 32] = [117, 23, 24, 84, 70, 227, 42, 223, 196, 105, 102, 123, 174, 206, 50, 237, 87, 63, 9, 99, 177, 100, 194, 140, 102, 149, 174, 43, 254, 51, 224, 37];


fn decode_signature(sig_bytes: &[u8]) -> Result<[u8; 64], LauncherError> {
    if sig_bytes.len() == 64 {
        let mut out = [0u8; 64];
        out.copy_from_slice(sig_bytes);
        return Ok(out);
    }

    // Fallback: accept base64-encoded 64-byte signature
    if let Ok(text) = std::str::from_utf8(sig_bytes) {
        let trimmed = text.trim();
        if let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(trimmed)
            && decoded.len() == 64
        {
            let mut out = [0u8; 64];
            out.copy_from_slice(&decoded);
            return Ok(out);
        }
    }

    Err(LauncherError::InvalidCatalogSignature)
}

pub fn verify_catalog_signature(
    raw_bytes: &[u8],
    sig_bytes: &[u8],
    pubkey_bytes: &[u8; 32],
) -> Result<(), LauncherError> {
    let sig_arr = decode_signature(sig_bytes)?;
    let signature = Signature::from_bytes(&sig_arr);
    let verifying_key = VerifyingKey::from_bytes(pubkey_bytes)
        .map_err(|_| LauncherError::InvalidCatalogSignature)?;
    verifying_key
        .verify_strict(raw_bytes, &signature)
        .map_err(|_| LauncherError::InvalidCatalogSignature)
}

fn load_cached_catalog(cache_dir: &Path) -> Result<Catalog, LauncherError> {
    let catalog_path = cache_dir.join("catalog.json");
    let raw = std::fs::read(&catalog_path)
        .map_err(|e| LauncherError::Io(format!("Sin catálogo en caché disponible: {e}")))?;
    serde_json::from_slice(&raw)
        .map_err(|e| LauncherError::InvalidCatalog(format!("Caché corrupta: {e}")))
}

fn cached_icons_map(cache_dir: &Path, catalog: &Catalog) -> HashMap<String, String> {
    let icons_dir = cache_dir.join("icons");
    let mut map = HashMap::new();
    for app in &catalog.apps {
        let icon_file = icons_dir.join(format!("{}.png", app.icon.sha256.to_lowercase()));
        if icon_file.exists() {
            map.insert(app.id.clone(), icon_file.to_string_lossy().to_string());
        }
    }
    map
}

async fn sync_icons(
    client: &reqwest::Client,
    cache_dir: &Path,
    catalog: &Catalog,
    allow_local_http: bool,
) -> HashMap<String, String> {
    let icons_dir = cache_dir.join("icons");
    let _ = std::fs::create_dir_all(&icons_dir);
    let mut map = HashMap::new();

    for app in &catalog.apps {
        let expected_sha = app.icon.sha256.to_lowercase();
        if expected_sha.len() != 64 || !expected_sha.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let icon_path = icons_dir.join(format!("{expected_sha}.png"));
        if icon_path.exists() {
            map.insert(app.id.clone(), icon_path.to_string_lossy().to_string());
            continue;
        }

        if ensure_secure_url(&app.icon.url, allow_local_http).is_err() {
            continue;
        }

        let Ok(resp) = client.get(&app.icon.url).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(bytes) = resp.bytes().await else {
            continue;
        };
        let actual_sha = hex::encode(Sha256::digest(&bytes));
        if actual_sha == expected_sha && atomic_write(&icon_path, &bytes).is_ok() {
            map.insert(app.id.clone(), icon_path.to_string_lossy().to_string());
        }
    }

    map
}

pub async fn fetch_catalog(
    client: &reqwest::Client,
    base_url: &str,
    cache_dir: &Path,
    force_refresh: bool,
    allow_local_http: bool,
    pubkey_bytes: &[u8; 32],
) -> Result<CatalogFetchResult, LauncherError> {
    let catalog_url = format!("{}/catalog.json", base_url.trim_end_matches('/'));
    let sig_url = format!("{}/catalog.json.sig", base_url.trim_end_matches('/'));

    ensure_secure_url(&catalog_url, allow_local_http)?;
    ensure_secure_url(&sig_url, allow_local_http)?;

    std::fs::create_dir_all(cache_dir)
        .map_err(|e| LauncherError::Io(format!("No se pudo crear cache dir: {e}")))?;

    let etag_path = cache_dir.join("catalog.etag");
    let catalog_path = cache_dir.join("catalog.json");

    let mut req = client.get(&catalog_url);
    if !force_refresh
        && catalog_path.exists()
        && let Ok(etag) = std::fs::read_to_string(&etag_path)
    {
        let trimmed = etag.trim();
        if !trimmed.is_empty() {
            req = req.header(IF_NONE_MATCH, trimmed);
        }
    }

    let response = match req.send().await {
        Ok(resp) => resp,
        Err(err) => {
            if let Ok(cached) = load_cached_catalog(cache_dir) {
                let icons = cached_icons_map(cache_dir, &cached);
                return Ok(CatalogFetchResult {
                    catalog: cached,
                    from_cache: true,
                    offline: true,
                    cached_icons: icons,
                });
            }
            return Err(LauncherError::Network(err.to_string()));
        }
    };

    if response.status() == reqwest::StatusCode::NOT_MODIFIED
        && let Ok(cached) = load_cached_catalog(cache_dir)
    {
        let icons = sync_icons(client, cache_dir, &cached, allow_local_http).await;
        return Ok(CatalogFetchResult {
            catalog: cached,
            from_cache: true,
            offline: false,
            cached_icons: icons,
        });
    }

    if !response.status().is_success() {
        let status = response.status();
        if let Ok(cached) = load_cached_catalog(cache_dir) {
            let icons = cached_icons_map(cache_dir, &cached);
            return Ok(CatalogFetchResult {
                catalog: cached,
                from_cache: true,
                offline: true,
                cached_icons: icons,
            });
        }
        return Err(LauncherError::Network(format!(
            "HTTP {status} al descargar catalog.json"
        )));
    }

    let new_etag = response
        .headers()
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);

    let raw_bytes = response
        .bytes()
        .await
        .map_err(|e| LauncherError::Network(e.to_string()))?;

    let sig_response = client
        .get(&sig_url)
        .send()
        .await
        .map_err(|e| LauncherError::Network(e.to_string()))?;

    if !sig_response.status().is_success() {
        return Err(LauncherError::InvalidCatalogSignature);
    }

    let sig_bytes = sig_response
        .bytes()
        .await
        .map_err(|e| LauncherError::Network(e.to_string()))?;

    // Verify Ed25519 signature BEFORE parsing JSON or updating cache
    verify_catalog_signature(&raw_bytes, &sig_bytes, pubkey_bytes)?;

    let catalog: Catalog = serde_json::from_slice(&raw_bytes)
        .map_err(|e| LauncherError::InvalidCatalog(e.to_string()))?;

    atomic_write(&catalog_path, &raw_bytes)?;
    if let Some(etag) = new_etag {
        let _ = atomic_write(&etag_path, etag.as_bytes());
    }

    let icons = sync_icons(client, cache_dir, &catalog, allow_local_http).await;

    Ok(CatalogFetchResult {
        catalog,
        from_cache: false,
        offline: false,
        cached_icons: icons,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use rand_core::OsRng;

    #[test]
    fn verifies_valid_ed25519_signature() {
        let signing_key = SigningKey::generate(&mut OsRng);
        let pub_bytes = signing_key.verifying_key().to_bytes();
        let payload = br#"{"schema_version":1,"generated_at":"2026-12-22T00:00:00Z","apps":[]}"#;
        let signature = signing_key.sign(payload);

        assert!(verify_catalog_signature(payload, &signature.to_bytes(), &pub_bytes).is_ok());
    }

    #[test]
    fn rejects_one_bit_tampered_catalog() {
        let signing_key = SigningKey::generate(&mut OsRng);
        let pub_bytes = signing_key.verifying_key().to_bytes();
        let payload = br#"{"schema_version":1,"generated_at":"2026-12-22T00:00:00Z","apps":[]}"#;
        let signature = signing_key.sign(payload);

        let mut tampered = payload.to_vec();
        tampered[5] ^= 0x01;

        let err = verify_catalog_signature(&tampered, &signature.to_bytes(), &pub_bytes)
            .expect_err("Tampered catalog must fail signature verification");
        assert_eq!(err, LauncherError::InvalidCatalogSignature);
    }

    #[test]
    fn verifies_base64_encoded_signature() {
        let signing_key = SigningKey::generate(&mut OsRng);
        let pub_bytes = signing_key.verifying_key().to_bytes();
        let payload = b"keoh-game-suite";
        let sig = signing_key.sign(payload);
        let b64 = base64::engine::general_purpose::STANDARD.encode(sig.to_bytes());

        assert!(verify_catalog_signature(payload, b64.as_bytes(), &pub_bytes).is_ok());
    }
}
