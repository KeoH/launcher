import { Component, inject, input } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import type { FundingLink } from '../../core/models/launcher.models';
import { LauncherStore } from '../../core/state/launcher.store';

@Component({
  selector: 'app-funding-button',
  template: `
    @let links = store.fundingLinks();
    @if (links.length === 1) {
      <button
        type="button"
        class="w-full flex items-center gap-2 px-3 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors"
        (click)="openLink(links[0])"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" class="text-rose-400 shrink-0">
          <path
            d="M12 20.5s-7-4.5-9.2-8.7C1.1 8.5 3.1 4.5 7 4.5c2.2 0 3.9 1.2 5 2.9 1.1-1.7 2.8-2.9 5-2.9 3.9 0 5.9 4 4.2 7.3C19 16 12 20.5 12 20.5Z"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
        </svg>
        <span class="truncate">{{ i18n.t('funding.supportProject') }}</span>
      </button>
    } @else if (links.length > 1) {
      <button
        type="button"
        [attr.popovertarget]="popoverId()"
        class="w-full flex items-center gap-2 px-3 py-2 rounded-[var(--radius-sm)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" class="text-rose-400 shrink-0">
          <path
            d="M12 20.5s-7-4.5-9.2-8.7C1.1 8.5 3.1 4.5 7 4.5c2.2 0 3.9 1.2 5 2.9 1.1-1.7 2.8-2.9 5-2.9 3.9 0 5.9 4 4.2 7.3C19 16 12 20.5 12 20.5Z"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
        </svg>
        <span class="truncate">{{ i18n.t('funding.supportProject') }}</span>
      </button>

      <div
        [id]="popoverId()"
        popover="auto"
        class="suite-popover suite-popover--top w-72 p-3"
      >
        <p class="text-[12px] font-semibold text-[var(--text-primary)] mb-1">
          {{ i18n.t('funding.supportSuite') }}
        </p>
        <p class="text-[11px] text-[var(--text-secondary)] mb-3 leading-relaxed">
          {{ i18n.t('funding.description') }}
        </p>
        <div class="flex flex-col gap-1.5">
          @for (link of links; track link.url) {
            <button
              type="button"
              class="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--radius-sm)] text-[12px] text-[var(--text-primary)] bg-[var(--bg-panel)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] transition-colors text-left"
              (click)="openLink(link)"
            >
              <span>{{ link.label }}</span>
              <span class="text-[11px] text-[var(--text-muted)]">↗</span>
            </button>
          }
        </div>
      </div>
    }
  `,
})
export class FundingButtonComponent {
  readonly popoverId = input('suite-funding-popover');
  protected readonly store = inject(LauncherStore);
  protected readonly i18n = inject(I18nService);

  protected openLink(link: FundingLink): void {
    void this.store.openFundingLink(link);
  }
}
