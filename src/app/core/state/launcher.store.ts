import { Injectable, computed, inject, signal } from '@angular/core';
import { I18nService, normalizeLanguage, type AppLanguage } from '../i18n/i18n.service';
import { EN_TRANSLATIONS } from '../i18n/translations.en';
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

type UpdaterStatus =
  | { kind: 'available'; version: string }
  | { kind: 'up_to_date'; version: string }
  | { kind: 'installed_restart' }
  | { kind: 'error'; error: unknown };

export function formatLauncherError(err: unknown, i18n?: I18nService): string {
  const tr = (key: keyof typeof EN_TRANSLATIONS, params?: Record<string, string | number>) => {
    if (i18n) {
      return i18n.t(key, params);
    }
    let text: string = EN_TRANSLATIONS[key];
    if (params) {
      text = text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) =>
        Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match,
      );
    }
    return text;
  };

  if (!err || typeof err !== 'object') {
    return typeof err === 'string' ? err : tr('errors.unexpected');
  }
  const payload = err as LauncherErrorPayload;
  const details = payload.details !== undefined && payload.details !== null ? String(payload.details) : '';

  switch (payload.code) {
    case 'invalid_catalog_signature':
      return tr('errors.invalid_catalog_signature');
    case 'checksum_mismatch':
      return tr('errors.checksum_mismatch');
    case 'app_is_running':
      return tr('errors.app_is_running');
    case 'cancelled':
      return tr('errors.cancelled');
    case 'unsupported_platform':
      return tr('errors.unsupported_platform', { details });
    case 'updater_unavailable':
      return tr('errors.updater_unavailable');
    case 'network':
      return tr('errors.network', { details });
    case 'io':
      return tr('errors.io', { details });
    case 'invalid_catalog':
      return tr('errors.invalid_catalog', { details });
    case 'app_not_found':
      return tr('errors.app_not_found', { details });
    case 'not_installed':
      return tr('errors.not_installed', { details });
    case 'task_already_running':
      return tr('errors.task_already_running', { details });
    case 'unsafe_archive_path':
      return tr('errors.unsafe_archive_path');
    default:
      return details || payload.code || tr('errors.unexpected');
  }
}

@Injectable({ providedIn: 'root' })
export class LauncherStore {
  private readonly ipc = inject(LauncherIpcService);
  readonly i18n = inject(I18nService);

  private readonly _catalogApps = signal<CatalogApp[]>([]);
  private readonly _fundingLinks = signal<FundingLink[]>([]);
  private readonly _cachedIcons = signal<Record<string, string>>({});
  private readonly _installed = signal<Record<string, InstalledApp>>({});
  private readonly _activeTasks = signal<Record<string, InstallProgressEvent>>({});
  private readonly _errors = signal<Record<string, { error: unknown; canRetryInstallOnly: boolean }>>(
    {},
  );
  private readonly _catalogErrorRaw = signal<unknown | null>(null);
  private readonly _updaterStatus = signal<UpdaterStatus | null>(null);

  readonly isLoadingCatalog = signal(false);
  readonly isOffline = signal(false);
  readonly fromCache = signal(false);
  readonly catalogError = computed<string | null>(() => {
    const raw = this._catalogErrorRaw();
    return raw === null ? null : formatLauncherError(raw, this.i18n);
  });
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
    language: 'en',
  });
  readonly cacheStats = signal<CacheStats>({
    downloads_bytes: 0,
    icons_bytes: 0,
    total_bytes: 0,
  });
  readonly platformInfo = signal<PlatformInfo | null>(null);
  readonly launcherUpdate = signal<LauncherUpdateInfo | null>(null);
  readonly updaterMessage = computed<string | null>(() => {
    const status = this._updaterStatus();
    if (!status) return null;
    switch (status.kind) {
      case 'available':
        return this.i18n.t('updater.newVersionAvailable', { version: status.version });
      case 'up_to_date':
        return this.i18n.t('updater.upToDate', { version: status.version });
      case 'installed_restart':
        return this.i18n.t('updater.installedRestart');
      case 'error':
        return formatLauncherError(status.error, this.i18n);
    }
  });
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
      const localized = this.i18n.resolveCatalogApp(app);
      const inst = installedMap[app.id] ?? null;
      const task = tasksMap[app.id];
      const err = errorsMap[app.id];
      const artifact = app.artifacts[platformKey] ?? null;
      const iconSrc = this.ipc.resolveIconSrc(iconsMap[app.id]);

      let state: AppViewState;
      if (task && task.stage !== 'completed' && task.stage !== 'failed') {
        state = { kind: 'busy', event: task };
      } else if (err) {
        state = {
          kind: 'error',
          message: formatLauncherError(err.error, this.i18n),
          canRetryInstallOnly: err.canRetryInstallOnly,
        };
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

      return {
        app,
        tagline: localized.tagline,
        description: localized.description,
        category: localized.category,
        iconSrc,
        artifact,
        state,
        installed: inst,
      };
    });
  });

  readonly filteredApps = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filter = this.activeFilter();

    return this.apps().filter((vm) => {
      const matchesQuery =
        !q ||
        vm.app.name.toLowerCase().includes(q) ||
        vm.tagline.toLowerCase().includes(q) ||
        vm.category.toLowerCase().includes(q);
      if (!matchesQuery) return false;
      if (filter === 'installed') return vm.installed !== null;
      if (filter === 'updates') return vm.state.kind === 'update_available';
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
      .map((app) => {
        const err = errors[app.id];
        return {
          app,
          task: tasks[app.id] ?? null,
          error: err
            ? {
                message: formatLauncherError(err.error, this.i18n),
                canRetryInstallOnly: err.canRetryInstallOnly,
              }
            : null,
          iconSrc: this.ipc.resolveIconSrc(this._cachedIcons()[app.id]),
        };
      });
  });

  readonly selectedApp = computed<AppCardViewModel | null>(() => {
    const id = this.selectedAppId();
    if (!id) return null;
    return this.apps().find((vm) => vm.app.id === id) ?? null;
  });

  async initialize(): Promise<void> {
    this.isLoadingCatalog.set(true);
    this._catalogErrorRaw.set(null);
    try {
      const [platform, settings, installed, cache] = await Promise.all([
        this.ipc.getPlatformInfo(),
        this.ipc.getSettings(),
        this.ipc.getInstalledApps(),
        this.ipc.getCacheStats(),
      ]);
      const lang = normalizeLanguage(settings.language);
      this.platformInfo.set(platform);
      this.config.set({ ...settings, language: lang });
      this.i18n.setLanguage(lang);
      this._installed.set(installed);
      this.cacheStats.set(cache);

      await this.refreshCatalog(false);
    } catch (err) {
      this._catalogErrorRaw.set(err);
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
    this._catalogErrorRaw.set(null);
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
      this._catalogErrorRaw.set(err);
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
          error: err,
          canRetryInstallOnly: payload?.code === 'app_is_running' || payload?.code === 'io',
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
          error: err,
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
          error: err,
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

  async setLanguage(lang: AppLanguage): Promise<void> {
    this.i18n.setLanguage(lang);
    await this.updateSettings({ language: lang });
  }

  async updateSettings(patch: Partial<LauncherConfig>): Promise<void> {
    const next: LauncherConfig = { ...this.config(), ...patch };
    const saved = await this.ipc.updateSettings(next);
    const normalizedLang = normalizeLanguage(saved.language);
    this.config.set({ ...saved, language: normalizedLang });
    this.i18n.setLanguage(normalizedLang);
    const info = await this.ipc.getPlatformInfo();
    this.platformInfo.set(info);
  }

  async pickInstallDir(): Promise<void> {
    const dir = await this.ipc.pickDirectory(
      this.config().custom_install_dir ?? this.platformInfo()?.default_install_dir,
      this.i18n.t('settings.pickDirTitle'),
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
      this._updaterStatus.set(null);
    }
    try {
      const info = await this.ipc.checkLauncherUpdate();
      if (info.available) {
        this.launcherUpdate.set(info);
        this.launcherUpdateDismissed.set(false);
        this._updaterStatus.set({ kind: 'available', version: info.latest_version ?? '' });
      } else if (!silent) {
        this.launcherUpdate.set(info);
        this._updaterStatus.set({ kind: 'up_to_date', version: info.current_version });
      }
    } catch (err) {
      if (!silent) {
        this._updaterStatus.set({ kind: 'error', error: err });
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
    this._updaterStatus.set(null);
    this.launcherUpdateProgress.set({ stage: 'downloading', received: 0, total: null });
    try {
      await this.ipc.installLauncherUpdate((ev) => {
        this.launcherUpdateProgress.set(ev);
      });
      this.launcherUpdateReadyToRestart.set(true);
      this.launcherUpdateDismissed.set(false);
      this._updaterStatus.set({ kind: 'installed_restart' });
    } catch (err) {
      this.launcherUpdateProgress.set(null);
      this._updaterStatus.set({ kind: 'error', error: err });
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
