import { inject, Injectable, Pipe, PipeTransform, signal } from '@angular/core';
import type { CatalogApp } from '../models/launcher.models';
import { EN_TRANSLATIONS, type TranslationKey } from './translations.en';
import { ES_TRANSLATIONS } from './translations.es';

export type AppLanguage = 'en' | 'es';

export const LANGUAGE_STORAGE_KEY = 'keoh-launcher.language';

const DICTIONARIES: Record<AppLanguage, Record<TranslationKey, string>> = {
  en: EN_TRANSLATIONS,
  es: ES_TRANSLATIONS,
};

export function normalizeLanguage(value: string | null | undefined): AppLanguage {
  if (typeof value === 'string' && value.trim().toLowerCase().startsWith('es')) {
    return 'es';
  }
  return 'en';
}

function loadInitialLanguage(): AppLanguage {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'es') {
        return saved;
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'en';
}

function applyDocumentLang(lang: AppLanguage): void {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = lang;
    }
  } catch {
    // Ignore DOM access errors in headless/SSR environments
  }
}

export interface LocalizedCatalogText {
  tagline: string;
  description: string;
  category: string;
}

@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly language = signal<AppLanguage>(loadInitialLanguage());

  constructor() {
    applyDocumentLang(this.language());
  }

  setLanguage(lang: AppLanguage): void {
    const normalized = normalizeLanguage(lang);
    this.language.set(normalized);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
      }
    } catch {
      // Ignore storage persistence errors
    }
    applyDocumentLang(normalized);
  }

  t(key: TranslationKey, params?: Record<string, string | number>): string {
    const lang = this.language();
    const activeDict = DICTIONARIES[lang] ?? EN_TRANSLATIONS;
    let text = activeDict[key] ?? EN_TRANSLATIONS[key] ?? key;

    if (params) {
      text = text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
        if (Object.prototype.hasOwnProperty.call(params, token)) {
          return String(params[token]);
        }
        return match;
      });
    }

    return text;
  }

  resolveCatalogApp(app: CatalogApp): LocalizedCatalogText {
    const locale = app.i18n?.[this.language()];
    return {
      tagline: locale?.tagline?.trim() || app.tagline,
      description: locale?.description?.trim() || app.description,
      category: locale?.category?.trim() || app.category,
    };
  }
}

@Pipe({
  name: 't',
  standalone: true,
  pure: false,
})
export class TPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(key: TranslationKey, params?: Record<string, string | number>): string {
    return this.i18n.t(key, params);
  }
}
