// Section archives and links use URL-owned locales, like public content.
export function sectionPath(slug: string, locale: string, defaultLocale: string): string {
  return `${locale === defaultLocale ? '' : `/${locale}`}/sections/${slug}`;
}
