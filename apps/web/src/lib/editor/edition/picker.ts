// The edition starts with content from the site and writing blocks. Other existing block types
// remain available, with the web-only fallback stated at each choice.
import { EMAIL_WEB_ONLY_BLOCKS, type BlockType } from '@mycel/core';
import { BLOCK_ICONS } from '#lib/admin/block-presentation.js';
import type { UiKey } from '../../../i18n/index.js';

const site: BlockType[] = ['stories', 'overview', 'campaign-card'];
const writing: BlockType[] = ['rich-text', 'heading', 'image', 'cta', 'quote'];

export function editionPicker(types: readonly BlockType[], t: (key: UiKey) => string) {
  const options = (group: readonly BlockType[]) =>
    group
      .filter((type) => types.includes(type))
      .map((type) => ({
        value: type as string,
        label: t(`admin.block.type.${type}`),
        icon: BLOCK_ICONS[type],
        ...(EMAIL_WEB_ONLY_BLOCKS.includes(type)
          ? { note: t('admin.newsletter.workspace.webOnly') }
          : {}),
      }));
  return {
    options: [],
    groups: [
      {
        label: t('admin.newsletter.workspace.site'),
        options: [
          ...options(['stories']),
          ...options(['overview']).map((option) => ({
            ...option,
            value: 'overview:articles',
            label: t('admin.newsletter.workspace.latestArticles'),
          })),
          ...options(['overview']).map((option) => ({
            ...option,
            value: 'overview:events',
            label: t('admin.newsletter.workspace.upcomingEvents'),
          })),
          ...options(['overview']).map((option) => ({
            ...option,
            value: 'overview:campaigns',
            label: t('admin.newsletter.workspace.campaigns'),
          })),
          ...options(['campaign-card']).map((option) => ({
            ...option,
            label: t('admin.newsletter.workspace.campaign'),
          })),
        ],
      },
      { label: t('admin.newsletter.workspace.writing'), options: options(writing) },
      {
        label: t('admin.newsletter.workspace.other'),
        options: options(types.filter((type) => !site.includes(type) && !writing.includes(type))),
      },
    ],
    patterns: [],
  };
}

/** The stored card carries the same fallback wording as the picker. */
export function editionBlockLabel(type: BlockType, t: (key: UiKey) => string) {
  const label = t(`admin.block.type.${type}`);
  return EMAIL_WEB_ONLY_BLOCKS.includes(type)
    ? `${label} · ${t('admin.newsletter.workspace.webOnly')}`
    : label;
}
