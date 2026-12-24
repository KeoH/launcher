import { Component, inject } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { LauncherStore } from '../../core/state/launcher.store';
import { formatBytes } from '../../core/utils/semver';

@Component({
  selector: 'app-detail',
  template: `
    @if (store.selectedApp(); as vm) {
      <div class="p-6 max-w-4xl mx-auto">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-5 transition-colors"
          (click)="store.closeDetail()"
        >
          {{ i18n.t('detail.backToLibrary') }}
        </button>

        <div class="p-6 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <div class="flex flex-wrap items-start gap-5 mb-6">
            <div class="w-20 h-20 rounded-2xl shrink-0 overflow-hidden bg-[var(--bg-surface)] border border-[var(--border-strong)] flex items-center justify-center text-[28px] font-bold text-[var(--accent-hover)]">
              @if (vm.iconSrc) {
                <img [src]="vm.iconSrc" [alt]="vm.app.name" class="w-full h-full object-cover" />
              } @else {
                <span>{{ vm.app.name.slice(0, 1) }}</span>
              }
            </div>

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2.5 flex-wrap">
                <h1 class="text-[24px] font-semibold tracking-tight text-[var(--text-primary)]">
                  {{ vm.app.name }}
                </h1>
                <span class="text-[11px] px-2.5 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                  {{ vm.category }}
                </span>
              </div>
              <p class="text-[14px] text-[var(--text-secondary)] mt-1">
                {{ vm.tagline }}
              </p>

              <div class="flex flex-wrap items-center gap-2.5 mt-4">
                @if (vm.state.kind === 'installed') {
                  <button
                    type="button"
                    class="px-4 py-2 rounded-[var(--radius-sm)] text-[12px] font-semibold bg-[var(--emerald-dim)] text-[var(--emerald)] border border-[var(--emerald-border)] hover:bg-emerald-400/25 transition-colors"
                    (click)="store.launch(vm.app.id)"
                  >
                    {{ i18n.t('detail.open') }}
                  </button>
                } @else if (vm.state.kind === 'update_available') {
                  <button
                    type="button"
                    class="px-4 py-2 rounded-[var(--radius-sm)] text-[12px] font-semibold bg-[var(--amber)] text-[#0b0e14] hover:bg-amber-400 transition-colors"
                    (click)="store.installOrUpdate(vm.app.id)"
                  >
                    {{ i18n.t('detail.updateTo', { version: vm.state.latestVersion }) }}
                  </button>
                } @else if (vm.state.kind === 'busy') {
                  <button
                    type="button"
                    class="px-4 py-2 rounded-[var(--radius-sm)] text-[12px] font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)]"
                    (click)="store.cancelTask(vm.app.id)"
                  >
                    {{ i18n.t('detail.cancel') }}
                  </button>
                } @else {
                  <button
                    type="button"
                    class="px-4 py-2 rounded-[var(--radius-sm)] text-[12px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-45 transition-colors"
                    [disabled]="!vm.artifact"
                    (click)="store.installOrUpdate(vm.app.id)"
                  >
                    {{ i18n.t('detail.installVersion', { version: vm.app.latest_version }) }}
                  </button>
                }

                <button
                  type="button"
                  class="px-3.5 py-2 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                  (click)="store.openExternalUrl(vm.app.changelog_url)"
                >
                  {{ i18n.t('detail.releaseNotes') }}
                </button>

                @if (vm.installed) {
                  <button
                    type="button"
                    class="px-3.5 py-2 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                    (click)="store.openFolder(vm.app.id)"
                  >
                    {{ i18n.t('detail.openFolder') }}
                  </button>
                  <button
                    type="button"
                    class="px-3.5 py-2 rounded-[var(--radius-sm)] text-[12px] text-[var(--danger)] hover:bg-[var(--danger-dim)] border border-[var(--danger-border)] transition-colors"
                    (click)="store.requestUninstall(vm.app)"
                  >
                    {{ i18n.t('detail.uninstall') }}
                  </button>
                }
              </div>
            </div>
          </div>

          <section class="pt-5 border-t border-[var(--border-subtle)]">
            <h2 class="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              {{ i18n.t('detail.descriptionTitle') }}
            </h2>
            <p class="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              {{ vm.description }}
            </p>
          </section>

          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6 pt-5 border-t border-[var(--border-subtle)] text-[12px]">
            <div class="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <dt class="text-[11px] text-[var(--text-muted)]">{{ i18n.t('detail.latestVersion') }}</dt>
              <dd class="font-mono text-[var(--text-primary)] mt-0.5">v{{ vm.app.latest_version }}</dd>
            </div>
            <div class="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <dt class="text-[11px] text-[var(--text-muted)]">{{ i18n.t('detail.installedVersion') }}</dt>
              <dd class="font-mono text-[var(--text-primary)] mt-0.5">
                {{ vm.installed ? 'v' + vm.installed.version : i18n.t('detail.notInstalled') }}
              </dd>
            </div>
            <div class="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <dt class="text-[11px] text-[var(--text-muted)]">{{ i18n.t('detail.artifactFormat') }}</dt>
              <dd class="font-mono text-[var(--text-primary)] mt-0.5">
                {{ vm.artifact ? vm.artifact.format + ' · ' + vm.artifact.executable : i18n.t('detail.unavailable') }}
              </dd>
            </div>
            <div class="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <dt class="text-[11px] text-[var(--text-muted)]">{{ i18n.t('detail.estimatedSize') }}</dt>
              <dd class="font-mono text-[var(--text-primary)] mt-0.5">
                {{ vm.artifact && vm.artifact.size_bytes > 0 ? formatBytes(vm.artifact.size_bytes) : i18n.t('detail.pendingRelease') }}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    }
  `,
})
export class AppDetailComponent {
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);
  protected readonly formatBytes = formatBytes;
}
