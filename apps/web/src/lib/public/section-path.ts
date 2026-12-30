// Section archives and links use URL-owned locales, like public content.
export const localePrefix = (locale: string, defaultLocale: string): string =>
  locale === defaultLocale ? '' : `/${locale}`;

export function sectionPath(slug: string, locale: string, defaultLocale: string): string {
  return `${localePrefix(locale, defaultLocale)}/sections/${slug}`;
}
