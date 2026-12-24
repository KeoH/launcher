import { Component, inject } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import type { AppCardViewModel, InstallProgressEvent } from '../../core/models/launcher.models';
import { LauncherStore } from '../../core/state/launcher.store';
import { formatBytes, formatSpeed } from '../../core/utils/semver';

@Component({
  selector: 'app-library',
  template: `
    <div class="p-6 max-w-6xl mx-auto">
      <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 class="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            {{ i18n.t('library.title') }}
          </h1>
          <p class="text-[12px] text-[var(--text-secondary)] mt-0.5">
            {{ i18n.t('library.subtitle') }}
          </p>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] disabled:opacity-50 transition-colors"
          [disabled]="store.isLoadingCatalog()"
          (click)="store.refreshCatalog(true)"
        >
          <span [class.animate-spin]="store.isLoadingCatalog()">↻</span>
          <span>{{ store.isLoadingCatalog() ? i18n.t('library.updating') : i18n.t('library.checkCatalog') }}</span>
        </button>
      </div>

      @if (store.catalogError(); as err) {
        <div class="mb-5 p-3.5 rounded-[var(--radius-md)] bg-[var(--danger-dim)] border border-[var(--danger-border)] text-[12px] text-red-200">
          {{ err }}
        </div>
      }

      @if (!store.isNative) {
        <div class="mb-5 p-3 rounded-[var(--radius-md)] bg-[var(--info-dim)] border border-[var(--info-border)] text-[12px] text-sky-200">
          {{ i18n.t('library.webPreviewPrefix') }} <code class="font-mono text-sky-100">make dev</code> {{ i18n.t('library.webPreviewSuffix') }}
        </div>
      }

      <!-- Filters & search -->
      <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div class="flex items-center gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <button
            type="button"
            class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium transition-colors"
            [class]="store.activeFilter() === 'all' ? 'bg-[var(--bg-surface-active)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'"
            (click)="store.activeFilter.set('all')"
          >
            {{ i18n.t('library.filterAll', { count: store.apps().length }) }}
          </button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium transition-colors"
            [class]="store.activeFilter() === 'installed' ? 'bg-[var(--bg-surface-active)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'"
            (click)="store.activeFilter.set('installed')"
          >
            {{ i18n.t('library.filterInstalled', { count: store.installedCount() }) }}
          </button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium transition-colors"
            [class]="store.activeFilter() === 'updates' ? 'bg-[var(--bg-surface-active)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'"
            (click)="store.activeFilter.set('updates')"
          >
            {{ i18n.t('library.filterUpdates', { count: store.updatesCount() }) }}
          </button>
        </div>

        <label class="relative block w-full sm:w-64">
          <span class="sr-only">{{ i18n.t('library.searchLabel') }}</span>
          <input
            type="search"
            [placeholder]="i18n.t('library.searchPlaceholder')"
            class="w-full px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] outline-none"
            [value]="store.searchQuery()"
            (input)="store.searchQuery.set($any($event.target).value)"
          />
        </label>
      </div>

      <!-- Grid -->
      @if (store.filteredApps().length === 0) {
        <div class="p-10 text-center rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
          {{ i18n.t('library.emptyState') }}
        </div>
      } @else {
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          @for (vm of store.filteredApps(); track vm.app.id) {
            <article class="flex flex-col p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors">
              <div class="flex items-start gap-3.5 mb-3">
                <button
                  type="button"
                  class="w-12 h-12 rounded-[10px] shrink-0 overflow-hidden bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center font-semibold text-[16px]"
                  [style.color]="accentFor(vm.app.id)"
                  (click)="store.openDetail(vm.app.id)"
                >
                  @if (vm.iconSrc) {
                    <img [src]="vm.iconSrc" [alt]="vm.app.name" class="w-full h-full object-cover" />
                  } @else {
                    <span>{{ vm.app.name.slice(0, 1) }}</span>
                  }
                </button>

                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      class="text-[15px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent-hover)] transition-colors text-left"
                      (click)="store.openDetail(vm.app.id)"
                    >
                      {{ vm.app.name }}
                    </button>
                    <span class="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                      {{ vm.category }}
                    </span>
                  </div>
                  <p class="text-[12px] text-[var(--text-secondary)] mt-0.5 line-clamp-2">
                    {{ vm.tagline }}
                  </p>
                </div>
              </div>

              <!-- Meta / status row -->
              <div class="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)] mb-3">
                <div class="flex items-center gap-2">
                  <span>v{{ vm.app.latest_version }}</span>
                  @if (vm.state.kind === 'installed') {
                    <span class="font-sans px-1.5 py-0.5 rounded bg-[var(--emerald-dim)] text-[var(--emerald)] border border-[var(--emerald-border)]">
                      {{ i18n.t('library.statusInstalled') }}
                    </span>
                  } @else if (vm.state.kind === 'update_available') {
                    <span class="font-sans px-1.5 py-0.5 rounded bg-[var(--amber-dim)] text-[var(--amber)] border border-[var(--amber-border)]">
                      v{{ vm.state.currentVersion }} → v{{ vm.state.latestVersion }}
                    </span>
                  }
                </div>
                @if (vm.artifact && vm.artifact.size_bytes > 0) {
                  <span>{{ formatBytes(vm.artifact.size_bytes) }}</span>
                }
              </div>

              <!-- Progress / error feedback -->
              @if (vm.state.kind === 'busy') {
                <div class="mb-3 p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-app)] border border-[var(--border-subtle)]">
                  <div class="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1.5">
                    <span>{{ stageLabel(vm.state.event) }}</span>
                    <span class="font-mono">{{ progressPercentLabel(vm.state.event) }}</span>
                  </div>
                  <div class="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                    <div
                      class="h-full bg-[var(--accent)] transition-all duration-150"
                      [style.width.%]="progressPercent(vm.state.event)"
                    ></div>
                  </div>
                </div>
              } @else if (vm.state.kind === 'error') {
                <div class="mb-3 p-2.5 rounded-[var(--radius-sm)] bg-[var(--danger-dim)] border border-[var(--danger-border)] text-[11px] text-red-200">
                  {{ vm.state.message }}
                </div>
              }

              <!-- Actions -->
              <div class="mt-auto pt-2 flex items-center gap-2">
                @switch (vm.state.kind) {
                  @case ('not_installed') {
                    <button
                      type="button"
                      class="flex-1 px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-45 transition-colors"
                      [disabled]="!vm.artifact"
                      (click)="store.installOrUpdate(vm.app.id)"
                    >
                      {{ vm.artifact ? i18n.t('library.actionInstall') : i18n.t('library.actionUnavailable') }}
                    </button>
                  }
                  @case ('installed') {
                    <button
                      type="button"
                      class="flex-1 px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--emerald-dim)] hover:bg-emerald-400/25 text-[var(--emerald)] border border-[var(--emerald-border)] transition-colors"
                      (click)="store.launch(vm.app.id)"
                    >
                      {{ i18n.t('library.actionOpen') }}
                    </button>
                  }
                  @case ('update_available') {
                    <button
                      type="button"
                      class="flex-1 px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--amber)] hover:bg-amber-400 text-[#0b0e14] transition-colors"
                      (click)="store.installOrUpdate(vm.app.id)"
                    >
                      {{ i18n.t('library.actionUpdate') }}
                    </button>
                  }
                  @case ('busy') {
                    <button
                      type="button"
                      class="flex-1 px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                      (click)="store.cancelTask(vm.app.id)"
                    >
                      {{ i18n.t('library.actionCancel') }}
                    </button>
                  }
                  @case ('error') {
                    <button
                      type="button"
                      class="flex-1 px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] transition-colors"
                      (click)="store.installOrUpdate(vm.app.id)"
                    >
                      {{ vm.state.canRetryInstallOnly ? i18n.t('library.actionRetryInstall') : i18n.t('library.actionRetry') }}
                    </button>
                  }
                }

                <button
                  type="button"
                  class="px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] transition-colors"
                  [attr.aria-label]="i18n.t('library.moreActionsAria', { name: vm.app.name })"
                  [attr.popovertarget]="'app-actions-' + vm.app.id"
                >
                  ⋯
                </button>

                <div
                  [id]="'app-actions-' + vm.app.id"
                  popover="auto"
                  class="suite-popover"
                >
                  <div class="flex flex-col gap-0.5">
                    <button
                      type="button"
                      class="w-full text-left px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                      (click)="openDetailAndHide(vm)"
                    >
                      {{ i18n.t('library.menuDetails') }}
                    </button>
                    <button
                      type="button"
                      class="w-full text-left px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                      (click)="store.openExternalUrl(vm.app.changelog_url)"
                    >
                      {{ i18n.t('library.menuReleaseNotes') }}
                    </button>
                    @if (vm.installed) {
                      <button
                        type="button"
                        class="w-full text-left px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                        (click)="store.openFolder(vm.app.id)"
                      >
                        {{ i18n.t('library.menuOpenFolder') }}
                      </button>
                      <button
                        type="button"
                        class="w-full text-left px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-[var(--danger)] hover:bg-[var(--danger-dim)]"
                        (click)="store.requestUninstall(vm.app)"
                      >
                        {{ i18n.t('library.menuUninstall') }}
                      </button>
                    }
                  </div>
                </div>
              </div>
            </article>
          }
        </div>
      }
    </div>
  `,
})
export class LibraryComponent {
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);
  protected readonly formatBytes = formatBytes;

  protected accentFor(id: string): string {
    switch (id) {
      case 'spritarium':
        return '#38d9a9';
      case 'animatron':
        return '#818cf8';
      case 'celari':
        return '#e5904d';
      case 'divyr':
        return '#38bdf8';
      default:
        return '#9aa4b2';
    }
  }

  protected stageLabel(event: InstallProgressEvent): string {
    switch (event.stage) {
      case 'downloading':
        return this.i18n.t('library.stageDownloading', { speed: formatSpeed(event.bytes_per_sec) });
      case 'verifying':
        return this.i18n.t('library.stageVerifying');
      case 'extracting':
        return this.i18n.t('library.stageExtracting');
      case 'creating_shortcuts':
        return this.i18n.t('library.stageShortcuts');
      default:
        return this.i18n.t('library.stageProcessing');
    }
  }

  protected progressPercent(event: InstallProgressEvent): number {
    if (event.stage === 'downloading') {
      if (event.total <= 0) return 35;
      return Math.min(100, Math.round((event.received / event.total) * 100));
    }
    if (event.stage === 'verifying') return 85;
    if (event.stage === 'extracting') return 92;
    if (event.stage === 'creating_shortcuts') return 98;
    return 100;
  }

  protected progressPercentLabel(event: InstallProgressEvent): string {
    if (event.stage === 'downloading' && event.total > 0) {
      return `${Math.round((event.received / event.total) * 100)}%`;
    }
    if (event.stage === 'downloading') {
      return formatBytes(event.received);
    }
    return '';
  }

  protected openDetailAndHide(vm: AppCardViewModel): void {
    const el = document.getElementById(`app-actions-${vm.app.id}`) as HTMLElement | null;
    el?.hidePopover?.();
    this.store.openDetail(vm.app.id);
  }
}
