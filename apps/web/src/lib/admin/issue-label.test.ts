import { describe, expect, it } from 'vitest';
import { ui } from '../../i18n/index.js';
import { fieldAnchor, fieldWords, issueWords } from './issue-label.js';

const t = ui('en');
const locales = ['nl', 'en'];

describe('issueWords', () => {
  const words = (path: string) => issueWords(t, path, locales);

  it('names an issue by the label of its field, its locale and its block', () => {
    expect(words('title.en')).toBe('Title (en)');
    expect(words('seo.description.nl')).toBe(`${t('admin.content.field.seoDescription')} (nl)`);
    expect(words('blocks.2.props.text.en')).toBe('Block 3: Text (en)');
    expect(words('featuredImageId')).toBe(t('admin.content.field.featuredImage'));
    expect(words('seo.imageId')).toBe(t('admin.content.field.shareImage'));
    expect(words('heroImageId')).toBe(t('admin.content.field.heroImage'));
    expect(words('heroAlt.en')).toBe(`${t('admin.content.field.heroAlt')} (en)`);
    expect(words('featured.description.en')).toBe(
      `${t('admin.content.field.featuredDescription')} (en)`
    );
  });

  it('says which photo of a gallery an issue is about', () => {
    expect(words('blocks.2.props.images.5.alt')).toBe(
      `Block 3: ${t('admin.block.field.alt')} of photo 6`
    );
    expect(words('blocks.0.props.images')).toBe(`Block 1: ${t('admin.block.field.images')}`);
  });

  it('shows a path it has no label for as it is', () => {
    expect(words('somethingElse')).toBe('somethingElse');
    expect(words('blocks.2')).toBe('blocks.2');
  });
});

describe('fieldWords', () => {
  const words = (name: string, list?: boolean) => fieldWords(t, name, locales, list);

  it('names a refused field of the form: of the document, a block, a photo or a whole list', () => {
    expect(words('teaser')).toBe(t('admin.content.field.teaser'));
    expect(words('b.abc.p.text.nl')).toBe('Text (nl)');
    expect(words('b.abc.p.images.1.alt.nl')).toBe(`${t('admin.block.field.alt')} of photo 2 (nl)`);
    expect(words('new.p.images', true)).toBe('Images');
    expect(words('new.p.caption.nl.mode')).toBe(`${t('admin.block.field.caption')} (nl)`);
    expect(words('b.abc.p')).toBe(t('admin.block.title'));
  });
});

describe('fieldAnchor', () => {
  it('links the writer to its own surface, not to a mangled block id', () => {
    expect(fieldAnchor('articleEditor', 'nl')).toBe('articleEditor');
  });
  it('keeps the rule for document fields, locales and block fields', () => {
    expect(fieldAnchor('teaser', 'nl')).toBe('teaser');
    expect(fieldAnchor('locales', 'nl')).toBe('locale-nl');
    expect(fieldAnchor('b.abc.p.text.nl', 'nl')).toBe('b-abc-p-text-nl');
    expect(fieldAnchor('new.p.text.nl', 'nl')).toBe('b-new-p-text-nl');
  });
});
