import { Injectable } from '@angular/core';
import { Channel, convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { disable as disableAutostart, enable as enableAutostart } from '@tauri-apps/plugin-autostart';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { LANGUAGE_STORAGE_KEY, normalizeLanguage } from '../i18n/i18n.service';
import type {
  CacheStats,
  CatalogFetchResult,
  InstalledApp,
  InstallProgressEvent,
  LauncherConfig,
  LauncherUpdateInfo,
  LauncherUpdateProgressEvent,
  PlatformInfo,
} from '../models/launcher.models';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const MOCK_CATALOG_RESULT: CatalogFetchResult = {
  from_cache: false,
  offline: false,
  cached_icons: {},
  catalog: {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    funding: [],
    apps: [
      {
        id: 'spritarium',
        name: 'Spritarium',
        tagline: 'Pixel art and sprite animation studio',
        description:
          'Frame-by-frame pixel art and animation with non-destructive layers, matrix timeline, hitboxes, sockets, 9-slice, Sprite Sheets + JSON export, and an MCP server.',
        category: '2D Art',
        i18n: {
          es: {
            tagline: 'Estudio de pixel art y animación de sprites',
            description:
              'Pixel art y animación por fotogramas con capas no destructivas, timeline matricial, hitboxes, sockets, 9-slice, Sprite Sheets + JSON y servidor MCP.',
            category: 'Arte 2D',
          },
        },
        latest_version: '0.1.0',
        min_launcher_version: '0.1.0',
        changelog_url: 'https://github.com/KeoH/Spritarium/releases',
        user_data_identifier: 'com.spritarium.studio',
        icon: { url: '', sha256: '' },
        artifacts: {
          'linux-x86_64': {
            format: 'appimage',
            url: 'https://github.com/KeoH/Spritarium/releases',
            sha256: '0'.repeat(64),
            size_bytes: 28_400_000,
            executable: 'Spritarium.AppImage',
          },
        },
      },
      {
        id: 'animatron',
        name: 'Animatron',
        tagline: '2D skeletal animation editor',
        description:
          'Cutout and mesh animation for games with a Rust core compiled to zero-copy WebAssembly and WebGL2.',
        category: '2D Animation',
        i18n: {
          es: {
            tagline: 'Editor de animación esquelética 2D',
            description:
              'Animación cutout y mesh para videojuegos con núcleo Rust compilado a WebAssembly zero-copy y WebGL2.',
            category: 'Animación 2D',
          },
        },
        latest_version: '0.1.0',
        min_launcher_version: '0.1.0',
        changelog_url: 'https://github.com/KeoH/Animatron/releases',
        user_data_identifier: 'dev.animatron.editor',
        icon: { url: '', sha256: '' },
        artifacts: {
          'linux-x86_64': {
            format: 'appimage',
            url: 'https://github.com/KeoH/Animatron/releases',
            sha256: '0'.repeat(64),
            size_bytes: 31_200_000,
            executable: 'Animatron.AppImage',
          },
        },
      },
      {
        id: 'celari',
        name: 'Celari',
        tagline: '2D vector animation studio',
        description:
          'Bézier vector tools, keyframe timeline, classic tweens, audio sync, and a headless CLI/MCP written in Rust with vello.',
        category: 'Vector Animation',
        i18n: {
          es: {
            tagline: 'Estudio de animación vectorial 2D',
            description:
              'Herramientas vectoriales Bézier, timeline con keyframes, interpolaciones clásicas, audio y CLI/MCP headless escrito en Rust con vello.',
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
            sha256: '0'.repeat(64),
            size_bytes: 24_800_000,
            executable: 'Celari.AppImage',
          },
        },
      },
      {
        id: 'divyr',
        name: 'Divyr Studio',
        tagline: 'DIV-inspired 2D/2.5D/3D engine & IDE',
        description:
          'Python 3.12+ runtime with Raylib and Pymunk/Rapier3D physics paired with a native Rust IDE (egui) featuring an FPG editor, pixel art, tilemaps, and an IPC inspector.',
        category: 'Engine & IDE',
        i18n: {
          es: {
            tagline: 'Motor 2D/2.5D/3D e IDE inspirado en DIV',
            description:
              'Runtime Python 3.12+ con Raylib y físicas Pymunk/Rapier3D junto a un IDE nativo en Rust (egui) con editor FPG, pixel art, tilemaps e inspector IPC.',
            category: 'Motor e IDE',
          },
        },
        latest_version: '0.11.1',
        min_launcher_version: '0.1.0',
        changelog_url: 'https://github.com/KeoH',
        user_data_identifier: 'divyr-studio',
        icon: { url: '', sha256: '' },
        artifacts: {
          'linux-x86_64': {
            format: 'appimage',
            url: 'https://github.com/KeoH',
            sha256: '0'.repeat(64),
            size_bytes: 42_500_000,
            executable: 'DivyrStudio.AppImage',
          },
        },
      },
    ],
  },
};

@Injectable({ providedIn: 'root' })
export class LauncherIpcService {
  readonly isNative = isTauriRuntime();

  fetchCatalog(forceRefresh = false): Promise<CatalogFetchResult> {
    if (!this.isNative) {
      return Promise.resolve(MOCK_CATALOG_RESULT);
    }
    return invoke<CatalogFetchResult>('fetch_catalog', { forceRefresh });
  }

  getInstalledApps(): Promise<Record<string, InstalledApp>> {
    if (!this.isNative) {
      return Promise.resolve({});
    }
    return invoke<Record<string, InstalledApp>>('get_installed_apps');
  }

  installOrUpdateApp(
    appId: string,
    onEvent: (event: InstallProgressEvent) => void,
  ): Promise<InstalledApp> {
    if (!this.isNative) {
      return Promise.reject({
        code: 'unsupported_platform',
        details: 'Real installation is only available in the Tauri desktop app.',
      });
    }
    const channel = new Channel<InstallProgressEvent>();
    channel.onmessage = onEvent;
    return invoke<InstalledApp>('install_or_update_app', {
      appId,
      onProgress: channel,
    });
  }

  cancelTask(appId: string): Promise<void> {
    if (!this.isNative) return Promise.resolve();
    return invoke('cancel_task', { appId });
  }

  uninstallApp(appId: string, purgeUserData: boolean): Promise<void> {
    if (!this.isNative) return Promise.resolve();
    return invoke('uninstall_app', { appId, purgeUserData });
  }

  launchApp(appId: string): Promise<void> {
    if (!this.isNative) return Promise.resolve();
    return invoke('launch_app', { appId });
  }

  openAppFolder(appId: string): Promise<void> {
    if (!this.isNative) return Promise.resolve();
    return invoke('open_app_folder', { appId });
  }

  getSettings(): Promise<LauncherConfig> {
    if (!this.isNative) {
      let savedLang: string | null = null;
      try {
        if (typeof localStorage !== 'undefined') {
          savedLang = localStorage.getItem(LANGUAGE_STORAGE_KEY);
        }
      } catch {
        savedLang = null;
      }
      return Promise.resolve({
        custom_install_dir: null,
        minimize_to_tray: true,
        autostart: false,
        catalog_url_override: null,
        language: normalizeLanguage(savedLang),
      });
    }
    return invoke<LauncherConfig>('get_settings');
  }

  async updateSettings(newConfig: LauncherConfig): Promise<LauncherConfig> {
    if (!this.isNative) return newConfig;
    const saved = await invoke<LauncherConfig>('update_settings', { newConfig });
    try {
      if (saved.autostart) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
    } catch {
      // Autostart may be unavailable in some sandboxed sessions
    }
    return saved;
  }

  getCacheStats(): Promise<CacheStats> {
    if (!this.isNative) {
      return Promise.resolve({ downloads_bytes: 0, icons_bytes: 0, total_bytes: 0 });
    }
    return invoke<CacheStats>('get_cache_stats');
  }

  clearCache(): Promise<CacheStats> {
    if (!this.isNative) {
      return Promise.resolve({ downloads_bytes: 0, icons_bytes: 0, total_bytes: 0 });
    }
    return invoke<CacheStats>('clear_cache');
  }

  getPlatformInfo(): Promise<PlatformInfo> {
    if (!this.isNative) {
      return Promise.resolve({
        platform_key: 'linux-x86_64',
        os: 'linux',
        arch: 'x86_64',
        launcher_version: '0.1.0',
        default_install_dir: '~/.local/share/dev.fmanzano.gamesuite/apps',
        effective_install_dir: '~/.local/share/dev.fmanzano.gamesuite/apps',
        effective_catalog_url: 'https://keoh.github.io/suite-catalog',
      });
    }
    return invoke<PlatformInfo>('get_platform_info');
  }

  checkLauncherUpdate(): Promise<LauncherUpdateInfo> {
    if (!this.isNative) {
      return Promise.resolve({
        available: false,
        current_version: '0.1.0',
        latest_version: null,
        notes: 'Browser dev preview',
        pub_date: null,
      });
    }
    return invoke<LauncherUpdateInfo>('check_launcher_update');
  }

  installLauncherUpdate(
    onEvent: (event: LauncherUpdateProgressEvent) => void,
  ): Promise<void> {
    if (!this.isNative) {
      return Promise.reject({
        code: 'updater_unavailable',
        details: 'Only available in the Tauri desktop app.',
      });
    }
    const channel = new Channel<LauncherUpdateProgressEvent>();
    channel.onmessage = onEvent;
    return invoke<void>('install_launcher_update', { onProgress: channel });
  }

  restartLauncher(): Promise<void> {
    if (!this.isNative) return Promise.resolve();
    return invoke<void>('restart_launcher');
  }

  async pickDirectory(defaultPath?: string, title = 'Select install folder'): Promise<string | null> {
    if (!this.isNative) return null;
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath,
      title,
    });
    return typeof selected === 'string' ? selected : null;
  }

  openExternalUrl(url: string): Promise<void> {
    if (!this.isNative) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return Promise.resolve();
    }
    return openUrl(url);
  }

  resolveIconSrc(localPath: string | undefined): string | null {
    if (!localPath || !this.isNative) return null;
    return convertFileSrc(localPath);
  }

  async listenRefreshEvent(handler: () => void): Promise<UnlistenFn | null> {
    if (!this.isNative) return null;
    return listen('suite://refresh-catalog', () => handler());
  }

  async minimizeWindow(): Promise<void> {
    if (!this.isNative) return;
    await getCurrentWindow().minimize();
  }

  async toggleMaximizeWindow(): Promise<void> {
    if (!this.isNative) return;
    await getCurrentWindow().toggleMaximize();
  }

  async closeWindow(): Promise<void> {
    if (!this.isNative) return;
    await getCurrentWindow().close();
  }
}
