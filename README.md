# KeoH Game Suite Launcher

Aplicación de escritorio multiplataforma (**Tauri v2 + Rust + Angular 22+ Standalone Zoneless**) para descubrir, instalar sin permisos de administrador, lanzar, actualizar atómicamente y desinstalar limpiamente las aplicaciones de **KeoH Game Suite**: Spritarium, Animatron, Celari y Divyr Studio.

- **Bundle ID:** `dev.fmanzano.gamesuite`
- **Catálogo remoto por defecto:** `https://keoh.github.io/suite-catalog/`
- **Gestor de paquetes:** `pnpm`

## Desarrollo rápido

```bash
pnpm install
make dev          # App de escritorio Tauri (Angular en :1430 + Rust)
make web          # Solo frontend en navegador (con catálogo mock)
make test         # Vitest + cargo test
make check        # cargo check en src-tauri/
```

## Probar con el catálogo local firmado

En otra terminal, dentro de `../suite-catalog`:

```bash
npm run keygen:dev
npm run build:dev
npm run serve:dev
```

Y arranca el launcher apuntando al servidor local (que sirve `ETag` / `304 Not Modified`):

```bash
KEOH_CATALOG_URL=http://127.0.0.1:4321 make dev
```

## Seguridad y rotación de clave Ed25519

- La clave pública de desarrollo está incrustada en `src-tauri/src/catalog.rs` (`CATALOG_PUBLIC_KEY`).
- Antes de publicar en producción, genera una clave Ed25519 nueva en `suite-catalog` con `npm run keygen`, guarda el PEM en el secret `CATALOG_SIGNING_PRIVATE_KEY` de GitHub Actions y reemplaza los 32 bytes de `CATALOG_PUBLIC_KEY`.
- Todas las descargas exigen **HTTPS** (salvo `http://127.0.0.1` / `http://localhost` en desarrollo local) y validación **SHA-256** antes de extraer o ejecutar.
- Los enlaces de donación (`funding`) y changelog proceden del catálogo firmado y se abren siempre en el navegador del sistema mediante el allowlist de `src-tauri/capabilities/default.json`.

## Activar auto-actualización del Launcher (`tauri-plugin-updater`)

El plugin ya está registrado en el backend, pero `tauri.conf.json` no incluye todavía una clave de firma ni endpoint ficticios:

1. Genera el par de claves de Tauri: `pnpm tauri signer generate -w ~/.tauri/keoh-gamesuite.key`
2. Añade el bloque `plugins.updater` con `pubkey` y `endpoints` en `src-tauri/tauri.conf.json`.
3. Publica releases firmados con `TAURI_SIGNING_PRIVATE_KEY` en GitHub Actions.
