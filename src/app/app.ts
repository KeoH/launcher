import { Component, OnInit, inject } from '@angular/core';
import { I18nService } from './core/i18n/i18n.service';
import { LauncherStore } from './core/state/launcher.store';
import { AppDetailComponent } from './features/app-detail/app-detail.component';
import { DownloadsComponent } from './features/downloads/downloads.component';
import { LibraryComponent } from './features/library/library.component';
import { SettingsComponent } from './features/settings/settings.component';
import { FundingButtonComponent } from './shared/funding-button/funding-button.component';
import { TitlebarComponent } from './shared/titlebar/titlebar.component';
import { UninstallDialogComponent } from './shared/uninstall-dialog/uninstall-dialog.component';

@Component({
  selector: 'app-root',
  imports: [
    TitlebarComponent,
    FundingButtonComponent,
    UninstallDialogComponent,
    LibraryComponent,
    AppDetailComponent,
    DownloadsComponent,
    SettingsComponent,
  ],
  template: `
    <div class="flex flex-col w-full h-full bg-[var(--bg-app)] text-[var(--text-primary)] overflow-hidden">
      <app-titlebar />

      @if (store.showLauncherUpdateBanner()) {
        @if (store.launcherUpdateReadyToRestart()) {
          <div
            role="status"
            class="shrink-0 flex items-center justify-between gap-3 px-4 py-2 bg-[var(--emerald-dim)] border-b border-[var(--emerald-border)] text-[12px]"
          >
            <span class="text-[var(--emerald)] font-medium">
              {{ i18n.t('banner.updateInstalled') }}
            </span>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                class="px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium bg-[var(--emerald)] text-[#0a0d13] hover:opacity-90 disabled:opacity-50"
                [disabled]="store.activeTasksList().length > 0"
                (click)="store.restartLauncher()"
              >
                {{ i18n.t('banner.restartNow') }}
              </button>
              <button
                type="button"
                [attr.aria-label]="i18n.t('banner.dismissAria')"
                class="px-1.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                (click)="store.dismissLauncherUpdateBanner()"
              >
                ✕
              </button>
            </div>
          </div>
        } @else if (store.isInstallingLauncherUpdate()) {
          <div
            role="status"
            class="shrink-0 flex items-center justify-between gap-3 px-4 py-2 bg-[var(--info-dim)] border-b border-[var(--info-border)] text-[12px]"
          >
            <span class="text-[var(--info)]">
              @if (store.launcherUpdateProgress()?.stage === 'installing') {
                {{ i18n.t('banner.installingUpdate') }}
              } @else if (store.launcherUpdatePercent() !== null) {
                {{ i18n.t('banner.downloadingUpdatePct', { percent: store.launcherUpdatePercent() ?? 0 }) }}
              } @else {
                {{ i18n.t('banner.downloadingUpdate') }}
              }
            </span>
            @if (store.launcherUpdatePercent(); as pct) {
              <div class="w-40 h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden shrink-0">
                <div class="h-full bg-[var(--info)] transition-all" [style.width.%]="pct"></div>
              </div>
            }
          </div>
        } @else if (store.launcherUpdate()?.available) {
          <div
            role="status"
            class="shrink-0 flex items-center justify-between gap-3 px-4 py-2 bg-[var(--accent-dim)] border-b border-[var(--accent-border)] text-[12px]"
          >
            <span class="text-[var(--text-primary)]">
              {{ i18n.t('banner.newVersion') }}
              <strong class="font-mono text-[var(--accent-hover)]">v{{ store.launcherUpdate()?.latest_version }}</strong>
            </span>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                class="px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
                (click)="store.installLauncherUpdate()"
              >
                {{ i18n.t('banner.updateNow') }}
              </button>
              <button
                type="button"
                [attr.aria-label]="i18n.t('banner.dismissAria')"
                class="px-1.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                (click)="store.dismissLauncherUpdateBanner()"
              >
                ✕
              </button>
            </div>
          </div>
        }
      }

      <div class="flex flex-1 min-h-0">
        <!-- Sidebar -->
        <aside class="w-56 shrink-0 flex flex-col bg-[var(--bg-panel)] border-r border-[var(--border-subtle)] p-3">
          <nav [attr.aria-label]="i18n.t('nav.mainAriaLabel')" class="flex flex-col gap-1">
            <button
              type="button"
              class="w-full flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium transition-colors"
              [class]="store.activeSection() === 'library' ? 'bg-[var(--accent-dim)] text-[var(--accent-hover)] border border-[var(--accent-border)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent'"
              (click)="store.navigate('library')"
            >
              <span>{{ i18n.t('nav.library') }}</span>
              @if (store.updatesCount() > 0) {
                <span class="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--amber-dim)] text-[var(--amber)]">
                  {{ store.updatesCount() }}
                </span>
              }
            </button>

            <button
              type="button"
              class="w-full flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium transition-colors"
              [class]="store.activeSection() === 'downloads' ? 'bg-[var(--accent-dim)] text-[var(--accent-hover)] border border-[var(--accent-border)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent'"
              (click)="store.navigate('downloads')"
            >
              <span>{{ i18n.t('nav.downloads') }}</span>
              @if (store.activeTasksList().length > 0) {
                <span class="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--info-dim)] text-[var(--info)]">
                  {{ store.activeTasksList().length }}
                </span>
              }
            </button>

            <button
              type="button"
              class="w-full flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium transition-colors"
              [class]="store.activeSection() === 'settings' ? 'bg-[var(--accent-dim)] text-[var(--accent-hover)] border border-[var(--accent-border)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent'"
              (click)="store.navigate('settings')"
            >
              <span>{{ i18n.t('nav.settings') }}</span>
              @if (store.launcherUpdateReadyToRestart()) {
                <span class="w-2 h-2 rounded-full bg-[var(--emerald)]" [title]="i18n.t('nav.updateReadyTooltip')"></span>
              } @else if (store.launcherUpdate()?.available) {
                <span class="w-2 h-2 rounded-full bg-[var(--accent-hover)]" [title]="i18n.t('nav.updateAvailableTooltip')"></span>
              }
            </button>
          </nav>

          <div class="mt-auto pt-3 border-t border-[var(--border-subtle)] flex flex-col gap-2">
            <app-funding-button popoverId="sidebar-funding-popover" />
            <div class="px-3 text-[10px] font-mono text-[var(--text-muted)]">
              v{{ store.platformInfo()?.launcher_version ?? '0.1.0' }} · Ed25519
            </div>
          </div>
        </aside>

        <!-- Main content -->
        <main class="flex-1 min-w-0 overflow-y-auto studio-scroll">
          @if (store.selectedApp()) {
            <app-detail />
          } @else {
            @switch (store.activeSection()) {
              @case ('library') {
                <app-library />
              }
              @case ('downloads') {
                <app-downloads />
              }
              @case ('settings') {
                <app-settings />
              }
            }
          }
        </main>
      </div>

      <app-uninstall-dialog />
    </div>
  `,
})
export class App implements OnInit {
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);

  ngOnInit(): void {
    void this.store.initialize();
  }
}
