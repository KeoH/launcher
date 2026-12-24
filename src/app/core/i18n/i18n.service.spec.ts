import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CatalogApp } from '../models/launcher.models';
import { I18nService, LANGUAGE_STORAGE_KEY, normalizeLanguage } from './i18n.service';
import { EN_TRANSLATIONS } from './translations.en';
import { ES_TRANSLATIONS } from './translations.es';

describe('I18nService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    TestBed.resetTestingModule();
  });

  it('defaults to English and syncs document lang', () => {
    const svc = TestBed.inject(I18nService);
    expect(svc.language()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(svc.t('nav.library')).toBe('Library');
  });

  it('switches to Spanish, persists preference, updates document lang, and interpolates params', () => {
    const svc = TestBed.inject(I18nService);
    svc.setLanguage('es');

    expect(svc.language()).toBe('es');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('es');
    expect(document.documentElement.lang).toBe('es');
    expect(svc.t('nav.library')).toBe('Biblioteca');
    expect(svc.t('library.filterAll', { count: 4 })).toBe('Todas (4)');
  });

  it('normalizes unknown locales to English', () => {
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('es')).toBe('es');
    expect(normalizeLanguage('es-ES')).toBe('es');
    expect(normalizeLanguage('fr')).toBe('en');
    expect(normalizeLanguage(null)).toBe('en');
  });

  it('keeps complete non-empty key parity between EN and ES dictionaries', () => {
    const enKeys = Object.keys(EN_TRANSLATIONS).sort();
    const esKeys = Object.keys(ES_TRANSLATIONS).sort();
    expect(esKeys).toEqual(enKeys);

    for (const key of enKeys as (keyof typeof EN_TRANSLATIONS)[]) {
      expect(EN_TRANSLATIONS[key].trim().length, `EN key ${key}`).toBeGreaterThan(0);
      expect(ES_TRANSLATIONS[key].trim().length, `ES key ${key}`).toBeGreaterThan(0);
    }
  });

  it('resolves catalog app text with partial or missing i18n fallbacks', () => {
    const svc = TestBed.inject(I18nService);
    const fullApp: CatalogApp = {
      id: 'spritarium',
      name: 'Spritarium',
      tagline: 'Pixel art studio',
      description: 'English desc',
      category: '2D Art',
      i18n: {
        es: {
          tagline: 'Estudio de pixel art',
          description: 'Descripción en español',
          category: 'Arte 2D',
        },
      },
      latest_version: '0.1.0',
      min_launcher_version: '0.1.0',
      changelog_url: 'https://example.com',
      user_data_identifier: 'com.spritarium.studio',
      icon: { url: '', sha256: '' },
      artifacts: {},
    };

    expect(svc.resolveCatalogApp(fullApp)).toEqual({
      tagline: 'Pixel art studio',
      description: 'English desc',
      category: '2D Art',
    });

    svc.setLanguage('es');
    expect(svc.resolveCatalogApp(fullApp)).toEqual({
      tagline: 'Estudio de pixel art',
      description: 'Descripción en español',
      category: 'Arte 2D',
    });

    const partialApp: CatalogApp = {
      ...fullApp,
      i18n: { es: { tagline: 'Solo eslogan' } },
    };
    expect(svc.resolveCatalogApp(partialApp)).toEqual({
      tagline: 'Solo eslogan',
      description: 'English desc',
      category: '2D Art',
    });

    const noI18nApp: CatalogApp = { ...fullApp, i18n: undefined };
    expect(svc.resolveCatalogApp(noI18nApp)).toEqual({
      tagline: 'Pixel art studio',
      description: 'English desc',
      category: '2D Art',
    });
  });
});
