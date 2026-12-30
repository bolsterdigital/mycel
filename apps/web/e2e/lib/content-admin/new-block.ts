// A block of the edit screen that is not stored yet, typed beside one that is. Whatever shows the
// form again has to bring it back: a login in between, someone else's save, an address the save
// refuses. What is stored in the end reads as one line per block, so a lost block and a misplaced
// one both show in a failure. Rejected: checking the screen after the save, which shows the new
// block's card and not whether its words were stored with it.

import { toMarkdown, type RichTextDoc } from '@mycel/core';
import { type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { callApi } from '../api';
import { storedBlocks } from '../editor';

/** A page in Dutch with one heading, and the address that opens a new text block before it. */
export async function pageWithHeading(request: APIRequestContext, slug: string) {
  const { item, revision } = await callApi<{ item: { id: string }; revision: { id: string } }>(
    request,
    'content.item.create',
    {
      slug,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Herstel' },
        blocks: [{ id: 'kop', type: 'heading', version: 1, props: { text: { nl: 'Kop' } } }],
      },
    }
  );
  const edit = `/admin/probe/content/${item.id}`;
  return {
    edit,
    revision: revision.id,
    withNewText: `${edit}?insert=rich-text&place=before&anchor=kop`,
    /** The stored blocks in their order, each as its type and words. */
    stored: async () =>
      (await storedBlocks(request, item.id)).map(
        ({ type, props }) =>
          `${type}: ${props.text?.nl ?? toMarkdown(props.content?.['nl'] as RichTextDoc)}`
      ),
  };
}

/** The text field of the block that is not stored yet. */
export const newText = (page: Page): Locator =>
  page.locator('#block-new').getByLabel('Tekst', { exact: true });
