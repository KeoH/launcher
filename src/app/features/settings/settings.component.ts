import { Component, inject, signal } from '@angular/core';
import { LauncherStore } from '../../core/state/launcher.store';
import { formatBytes } from '../../core/utils/semver';

@Component({
  selector: 'app-settings',
  template: `
    <div class="p-6 max-w-4xl mx-auto">
      <h1 class="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
        Ajustes
      </h1>
      <p class="text-[12px] text-[var(--text-secondary)] mt-0.5 mb-6">
        Configuración de almacenamiento, inicio del sistema, caché y catálogo firmado.
      </p>

      <div class="flex flex-col gap-4">
        <!-- Instalación -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            Carpeta de instalación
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
              Cambiar…
            </button>
            @if (store.config().custom_install_dir) {
              <button
                type="button"
                class="px-3 py-2 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                (click)="store.updateSettings({ custom_install_dir: null })"
              >
                Restaurar
              </button>
            }
          </div>
        </section>

        <!-- Sistema -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            Integración con el sistema
          </h2>
          <div class="flex flex-col gap-3">
            <label class="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div class="text-[12px] text-[var(--text-primary)]">Iniciar minimizado con el sistema</div>
                <div class="text-[11px] text-[var(--text-muted)]">Arranca en segundo plano en la bandeja del sistema.</div>
              </div>
              <input
                type="checkbox"
                [checked]="store.config().autostart"
                (change)="store.updateSettings({ autostart: $any($event.target).checked })"
              />
            </label>
            <label class="flex items-center justify-between gap-4 cursor-pointer pt-3 border-t border-[var(--border-subtle)]">
              <div>
                <div class="text-[12px] text-[var(--text-primary)]">Minimizar a la bandeja al cerrar</div>
                <div class="text-[11px] text-[var(--text-muted)]">Mantiene el menú rápido de apps disponible desde el System Tray.</div>
              </div>
              <input
                type="checkbox"
                [checked]="store.config().minimize_to_tray"
                (change)="store.updateSettings({ minimize_to_tray: $any($event.target).checked })"
              />
            </label>
          </div>
        </section>

        <!-- Catálogo remoto -->
        <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
            Origen del catálogo firmado (Ed25519)
          </h2>
          <p class="text-[11px] text-[var(--text-muted)] mb-3">
            Por defecto usa GitHub Pages. Puedes sobrescribirlo para probar con <code class="font-mono">http://127.0.0.1:4321</code>.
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
              Guardar y sincronizar
            </button>
          </div>
        </section>

        <!-- Caché & Launcher -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
              Caché local
            </h2>
            <p class="text-[11px] text-[var(--text-muted)] mb-3">
              Iconos verificados y descargas pendientes.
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
                Limpiar caché
              </button>
            </div>
          </section>

          <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
              KeoH Game Suite Launcher
            </h2>
            <p class="text-[11px] font-mono text-[var(--text-muted)] mb-3">
              Versión v{{ store.platformInfo()?.launcher_version ?? '0.1.0' }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] disabled:opacity-50"
                [disabled]="store.isCheckingLauncherUpdate() || store.isInstallingLauncherUpdate()"
                (click)="store.checkLauncherUpdate()"
              >
                {{ store.isCheckingLauncherUpdate() ? 'Buscando…' : 'Buscar actualización' }}
              </button>
              @if (store.launcherUpdateReadyToRestart()) {
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--emerald)] text-[#0a0d13] hover:opacity-90 disabled:opacity-50"
                  [disabled]="store.activeTasksList().length > 0"
                  (click)="store.restartLauncher()"
                >
                  Reiniciar para aplicar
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
                      Instalando…
                    } @else if (store.launcherUpdatePercent() !== null) {
                      Descargando ({{ store.launcherUpdatePercent() }}%)…
                    } @else {
                      Descargando…
                    }
                  } @else {
                    Instalar v{{ store.launcherUpdate()?.latest_version }}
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

        <!-- Apoyo / Donaciones -->
        @if (store.fundingLinks().length > 0) {
          <section class="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <h2 class="text-[13px] font-semibold text-[var(--text-primary)] mb-1">
              Apoyar KeoH Game Suite
            </h2>
            <p class="text-[12px] text-[var(--text-secondary)] mb-3">
              Todas las apps son gratuitas y sin anuncios. Si te resultan útiles en tus proyectos, cualquier apoyo voluntario ayuda a seguir manteniéndolas.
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
