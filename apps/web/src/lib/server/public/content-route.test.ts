import { readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  hasLocaleInPath,
  localeOf,
  parseContentPath,
  plainSitePath,
  thanksPath,
} from './content-route.js';

describe('parseContentPath', () => {
  it('reads pages, the homepage, articles and thank-you pages', () => {
    expect(parseContentPath('')).toEqual({ type: 'page', slug: 'index', thanks: false });
    expect(parseContentPath('thanks')).toEqual({ type: 'page', slug: 'index', thanks: true });
    expect(parseContentPath('about')).toEqual({ type: 'page', slug: 'about', thanks: false });
    expect(parseContentPath('signup/thanks')).toEqual({
      type: 'page',
      slug: 'signup',
      thanks: true,
    });
    expect(parseContentPath('articles/story')).toEqual({
      type: 'article',
      slug: 'story',
      thanks: false,
    });
    expect(parseContentPath('nieuwsbrief/story')).toEqual({
      type: 'article',
      slug: 'story',
      archive: 'nieuwsbrief',
      thanks: false,
    });
    expect(parseContentPath('articles/story/thanks')).toEqual({
      type: 'article',
      slug: 'story',
      thanks: true,
    });
  });

  it('is a 404 for everything else', () => {
    for (const path of [
      'index',
      'articles',
      'articles/',
      'authors/sam',
      'About',
      'articles/Story',
      'about/thanks/thanks',
      'articles/story/more',
      '-x',
    ])
      expect(parseContentPath(path), path).toBeNull();
  });
});

describe('localeOf', () => {
  const site = { defaultLocale: 'nl', locales: ['nl', 'en'] };
  it('is the default without a prefix and another site locale with one', () => {
    expect(localeOf(undefined, site)).toBe('nl');
    expect(localeOf('en', site)).toBe('en');
  });
  it('refuses the default as a prefix and a locale the site lacks', () => {
    expect(localeOf('nl', site)).toBeNull();
    expect(localeOf('de', site)).toBeNull();
  });
});

describe('thanksPath', () => {
  it('follows the item path, and the homepage has /thanks', () => {
    expect(thanksPath({ type: 'page', slug: 'signup' }, 'nl', 'nl')).toBe('/signup/thanks');
    expect(thanksPath({ type: 'page', slug: 'signup' }, 'en', 'nl')).toBe('/en/signup/thanks');
    expect(thanksPath({ type: 'page', slug: 'index' }, 'nl', 'nl')).toBe('/thanks');
    expect(thanksPath({ type: 'page', slug: 'index' }, 'en', 'nl')).toBe('/en/thanks');
    expect(thanksPath({ type: 'article', slug: 'x' }, 'nl', 'nl')).toBe('/articles/x/thanks');
  });
});

describe('plainSitePath', () => {
  it('keeps a plain site path and drops anything that could leave the site', () => {
    expect(plainSitePath('/gast')).toBe('/gast');
    expect(plainSitePath('/en/articles/story')).toBe('/en/articles/story');
    for (const asked of [
      null,
      '',
      'gast',
      '//evil.example',
      'https://evil.example',
      '/a?b',
      '/a b',
    ])
      expect(plainSitePath(asked)).toBeNull();
  });
});

describe('hasLocaleInPath', () => {
  // Held against the pages on disk: a new one has its language in the address, or is named here.
  it('holds for every page of a site but the ones a personal link or a choice leads to', () => {
    const root = fileURLToPath(new URL('../../../routes', import.meta.url));
    const pages = readdirSync(`${root}/(public)`, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('+page.svelte'))
      .map((file) => `/(public)/${dirname(file)}`);
    expect(pages.filter((id) => !hasLocaleInPath(id)).sort()).toEqual(
      [
        '_consent',
        'confirm',
        'confirm/[outcome]',
        'my-giving',
        'my-giving/[token]',
        'reader',
        'reader/signin',
        'reader/signin/[outcome]',
        'unsubscribe',
      ].map((page) => `/(public)/[tenant]/${page}`)
    );
    expect(hasLocaleInPath(null)).toBe(false);
  });
});
