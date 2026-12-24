import { Component, inject, signal } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { LauncherStore } from '../../core/state/launcher.store';
import { formatBytes } from '../../core/utils/semver';

@Component({
  selector: 'app-settings',
  template: `
    <div class="p-6 max-w-4xl mx-auto">
      <h1 class="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
        {{ i18n.t('settings.title') }}
      </h1>
      <p class="text-[12px] text-[var(--text-secondary)] mt-0.5 mb-6">
        {{ i18n.t('settings.subtitle') }}
      </p>

      <div class="flex flex-col gap-4">
        <!-- Language -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
            {{ i18n.t('settings.languageTitle') }}
          </h2>
          <p class="text-[11px] text-[var(--text-muted)] mb-3">
            {{ i18n.t('settings.languageSubtitle') }}
          </p>
          <fieldset class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-0 p-0 m-0">
            <legend class="sr-only">{{ i18n.t('settings.languageGroupLabel') }}</legend>
            <label
              class="flex items-center gap-3 p-3 rounded-[var(--radius-md)] border cursor-pointer transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent-hover)] has-[:focus-visible]:outline-offset-2"
              [class]="i18n.language() === 'en' ? 'border-[var(--accent)] bg-[var(--accent-dim)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'"
            >
              <input
                type="radio"
                name="launcher-language"
                value="en"
                class="sr-only"
                [checked]="i18n.language() === 'en'"
                (change)="store.setLanguage('en')"
              />
              <span class="font-mono text-[12px] font-bold text-[var(--accent-hover)] bg-[var(--bg-panel)] px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)]">
                EN
              </span>
              <span class="flex flex-col min-w-0">
                <strong class="text-[12px] font-semibold text-[var(--text-primary)]">
                  {{ i18n.t('settings.englishName') }}
                </strong>
                <small class="text-[11px] text-[var(--text-secondary)]">
                  {{ i18n.t('settings.englishTag') }}
                </small>
              </span>
            </label>

            <label
              class="flex items-center gap-3 p-3 rounded-[var(--radius-md)] border cursor-pointer transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent-hover)] has-[:focus-visible]:outline-offset-2"
              [class]="i18n.language() === 'es' ? 'border-[var(--accent)] bg-[var(--accent-dim)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'"
            >
              <input
                type="radio"
                name="launcher-language"
                value="es"
                class="sr-only"
                [checked]="i18n.language() === 'es'"
                (change)="store.setLanguage('es')"
              />
              <span class="font-mono text-[12px] font-bold text-[var(--accent-hover)] bg-[var(--bg-panel)] px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)]">
                ES
              </span>
              <span class="flex flex-col min-w-0">
                <strong class="text-[12px] font-semibold text-[var(--text-primary)]">
                  {{ i18n.t('settings.spanishName') }}
                </strong>
                <small class="text-[11px] text-[var(--text-secondary)]">
                  {{ i18n.t('settings.spanishTag') }}
                </small>
              </span>
            </label>
          </fieldset>
        </section>

        <!-- Install dir -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            {{ i18n.t('settings.installDirTitle') }}
          </h2>
          <div class="flex flex-wrap items-center gap-2">
            <code class="flex-1 min-w-0 truncate px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)]">
              {{ store.platformInfo()?.effective_install_dir ?? '—' }}
            </code>
            <button
              type="button"
              class="px-3 py-2 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] transition-colors"
              (click)="store.pickInstallDir()"
            >
              {{ i18n.t('settings.changeBtn') }}
            </button>
            @if (store.config().custom_install_dir) {
              <button
                type="button"
                class="px-3 py-2 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                (click)="store.updateSettings({ custom_install_dir: null })"
              >
                {{ i18n.t('settings.resetBtn') }}
              </button>
            }
          </div>
        </section>

        <!-- System -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            {{ i18n.t('settings.systemTitle') }}
          </h2>
          <div class="flex flex-col gap-3">
            <label class="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div class="text-[12px] text-[var(--text-primary)]">{{ i18n.t('settings.autostartTitle') }}</div>
                <div class="text-[11px] text-[var(--text-muted)]">{{ i18n.t('settings.autostartDesc') }}</div>
              </div>
              <input
                type="checkbox"
                [checked]="store.config().autostart"
                (change)="store.updateSettings({ autostart: $any($event.target).checked })"
              />
            </label>
            <label class="flex items-center justify-between gap-4 cursor-pointer pt-3 border-t border-[var(--border-subtle)]">
              <div>
                <div class="text-[12px] text-[var(--text-primary)]">{{ i18n.t('settings.minimizeToTrayTitle') }}</div>
                <div class="text-[11px] text-[var(--text-muted)]">{{ i18n.t('settings.minimizeToTrayDesc') }}</div>
              </div>
              <input
                type="checkbox"
                [checked]="store.config().minimize_to_tray"
                (change)="store.updateSettings({ minimize_to_tray: $any($event.target).checked })"
              />
            </label>
          </div>
        </section>

        <!-- Remote catalog -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
            {{ i18n.t('settings.catalogTitle') }}
          </h2>
          <p class="text-[11px] text-[var(--text-muted)] mb-3">
            {{ i18n.t('settings.catalogDescPrefix') }} <code class="font-mono">http://127.0.0.1:4321</code>{{ i18n.t('settings.catalogDescSuffix') }}
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <input
              type="url"
              placeholder="https://keoh.github.io/suite-catalog"
              class="flex-1 min-w-60 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] font-mono text-[var(--text-primary)]"
              [value]="catalogOverride()"
              (input)="catalogOverride.set($any($event.target).value)"
            />
            <button
              type="button"
              class="px-3 py-2 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]"
              (click)="saveCatalogOverride()"
            >
              {{ i18n.t('settings.saveAndSync') }}
            </button>
          </div>
        </section>

        <!-- Cache & Launcher -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
              {{ i18n.t('settings.cacheTitle') }}
            </h2>
            <p class="text-[11px] text-[var(--text-muted)] mb-3">
              {{ i18n.t('settings.cacheSubtitle') }}
            </p>
            <div class="flex items-center justify-between">
              <span class="font-mono text-[13px] text-[var(--text-primary)]">
                {{ formatBytes(store.cacheStats().total_bytes) }}
              </span>
              <button
                type="button"
                class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]"
                (click)="store.clearCache()"
              >
                {{ i18n.t('settings.clearCache') }}
              </button>
            </div>
          </section>

          <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
              KeoH Game Suite Launcher
            </h2>
            <p class="text-[11px] font-mono text-[var(--text-muted)] mb-3">
              {{ i18n.t('settings.versionLabel', { version: store.platformInfo()?.launcher_version ?? '0.1.0' }) }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] disabled:opacity-50"
                [disabled]="store.isCheckingLauncherUpdate() || store.isInstallingLauncherUpdate()"
                (click)="store.checkLauncherUpdate()"
              >
                {{ store.isCheckingLauncherUpdate() ? i18n.t('settings.checkingUpdates') : i18n.t('settings.checkUpdates') }}
              </button>
              @if (store.launcherUpdateReadyToRestart()) {
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--emerald)] text-[#0a0d13] hover:opacity-90 disabled:opacity-50"
                  [disabled]="store.activeTasksList().length > 0"
                  (click)="store.restartLauncher()"
                >
                  {{ i18n.t('settings.restartToApply') }}
                </button>
              } @else if (store.launcherUpdate()?.available) {
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  [disabled]="store.isInstallingLauncherUpdate()"
                  (click)="store.installLauncherUpdate()"
                >
                  @if (store.isInstallingLauncherUpdate()) {
                    @if (store.launcherUpdateProgress()?.stage === 'installing') {
                      {{ i18n.t('settings.installing') }}
                    } @else if (store.launcherUpdatePercent() !== null) {
                      {{ i18n.t('settings.downloadingPct', { percent: store.launcherUpdatePercent() ?? 0 }) }}
                    } @else {
                      {{ i18n.t('settings.downloading') }}
                    }
                  } @else {
                    {{ i18n.t('settings.installVersion', { version: store.launcherUpdate()?.latest_version ?? '' }) }}
                  }
                </button>
              }
            </div>
            @if (store.updaterMessage(); as msg) {
              <p class="text-[11px] text-[var(--text-secondary)] mt-2">{{ msg }}</p>
            }
            @if (store.launcherUpdate()?.notes; as notes) {
              <pre class="mt-2 max-h-28 overflow-y-auto studio-scroll p-2 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)] whitespace-pre-wrap">{{ notes }}</pre>
            }
          </section>
        </div>

        <!-- Support / Donations -->
        @if (store.fundingLinks().length > 0) {
          <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
              {{ i18n.t('settings.supportTitle') }}
            </h2>
            <p class="text-[12px] text-[var(--text-secondary)] mb-3">
              {{ i18n.t('settings.supportDesc') }}
            </p>
            <div class="flex flex-wrap gap-2">
              @for (link of store.fundingLinks(); track link.url) {
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                  (click)="store.openFundingLink(link)"
                >
                  {{ link.label }} ↗
                </button>
              }
            </div>
          </section>
        }
      </div>
    </div>
  `,
})
export class SettingsComponent {
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);
  protected readonly formatBytes = formatBytes;
  protected readonly catalogOverride = signal(this.store.config().catalog_url_override ?? '');

  protected async saveCatalogOverride(): Promise<void> {
    const trimmed = this.catalogOverride().trim();
    await this.store.updateSettings({
      catalog_url_override: trimmed.length > 0 ? trimmed : null,
    });
    await this.store.refreshCatalog(true);
  }
}
