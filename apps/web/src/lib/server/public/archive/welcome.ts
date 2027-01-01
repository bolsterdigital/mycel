// The sentence someone reads after confirming a newsletter. It calls the newsletter by the title
// of its published archive, unless that is still the title every archive starts with: "you will
// get Newsletter in your inbox" names nothing, so the sentence says whose newsletter it is.
import { isDefaultArchiveTitle } from '@mycel/core';
import { fill, ui } from '../../../../i18n/index.js';

export const welcomeBody = (name: string, site: string, locale: string): string =>
  isDefaultArchiveTitle(name, locale)
    ? fill(ui(locale)('confirm.ok.siteNewsletter'), { site })
    : fill(ui(locale)('confirm.ok.newsletter'), { name });
