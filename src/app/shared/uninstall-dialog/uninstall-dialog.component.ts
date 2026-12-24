import { Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { LauncherStore } from '../../core/state/launcher.store';

@Component({
  selector: 'app-uninstall-dialog',
  template: `
    <dialog
      #dialogEl
      class="studio-dialog"
      aria-labelledby="uninstall-dialog-title"
      (close)="onDialogClose()"
    >
      @if (store.pendingUninstallApp(); as app) {
        <div class="p-5">
          <h1 id="uninstall-dialog-title" class="text-[15px] font-semibold text-[var(--text-primary)] mb-2">
            {{ i18n.t('uninstall.title', { name: app.name }) }}
          </h1>
          <p class="text-[13px] text-[var(--text-secondary)] mb-4">
            {{ i18n.t('uninstall.body') }}
          </p>

          <label class="flex items-start gap-2.5 p-3 rounded-[var(--radius-md)] bg-[var(--bg-app)] border border-[var(--border-subtle)] cursor-pointer mb-5">
            <input
              type="checkbox"
              class="mt-0.5"
              [checked]="purgeUserData()"
              (change)="purgeUserData.set($any($event.target).checked)"
            />
            <span class="text-[12px] text-[var(--text-secondary)] leading-snug">
              {{ i18n.t('uninstall.purgeLabel') }}
              <span class="block text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                {{ app.user_data_identifier }}
              </span>
            </span>
          </label>

          <form method="dialog" class="flex items-center justify-end gap-2">
            <button
              type="submit"
              value="cancel"
              autofocus
              class="px-3.5 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
            >
              {{ i18n.t('uninstall.cancel') }}
            </button>
            <button
              type="submit"
              value="uninstall"
              class="px-3.5 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium bg-[var(--danger)] hover:bg-red-400 text-white transition-colors"
            >
              {{ i18n.t('uninstall.confirm') }}
            </button>
          </form>
        </div>
      }
    </dialog>
  `,
})
export class UninstallDialogComponent {
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  protected readonly purgeUserData = signal(false);

  constructor() {
    effect(() => {
      const app = this.store.pendingUninstallApp();
      const dialog = this.dialogRef()?.nativeElement;
      if (!dialog) return;
      if (app && !dialog.open) {
        this.purgeUserData.set(false);
        dialog.showModal();
      } else if (!app && dialog.open) {
        dialog.close();
      }
    });
  }

  protected onDialogClose(): void {
    const dialog = this.dialogRef()?.nativeElement;
    const app = this.store.pendingUninstallApp();
    if (!dialog) return;

    const action = dialog.returnValue;
    dialog.returnValue = '';

    if (action === 'uninstall' && app) {
      void this.store.confirmUninstall(app.id, this.purgeUserData());
    } else {
      this.store.clearUninstallRequest();
    }
  }
}
