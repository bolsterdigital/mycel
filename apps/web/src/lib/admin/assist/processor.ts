// The processor of images as a screen names it. A site's consent hangs on the label the adapter
// gives, so that label is one fixed English text; only what an operator reads is translated.
// Rejected: a label per language, which would make switching languages withdraw the consent.
import { OWN_DETECTOR } from '@mycel/core';
import type { Ui } from '../../../i18n/index.js';

export const processorName = (t: Ui, provider: string) =>
  provider === OWN_DETECTOR ? t('admin.assist.images.own') : provider;
