export interface FundingLink {
  provider: string;
  label: string;
  url: string;
}

export interface IconMeta {
  url: string;
  sha256: string;
}

export type ArtifactFormat = 'appimage' | 'zip' | 'tar_gz';

export interface ArtifactMeta {
  format: ArtifactFormat;
  url: string;
  sha256: string;
  size_bytes: number;
  executable: string;
}

export interface CatalogAppLocale {
  tagline?: string;
  description?: string;
  category?: string;
}

export interface CatalogApp {
  id: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  i18n?: Record<string, CatalogAppLocale>;
  latest_version: string;
  min_launcher_version: string;
  changelog_url: string;
  user_data_identifier: string;
  icon: IconMeta;
  funding?: FundingLink[];
  artifacts: Record<string, ArtifactMeta>;
}

export interface Catalog {
  schema_version: number;
  generated_at: string;
  funding: FundingLink[];
  apps: CatalogApp[];
}

export interface CatalogFetchResult {
  catalog: Catalog;
  from_cache: boolean;
  offline: boolean;
  cached_icons: Record<string, string>;
}

export interface InstalledApp {
  id: string;
  version: string;
  installed_at: string;
  install_dir: string;
  executable_rel_path: string;
  artifact_sha256: string;
  shortcut_path: string | null;
  user_data_identifier: string;
}

export interface LauncherConfig {
  custom_install_dir: string | null;
  minimize_to_tray: boolean;
  autostart: boolean;
  catalog_url_override: string | null;
  language: string;
}

export interface LauncherErrorPayload {
  code: string;
  details?: unknown;
}

export type InstallProgressEvent =
  | { stage: 'downloading'; received: number; total: number; bytes_per_sec: number }
  | { stage: 'verifying' }
  | { stage: 'extracting' }
  | { stage: 'creating_shortcuts' }
  | { stage: 'completed'; version: string }
  | { stage: 'failed'; error: LauncherErrorPayload; can_retry_install_only: boolean };

export interface CacheStats {
  downloads_bytes: number;
  icons_bytes: number;
  total_bytes: number;
}

export interface PlatformInfo {
  platform_key: string;
  os: string;
  arch: string;
  launcher_version: string;
  default_install_dir: string;
  effective_install_dir: string;
  effective_catalog_url: string;
}

export interface LauncherUpdateInfo {
  available: boolean;
  current_version: string;
  latest_version: string | null;
  notes: string | null;
  pub_date?: string | null;
}

export type LauncherUpdateProgressEvent =
  | { stage: 'downloading'; received: number; total: number | null }
  | { stage: 'installing' }
  | { stage: 'completed' };

export type AppViewState =
  | { kind: 'not_installed' }
  | { kind: 'busy'; event: InstallProgressEvent }
  | { kind: 'installed'; version: string }
  | { kind: 'update_available'; currentVersion: string; latestVersion: string }
  | { kind: 'error'; message: string; canRetryInstallOnly: boolean };

export interface AppCardViewModel {
  app: CatalogApp;
  tagline: string;
  description: string;
  category: string;
  iconSrc: string | null;
  artifact: ArtifactMeta | null;
  state: AppViewState;
  installed: InstalledApp | null;
}

export type NavSection = 'library' | 'downloads' | 'settings';
export type LibraryFilter = 'all' | 'installed' | 'updates';
