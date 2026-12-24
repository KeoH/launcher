import { Component, inject } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { LauncherIpcService } from '../../core/ipc/launcher-ipc.service';
import { LauncherStore } from '../../core/state/launcher.store';

@Component({
  selector: 'app-titlebar',
  template: `
    <header
      class="h-10 shrink-0 flex items-center justify-between px-3 bg-[#0a0d13] border-b border-[var(--border-subtle)] select-none"
      data-tauri-drag-region
    >
      <div class="flex items-center gap-2.5 min-w-0" data-tauri-drag-region>
        <img src="app-icon.svg" alt="" class="w-5 h-5 shrink-0 pointer-events-none" />
        <span class="font-semibold text-[13px] tracking-tight text-[var(--text-primary)] truncate pointer-events-none">
          KeoH Game Suite
        </span>
        @if (store.platformInfo(); as info) {
          <span class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-subtle)] pointer-events-none">
            {{ info.platform_key }}
          </span>
        }
        @if (store.isOffline()) {
          <span class="text-[11px] px-2 py-0.5 rounded-full bg-[var(--amber-dim)] text-[var(--amber)] border border-[var(--amber-border)] pointer-events-none">
            {{ i18n.t('titlebar.offlineMode') }}
          </span>
        }
      </div>

      @if (ipc.isNative) {
        <div class="flex items-center gap-1">
          <button
            type="button"
            [attr.aria-label]="i18n.t('titlebar.minimize')"
            class="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
            (click)="ipc.minimizeWindow()"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
            </svg>
          </button>
          <button
            type="button"
            [attr.aria-label]="i18n.t('titlebar.maximize')"
            class="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
            (click)="ipc.toggleMaximizeWindow()"
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.3" />
            </svg>
          </button>
          <button
            type="button"
            [attr.aria-label]="i18n.t('titlebar.close')"
            class="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--danger-dim)] hover:text-[var(--danger)] transition-colors"
            (click)="ipc.closeWindow()"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
            </svg>
          </button>
        </div>
      }
    </header>
  `,
})
export class TitlebarComponent {
  protected readonly ipc = inject(LauncherIpcService);
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);
}
