import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LauncherIpcService } from '../ipc/launcher-ipc.service';
import type {
  CatalogFetchResult,
  InstalledApp,
  InstallProgressEvent,
  LauncherConfig,
  LauncherUpdateProgressEvent,
} from '../models/launcher.models';
import { LauncherStore } from './launcher.store';

function makeMockIpc(overrides: Partial<LauncherIpcService> = {}) {
  const catalogResult: CatalogFetchResult = {
    from_cache: false,
    offline: false,
    cached_icons: {},
    catalog: {
      schema_version: 1,
      generated_at: '2026-12-22T00:00:00Z',
      funding: [{ provider: 'kofi', label: 'Ko-fi', url: 'https://ko-fi.com/keoh' }],
      apps: [
        {
          id: 'spritarium',
          name: 'Spritarium',
          tagline: 'Pixel art studio',
          description: 'English pixel art description',
          category: '2D Art',
          i18n: {
            es: {
              tagline: 'Estudio de pixel art',
              description: 'Descripción de pixel art en español',
              category: 'Arte 2D',
            },
          },
          latest_version: '0.2.0',
          min_launcher_version: '0.1.0',
          changelog_url: 'https://github.com/KeoH/Spritarium/releases',
          user_data_identifier: 'com.spritarium.studio',
          icon: { url: '', sha256: '' },
          artifacts: {
            'linux-x86_64': {
              format: 'appimage',
              url: 'https://github.com/KeoH/Spritarium/releases',
              sha256: 'a'.repeat(64),
              size_bytes: 1024,
              executable: 'Spritarium.AppImage',
            },
          },
        },
        {
          id: 'celari',
          name: 'Celari',
          tagline: 'Vector animation studio',
          description: 'English vector description',
          category: 'Vector Animation',
          i18n: {
            es: {
              tagline: 'Estudio de animación vectorial',
              description: 'Descripción vectorial en español',
              category: 'Animación Vectorial',
            },
          },
          latest_version: '0.1.0',
          min_launcher_version: '0.1.0',
          changelog_url: 'https://github.com/KeoH/celari/releases',
          user_data_identifier: 'celari',
          icon: { url: '', sha256: '' },
          artifacts: {
            'linux-x86_64': {
              format: 'appimage',
              url: 'https://github.com/KeoH/celari/releases',
              sha256: 'b'.repeat(64),
              size_bytes: 2048,
              executable: 'Celari.AppImage',
            },
          },
        },
      ],
    },
  };

  const installedSpritarium: InstalledApp = {
    id: 'spritarium',
    version: '0.1.0',
    installed_at: '2026-12-20T00:00:00Z',
    install_dir: '/tmp/spritarium/current',
    executable_rel_path: 'Spritarium.AppImage',
    artifact_sha256: 'c'.repeat(64),
    shortcut_path: null,
    user_data_identifier: 'com.spritarium.studio',
  };

  return {
    isNative: true,
    fetchCatalog: vi.fn().mockResolvedValue(catalogResult),
    getInstalledApps: vi.fn().mockResolvedValue({ spritarium: installedSpritarium }),
    getSettings: vi.fn().mockResolvedValue({
      custom_install_dir: null,
      minimize_to_tray: true,
      autostart: false,
      catalog_url_override: null,
      language: 'en',
    }),
    updateSettings: vi.fn((cfg: LauncherConfig) => Promise.resolve(cfg)),
    getCacheStats: vi.fn().mockResolvedValue({
      downloads_bytes: 0,
      icons_bytes: 0,
      total_bytes: 0,
    }),
    getPlatformInfo: vi.fn().mockResolvedValue({
      platform_key: 'linux-x86_64',
      os: 'linux',
      arch: 'x86_64',
      launcher_version: '0.1.0',
      default_install_dir: '/tmp/apps',
      effective_install_dir: '/tmp/apps',
      effective_catalog_url: 'https://keoh.github.io/suite-catalog',
    }),
    installOrUpdateApp: vi.fn(),
    cancelTask: vi.fn().mockResolvedValue(undefined),
    uninstallApp: vi.fn().mockResolvedValue(undefined),
    launchApp: vi.fn().mockResolvedValue(undefined),
    openAppFolder: vi.fn().mockResolvedValue(undefined),
    openExternalUrl: vi.fn().mockResolvedValue(undefined),
    resolveIconSrc: vi.fn().mockReturnValue(null),
    listenRefreshEvent: vi.fn().mockResolvedValue(null),
    checkLauncherUpdate: vi.fn().mockResolvedValue({
      available: false,
      current_version: '0.1.0',
      latest_version: null,
      notes: null,
      pub_date: null,
    }),
    installLauncherUpdate: vi.fn().mockResolvedValue(undefined),
    restartLauncher: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('LauncherStore', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    TestBed.resetTestingModule();
  });

  it('initializes catalog, detects update_available, and filters apps', async () => {
    const mockIpc = makeMockIpc();
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.initialize();

    expect(store.apps().length).toBe(2);
    expect(store.updatesCount()).toBe(1);
    expect(store.installedCount()).toBe(1);

    const spritarium = store.apps().find((a) => a.app.id === 'spritarium');
    expect(spritarium?.state.kind).toBe('update_available');

    store.activeFilter.set('updates');
    expect(store.filteredApps().map((a) => a.app.id)).toEqual(['spritarium']);

    store.activeFilter.set('all');
    store.searchQuery.set('vector');
    expect(store.filteredApps().map((a) => a.app.id)).toEqual(['celari']);
  });

  it('handles install progress events and marks retry-only error when app is running', async () => {
    let emitEvent: ((ev: InstallProgressEvent) => void) | null = null;
    const mockIpc = makeMockIpc({
      installOrUpdateApp: vi.fn((_appId: string, cb: (ev: InstallProgressEvent) => void) => {
        emitEvent = cb;
        cb({ stage: 'downloading', received: 50, total: 100, bytes_per_sec: 100 });
        return Promise.reject({ code: 'app_is_running', details: { app_id: 'spritarium' } });
      }),
    });
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.initialize();

    await store.installOrUpdate('spritarium');
    expect(emitEvent).not.toBeNull();
    const spritarium = store.apps().find((a) => a.app.id === 'spritarium');
    expect(spritarium?.state.kind).toBe('error');
    if (spritarium?.state.kind === 'error') {
      expect(spritarium.state.canRetryInstallOnly).toBe(true);
    }
  });

  it('uninstalls apps cleanly and opens funding links', async () => {
    const mockIpc = makeMockIpc();
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.initialize();

    await store.confirmUninstall('spritarium', false);
    expect(mockIpc.uninstallApp).toHaveBeenCalledWith('spritarium', false);
    expect(store.installedCount()).toBe(0);

    await store.openFundingLink(store.fundingLinks()[0]);
    expect(mockIpc.openExternalUrl).toHaveBeenCalledWith('https://ko-fi.com/keoh');
  });

  it('detects launcher update on silent startup check and shows banner', async () => {
    const mockIpc = makeMockIpc({
      checkLauncherUpdate: vi.fn().mockResolvedValue({
        available: true,
        current_version: '0.1.0',
        latest_version: '0.2.0',
        notes: 'Mejoras de estabilidad',
        pub_date: '2026-12-23T00:00:00Z',
      }),
    });
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.initialize();
    await Promise.resolve();

    expect(mockIpc.checkLauncherUpdate).toHaveBeenCalledTimes(1);
    expect(store.launcherUpdate()?.latest_version).toBe('0.2.0');
    expect(store.showLauncherUpdateBanner()).toBe(true);

    store.dismissLauncherUpdateBanner();
    expect(store.showLauncherUpdateBanner()).toBe(false);
  });

  it('swallows updater_unavailable on silent check but shows it on manual check', async () => {
    const mockIpc = makeMockIpc({
      checkLauncherUpdate: vi
        .fn()
        .mockRejectedValue({ code: 'updater_unavailable', details: 'sin pubkey' }),
    });
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.checkLauncherUpdate({ silent: true });
    expect(store.updaterMessage()).toBeNull();

    await store.checkLauncherUpdate();
    expect(store.updaterMessage()).toContain('auto-updater');
  });

  it('switches language reactively across catalog metadata, search, and updater messages', async () => {
    const mockIpc = makeMockIpc({
      checkLauncherUpdate: vi
        .fn()
        .mockRejectedValue({ code: 'updater_unavailable', details: 'missing pubkey' }),
    });
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.initialize();

    expect(store.i18n.language()).toBe('en');
    expect(store.apps().find((a) => a.app.id === 'spritarium')?.tagline).toBe('Pixel art studio');
    expect(store.apps().find((a) => a.app.id === 'spritarium')?.description).toBe(
      'English pixel art description',
    );
    expect(store.apps().find((a) => a.app.id === 'spritarium')?.category).toBe('2D Art');

    await store.checkLauncherUpdate();
    expect(store.updaterMessage()).toContain('auto-updater');

    await store.setLanguage('es');
    expect(mockIpc.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ language: 'es' }),
    );
    expect(store.i18n.language()).toBe('es');
    expect(store.apps().find((a) => a.app.id === 'spritarium')?.tagline).toBe(
      'Estudio de pixel art',
    );
    expect(store.apps().find((a) => a.app.id === 'spritarium')?.description).toBe(
      'Descripción de pixel art en español',
    );
    expect(store.apps().find((a) => a.app.id === 'spritarium')?.category).toBe('Arte 2D');
    expect(store.updaterMessage()).toContain('auto-actualizador');

    store.searchQuery.set('animación vectorial');
    expect(store.filteredApps().map((a) => a.app.id)).toEqual(['celari']);
  });

  it('tracks launcher update download progress, marks ready to restart, and restarts', async () => {
    const mockIpc = makeMockIpc({
      installLauncherUpdate: vi.fn((cb: (ev: LauncherUpdateProgressEvent) => void) => {
        cb({ stage: 'downloading', received: 50, total: 200 });
        expect(TestBed.inject(LauncherStore).launcherUpdatePercent()).toBe(25);
        cb({ stage: 'installing' });
        cb({ stage: 'completed' });
        return Promise.resolve();
      }),
    });
    TestBed.configureTestingModule({
      providers: [LauncherStore, { provide: LauncherIpcService, useValue: mockIpc }],
    });
    const store = TestBed.inject(LauncherStore);
    await store.installLauncherUpdate();

    expect(store.launcherUpdateReadyToRestart()).toBe(true);
    expect(store.showLauncherUpdateBanner()).toBe(true);
    expect(store.isInstallingLauncherUpdate()).toBe(false);

    await store.restartLauncher();
    expect(mockIpc.restartLauncher).toHaveBeenCalledTimes(1);
  });
});
