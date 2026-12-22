import { Component, inject } from '@angular/core';
import type { InstallProgressEvent } from '../../core/models/launcher.models';
import { LauncherStore } from '../../core/state/launcher.store';
import { formatBytes, formatSpeed } from '../../core/utils/semver';

@Component({
  selector: 'app-downloads',
  template: `
    <div class="p-6 max-w-4xl mx-auto">
      <h1 class="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
        Descargas y tareas
      </h1>
      <p class="text-[12px] text-[var(--text-secondary)] mt-0.5 mb-6">
        Estado en tiempo real de las descargas verificadas por SHA-256 e instalaciones atómicas.
      </p>

      @if (store.activeTasksList().length === 0) {
        <div class="p-10 text-center rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
          No hay tareas activas ni errores pendientes.
        </div>
      } @else {
        <div class="flex flex-col gap-3">
          @for (item of store.activeTasksList(); track item.app.id) {
            <div class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
              <div class="flex items-center justify-between gap-3 mb-2">
                <div class="flex items-center gap-3 min-w-0">
                  <div class="w-9 h-9 rounded-lg overflow-hidden bg-[var(--bg-surface)] flex items-center justify-center font-semibold text-[var(--text-primary)] shrink-0">
                    @if (item.iconSrc) {
                      <img [src]="item.iconSrc" [alt]="item.app.name" class="w-full h-full object-cover" />
                    } @else {
                      <span>{{ item.app.name.slice(0, 1) }}</span>
                    }
                  </div>
                  <div class="min-w-0">
                    <div class="font-semibold text-[13px] text-[var(--text-primary)] truncate">
                      {{ item.app.name }}
                    </div>
                    @if (item.task) {
                      <div class="text-[11px] text-[var(--text-secondary)]">
                        {{ describe(item.task) }}
                      </div>
                    } @else if (item.error) {
                      <div class="text-[11px] text-[var(--danger)]">
                        {{ item.error.message }}
                      </div>
                    }
                  </div>
                </div>

                @if (item.task) {
                  <button
                    type="button"
                    class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]"
                    (click)="store.cancelTask(item.app.id)"
                  >
                    Cancelar
                  </button>
                } @else if (item.error) {
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-strong)]"
                      (click)="store.installOrUpdate(item.app.id)"
                    >
                      {{ item.error.canRetryInstallOnly ? 'Reintentar instalación' : 'Reintentar' }}
                    </button>
                    <button
                      type="button"
                      class="px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      (click)="store.clearError(item.app.id)"
                    >
                      Descartar
                    </button>
                  </div>
                }
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class DownloadsComponent {
  protected readonly store = inject(LauncherStore);

  protected describe(event: InstallProgressEvent): string {
    switch (event.stage) {
      case 'downloading':
        return `${formatBytes(event.received)} / ${event.total > 0 ? formatBytes(event.total) : '?'} (${formatSpeed(event.bytes_per_sec)})`;
      case 'verifying':
        return 'Verificando firma SHA-256…';
      case 'extracting':
        return 'Extrayendo en staging…';
      case 'creating_shortcuts':
        return 'Creando accesos directos…';
      case 'completed':
        return `Instalado v${event.version}`;
      case 'failed':
        return 'Error';
    }
  }
}
