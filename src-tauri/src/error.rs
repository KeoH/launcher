use serde::Serialize;

#[derive(Debug, thiserror::Error, Serialize, Clone, PartialEq, Eq)]
#[serde(tag = "code", content = "details", rename_all = "snake_case")]
pub enum LauncherError {
    #[error("Firma criptográfica del catálogo inválida")]
    InvalidCatalogSignature,

    #[error("El archivo descargado no coincide con el SHA-256 esperado")]
    ChecksumMismatch { expected: String, actual: String },

    #[error("La aplicación está en ejecución; ciérrala antes de continuar")]
    AppIsRunning { app_id: String },

    #[error("Descarga cancelada por el usuario")]
    Cancelled,

    #[error("Artefacto no disponible para esta plataforma ({0})")]
    UnsupportedPlatform(String),

    #[error("Error de red: {0}")]
    Network(String),

    #[error("Error de sistema de archivos: {0}")]
    Io(String),

    #[error("Catálogo inválido: {0}")]
    InvalidCatalog(String),

    #[error("Aplicación no encontrada en el catálogo ({0})")]
    AppNotFound(String),

    #[error("La aplicación no está instalada ({0})")]
    NotInstalled(String),

    #[error("Ya hay una operación en curso para {0}")]
    TaskAlreadyRunning(String),

    #[error("Ruta insegura detectada en el archivo comprimido: {0}")]
    UnsafeArchivePath(String),

    #[error("Actualizador no configurado: {0}")]
    UpdaterUnavailable(String),
}
