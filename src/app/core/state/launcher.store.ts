import { Injectable, computed, inject, signal } from '@angular/core';
import { LauncherIpcService } from '../ipc/launcher-ipc.service';
import type {
  AppCardViewModel,
  AppViewState,
  CacheStats,
  CatalogApp,
  FundingLink,
  InstalledApp,
  InstallProgressEvent,
  LauncherConfig,
  LauncherErrorPayload,
  LauncherUpdateInfo,
  LauncherUpdateProgressEvent,
  LibraryFilter,
  NavSection,
  PlatformInfo,
} from '../models/launcher.models';
import { isUpdateAvailable } from '../utils/semver';

export function formatLauncherError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' ? err : 'Error inesperado en la operación';
  }
  const payload = err as LauncherErrorPayload;
  switch (payload.code) {
    case 'invalid_catalog_signature':
      return 'La firma Ed25519 del catálogo no es válida. Se conserva la última versión segura en caché.';
    case 'checksum_mismatch':
      return 'El archivo descargado no coincide con el SHA-256 esperado y fue descartado.';
    case 'app_is_running':
      return 'La aplicación está en ejecución. Ciérrala antes de actualizar o desinstalar.';
    case 'cancelled':
      return 'Operación cancelada por el usuario.';
    case 'unsupported_platform':
      return `No hay instalador disponible para esta plataforma (${String(payload.details ?? '')}).`;
    case 'updater_unavailable':
      return 'El auto-actualizador aún no está configurado en esta compilación.';
    case 'network':
      return `Error de red: ${String(payload.details ?? '')}`;
    case 'io':
      return `Error de disco: ${String(payload.details ?? '')}`;
    case 'unsafe_archive_path':
      return 'El archivo comprimido contiene rutas inseguras y fue rechazado.';
    default:
      return payload.details ? String(payload.details) : payload.code ?? 'Error inesperado';
  }
}

@Injectable({ providedIn: 'root' })
export class LauncherStore {
  private readonly ipc = inject(LauncherIpcService);

  private readonly _catalogApps = signal<CatalogApp[]>([]);
  private readonly _fundingLinks = signal<FundingLink[]>([]);
  private readonly _cachedIcons = signal<Record<string, string>>({});
  private readonly _installed = signal<Record<string, InstalledApp>>({});
  private readonly _activeTasks = signal<Record<string, InstallProgressEvent>>({});
  private readonly _errors = signal<
    Record<string, { message: string; canRetryInstallOnly: boolean }>
  >({});

  readonly isLoadingCatalog = signal(false);
  readonly isOffline = signal(false);
  readonly fromCache = signal(false);
  readonly catalogError = signal<string | null>(null);
  readonly searchQuery = signal('');
  readonly activeFilter = signal<LibraryFilter>('all');
  readonly activeSection = signal<NavSection>('library');
  readonly selectedAppId = signal<string | null>(null);
  readonly pendingUninstallApp = signal<CatalogApp | null>(null);

  readonly config = signal<LauncherConfig>({
    custom_install_dir: null,
    minimize_to_tray: true,
    autostart: false,
    catalog_url_override: null,
    language: 'es',
  });
  readonly cacheStats = signal<CacheStats>({
    downloads_bytes: 0,
    icons_bytes: 0,
    total_bytes: 0,
  });
  readonly platformInfo = signal<PlatformInfo | null>(null);
  readonly launcherUpdate = signal<LauncherUpdateInfo | null>(null);
  readonly updaterMessage = signal<string | null>(null);
  readonly isCheckingLauncherUpdate = signal(false);
  readonly isInstallingLauncherUpdate = signal(false);
  readonly launcherUpdateProgress = signal<LauncherUpdateProgressEvent | null>(null);
  readonly launcherUpdateReadyToRestart = signal(false);
  readonly launcherUpdateDismissed = signal(false);

  readonly showLauncherUpdateBanner = computed(
    () =>
      !this.launcherUpdateDismissed() &&
      (this.launcherUpdate()?.available === true ||
        this.isInstallingLauncherUpdate() ||
        this.launcherUpdateReadyToRestart()),
  );

  readonly launcherUpdatePercent = computed<number | null>(() => {
    const p = this.launcherUpdateProgress();
    if (!p || p.stage !== 'downloading' || !p.total || p.total <= 0) return null;
    return Math.min(100, Math.round((p.received / p.total) * 100));
  });

  readonly fundingLinks = this._fundingLinks.asReadonly();
  readonly isNative = this.ipc.isNative;

  readonly apps = computed<AppCardViewModel[]>(() => {
    const installedMap = this._installed();
    const tasksMap = this._activeTasks();
    const errorsMap = this._errors();
    const iconsMap = this._cachedIcons();
    const platformKey = this.platformInfo()?.platform_key ?? 'linux-x86_64';

    return this._catalogApps().map((app) => {
      const inst = installedMap[app.id] ?? null;
      const task = tasksMap[app.id];
      const err = errorsMap[app.id];
      const artifact = app.artifacts[platformKey] ?? null;
      const iconSrc = this.ipc.resolveIconSrc(iconsMap[app.id]);

      let state: AppViewState;
      if (task && task.stage !== 'completed' && task.stage !== 'failed') {
        state = { kind: 'busy', event: task };
      } else if (err) {
        state = { kind: 'error', ...err };
      } else if (!inst) {
        state = { kind: 'not_installed' };
      } else if (isUpdateAvailable(inst.version, app.latest_version)) {
        state = {
          kind: 'update_available',
          currentVersion: inst.version,
          latestVersion: app.latest_version,
        };
      } else {
        state = { kind: 'installed', version: inst.version };
      }

      return { app, iconSrc, artifact, state, installed: inst };
    });
  });

  readonly filteredApps = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filter = this.activeFilter();

    return this.apps().filter(({ app, state, installed }) => {
      const matchesQuery =
        !q ||
        app.name.toLowerCase().includes(q) ||
        app.tagline.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q);
      if (!matchesQuery) return false;
      if (filter === 'installed') return installed !== null;
      if (filter === 'updates') return state.kind === 'update_available';
      return true;
    });
  });

  readonly installedCount = computed(() => Object.keys(this._installed()).length);

  readonly updatesCount = computed(
    () => this.apps().filter((vm) => vm.state.kind === 'update_available').length,
  );

  readonly activeTasksList = computed(() => {
    const tasks = this._activeTasks();
    const errors = this._errors();
    return this._catalogApps()
      .filter((app) => app.id in tasks || app.id in errors)
      .map((app) => ({
        app,
        task: tasks[app.id] ?? null,
        error: errors[app.id] ?? null,
        iconSrc: this.ipc.resolveIconSrc(this._cachedIcons()[app.id]),
      }));
  });

  readonly selectedApp = computed<AppCardViewModel | null>(() => {
    const id = this.selectedAppId();
    if (!id) return null;
    return this.apps().find((vm) => vm.app.id === id) ?? null;
  });

  async initialize(): Promise<void> {
    this.isLoadingCatalog.set(true);
    this.catalogError.set(null);
    try {
      const [platform, settings, installed, cache] = await Promise.all([
        this.ipc.getPlatformInfo(),
        this.ipc.getSettings(),
        this.ipc.getInstalledApps(),
        this.ipc.getCacheStats(),
      ]);
      this.platformInfo.set(platform);
      this.config.set(settings);
      this._installed.set(installed);
      this.cacheStats.set(cache);

      await this.refreshCatalog(false);
    } catch (err) {
      this.catalogError.set(formatLauncherError(err));
    } finally {
      this.isLoadingCatalog.set(false);
    }

    void this.ipc.listenRefreshEvent(() => {
      void this.refreshCatalog(true);
    });

    if (this.isNative) {
      void this.checkLauncherUpdate({ silent: true });
    }
  }

  async refreshCatalog(forceRefresh = true): Promise<void> {
    this.isLoadingCatalog.set(true);
    this.catalogError.set(null);
    try {
      const res = await this.ipc.fetchCatalog(forceRefresh);
      this._catalogApps.set(res.catalog.apps);
      this._fundingLinks.set(res.catalog.funding ?? []);
      this._cachedIcons.set(res.cached_icons ?? {});
      this.isOffline.set(res.offline);
      this.fromCache.set(res.from_cache);
      const cache = await this.ipc.getCacheStats();
      this.cacheStats.set(cache);
    } catch (err) {
      this.catalogError.set(formatLauncherError(err));
    } finally {
      this.isLoadingCatalog.set(false);
    }
  }

  async installOrUpdate(appId: string): Promise<void> {
    this.clearError(appId);
    this._activeTasks.update((curr) => ({
      ...curr,
      [appId]: { stage: 'downloading', received: 0, total: 0, bytes_per_sec: 0 },
    }));

    try {
      const installed = await this.ipc.installOrUpdateApp(appId, (event) => {
        this._activeTasks.update((curr) => ({ ...curr, [appId]: event }));
      });
      this._installed.update((curr) => ({ ...curr, [appId]: installed }));
      this.clearTask(appId);
      const cache = await this.ipc.getCacheStats();
      this.cacheStats.set(cache);
    } catch (err) {
      this.clearTask(appId);
      const payload = err as LauncherErrorPayload | null;
      if (payload?.code === 'cancelled') {
        return;
      }
      this._errors.update((curr) => ({
        ...curr,
        [appId]: {
          message: formatLauncherError(err),
          canRetryInstallOnly:
            payload?.code === 'app_is_running' || payload?.code === 'io',
        },
      }));
    }
  }

  async cancelTask(appId: string): Promise<void> {
    await this.ipc.cancelTask(appId);
    this.clearTask(appId);
  }

  requestUninstall(app: CatalogApp): void {
    this.pendingUninstallApp.set(app);
  }

  clearUninstallRequest(): void {
    this.pendingUninstallApp.set(null);
  }

  async confirmUninstall(appId: string, purgeUserData: boolean): Promise<void> {
    this.clearError(appId);
    try {
      await this.ipc.uninstallApp(appId, purgeUserData);
      this._installed.update(({ [appId]: _removed, ...rest }) => rest);
      if (this.pendingUninstallApp()?.id === appId) {
        this.pendingUninstallApp.set(null);
      }
    } catch (err) {
      this._errors.update((curr) => ({
        ...curr,
        [appId]: {
          message: formatLauncherError(err),
          canRetryInstallOnly: false,
        },
      }));
      this.pendingUninstallApp.set(null);
    }
  }

  async launch(appId: string): Promise<void> {
    this.clearError(appId);
    try {
      await this.ipc.launchApp(appId);
    } catch (err) {
      this._errors.update((curr) => ({
        ...curr,
        [appId]: {
          message: formatLauncherError(err),
          canRetryInstallOnly: false,
        },
      }));
    }
  }

  async openFolder(appId: string): Promise<void> {
    await this.ipc.openAppFolder(appId);
  }

  openExternalUrl(url: string): Promise<void> {
    return this.ipc.openExternalUrl(url);
  }

  openFundingLink(link: FundingLink): Promise<void> {
    return this.ipc.openExternalUrl(link.url);
  }

  openDetail(appId: string): void {
    this.selectedAppId.set(appId);
  }

  closeDetail(): void {
    this.selectedAppId.set(null);
  }

  navigate(section: NavSection): void {
    this.activeSection.set(section);
    this.selectedAppId.set(null);
  }

  async updateSettings(patch: Partial<LauncherConfig>): Promise<void> {
    const next: LauncherConfig = { ...this.config(), ...patch };
    const saved = await this.ipc.updateSettings(next);
    this.config.set(saved);
    const info = await this.ipc.getPlatformInfo();
    this.platformInfo.set(info);
  }

  async pickInstallDir(): Promise<void> {
    const dir = await this.ipc.pickDirectory(
      this.config().custom_install_dir ?? this.platformInfo()?.default_install_dir,
    );
    if (dir) {
      await this.updateSettings({ custom_install_dir: dir });
    }
  }

  async clearCache(): Promise<void> {
    const stats = await this.ipc.clearCache();
    this.cacheStats.set(stats);
  }

  async checkLauncherUpdate(options: { silent?: boolean } = {}): Promise<void> {
    const silent = options.silent === true;
    if (!silent) {
      this.isCheckingLauncherUpdate.set(true);
      this.updaterMessage.set(null);
    }
    try {
      const info = await this.ipc.checkLauncherUpdate();
      if (info.available) {
        this.launcherUpdate.set(info);
        this.launcherUpdateDismissed.set(false);
        this.updaterMessage.set(`Nueva versión disponible: v${info.latest_version}`);
      } else if (!silent) {
        this.launcherUpdate.set(info);
        this.updaterMessage.set(`Tienes la última versión (v${info.current_version}).`);
      }
    } catch (err) {
      if (!silent) {
        this.updaterMessage.set(formatLauncherError(err));
      }
    } finally {
      if (!silent) {
        this.isCheckingLauncherUpdate.set(false);
      }
    }
  }

  async installLauncherUpdate(): Promise<void> {
    if (this.isInstallingLauncherUpdate()) return;
    this.isInstallingLauncherUpdate.set(true);
    this.updaterMessage.set(null);
    this.launcherUpdateProgress.set({ stage: 'downloading', received: 0, total: null });
    try {
      await this.ipc.installLauncherUpdate((ev) => {
        this.launcherUpdateProgress.set(ev);
      });
      this.launcherUpdateReadyToRestart.set(true);
      this.launcherUpdateDismissed.set(false);
      this.updaterMessage.set('Actualización instalada. Reinicia el launcher para aplicar los cambios.');
    } catch (err) {
      this.launcherUpdateProgress.set(null);
      this.updaterMessage.set(formatLauncherError(err));
    } finally {
      this.isInstallingLauncherUpdate.set(false);
    }
  }

  async restartLauncher(): Promise<void> {
    await this.ipc.restartLauncher();
  }

  dismissLauncherUpdateBanner(): void {
    this.launcherUpdateDismissed.set(true);
  }

  clearError(appId: string): void {
    this._errors.update(({ [appId]: _removed, ...rest }) => rest);
  }

  private clearTask(appId: string): void {
    this._activeTasks.update(({ [appId]: _removed, ...rest }) => rest);
  }
}
