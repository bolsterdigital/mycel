// Text beside an image or a title in WordPress as a `row`: which shapes become one, that
// the page then is a wide one, and that everything else keeps all of its content and is reported.
import { ContentDocumentInput } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { placeholder, plan } from './plan.js';

const heading = (text: string) =>
  `<!-- wp:heading --><h2 class="wp-block-heading">${text}</h2><!-- /wp:heading -->`;
const paragraph = (text: string) => `<!-- wp:paragraph --><p>${text}</p><!-- /wp:paragraph -->`;
const image = (id = 9, caption = '') =>
  `<!-- wp:image {"id":${id}} --><figure class="wp-block-image"><img src="x.jpg" alt="Een zaal"/>${caption && `<figcaption>${caption}</figcaption>`}</figure><!-- /wp:image -->`;
const buttons = (...links: [string, string][]) =>
  `<!-- wp:buttons --><div class="wp-block-buttons">${links
    .map(
      ([label, href]) =>
        `<!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link" href="${href}">${label}</a></div><!-- /wp:button -->`
    )
    .join('')}</div><!-- /wp:buttons -->`;
const column = (content: string) =>
  `<!-- wp:column --><div class="wp-block-column">${content}</div><!-- /wp:column -->`;
const columns = (list: string[], attrs = '') =>
  `<!-- wp:columns ${attrs}--><div class="wp-block-columns">${list.map(column).join('')}</div><!-- /wp:columns -->`;
const mediaText = (content: string, attrs: object = {}) => {
  const all = { mediaId: 9, mediaType: 'image', ...attrs };
  const media =
    all.mediaType === 'video'
      ? '<video src="v.mp4"></video>'
      : '<img src="x.jpg" alt="Een volle zaal"/>';
  return `<!-- wp:media-text ${JSON.stringify(all)} --><div class="wp-block-media-text"><figure class="wp-block-media-text__media">${media}</figure><div class="wp-block-media-text__content">${content}</div></div><!-- /wp:media-text -->`;
};

const item = (id: number, type: string, content: string) =>
  `<item><title>Stuk ${id}</title><link>https://oud.example/stuk-${id}/</link><wp:post_id>${id}</wp:post_id><wp:post_name>stuk-${id}</wp:post_name><wp:status>publish</wp:status><wp:post_type>${type}</wp:post_type><content:encoded><![CDATA[${content}]]></content:encoded></item>`;
function run(content: string, type = 'page') {
  const result = plan(
    `<rss><channel><language>nl</language><link>https://oud.example</link><item><title>Foto</title><wp:post_id>9</wp:post_id><wp:post_type>attachment</wp:post_type><wp:status>inherit</wp:status><wp:attachment_url>https://oud.example/f.jpg</wp:attachment_url></item>${item(1, type, content)}${item(2, 'page', '')}</channel></rss>`
  );
  const { document } = result.items[0]!;
  expect(ContentDocumentInput.safeParse(document).success).toBe(true);
  return {
    document,
    types: document.blocks.map((b) => b.type),
    props: document.blocks[0]!.props as Record<string, unknown>,
    report: result.report.map(({ code, block, detail }) => ({
      code,
      ...(block && { block }),
      ...(detail && { detail }),
    })),
  };
}
const WIDE = { code: 'item.wide' };
const words = (text: string) => ({
  nl: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
});

describe('text beside an image', () => {
  const row = {
    title: { nl: 'Onze zaal' },
    body: words('Elke vrijdag open.'),
    image: {
      mediaId: placeholder('media', 9),
      decorative: false,
      alt: { nl: 'Een volle zaal' },
    },
  };
  const content = heading('Onze zaal') + paragraph('Elke vrijdag open.');

  it('makes a media-text a row and its page a wide one, whatever side the image was on', () => {
    for (const mediaPosition of ['left', 'right']) {
      const { document, types, props, report } = run(mediaText(content, { mediaPosition }));
      expect(types).toEqual(['row']);
      expect(props).toEqual({ ...row, actions: [] });
      expect(document).toMatchObject({ presentation: { layout: 'frame' } });
      expect(report).toEqual([WIDE]);
    }
  });

  it('makes two columns a row when one holds only an image, with its caption and one button', () => {
    const text = content + buttons(['Kom langs', 'https://oud.example/stuk-2/']);
    for (const halves of [
      [image(9, 'De zaal in mei'), text],
      [text, image(9, 'De zaal in mei')],
    ]) {
      const { types, props } = run(columns(halves));
      expect(types).toEqual(['row']);
      expect(props).toMatchObject({
        title: { nl: 'Onze zaal' },
        actions: [
          {
            label: { nl: 'Kom langs' },
            target: { kind: 'item', itemId: placeholder('item', 2) },
          },
        ],
        image: { alt: { nl: 'Een zaal' }, caption: { nl: 'De zaal in mei' } },
      });
      expect(props.image).not.toHaveProperty('layout');
    }
  });

  it('opens a group around the text and reports the colour a row does not keep', () => {
    const group = `<!-- wp:group {"backgroundColor":"cyan"} --><div>${content}</div><!-- /wp:group -->`;
    const { types, report } = run(columns([image(), group]));
    expect(types).toEqual(['row']);
    expect(report).toEqual([
      { code: 'block.unwrapped', block: 'core/group', detail: 'backgroundColor=cyan' },
      WIDE,
    ]);
  });
});

it('makes two columns a row without an image when one holds only a title', () => {
  const { types, props } = run(columns([heading('Wat we doen'), paragraph('Bakken.')]));
  expect(types).toEqual(['row']);
  expect(props).toEqual({ title: { nl: 'Wat we doen' }, body: words('Bakken.'), actions: [] });
});

describe('what is no row keeps its content', () => {
  const text = heading('Kop') + paragraph('Tekst.');
  const cases: [string, string, string[], object[]][] = [
    [
      'a media-text without a title',
      mediaText(paragraph('Tekst.')),
      ['image', 'rich-text'],
      [{ code: 'block.unwrapped', block: 'core/media-text', detail: 'text beside media' }],
    ],
    [
      'a media-text with its image on the right, after its text',
      mediaText(paragraph('Tekst.'), { mediaPosition: 'right' }),
      ['rich-text', 'image'],
      [{ code: 'block.unwrapped', block: 'core/media-text', detail: 'text beside media' }],
    ],
    [
      'a media-text with a video',
      mediaText(text, { mediaType: 'video' }),
      ['heading', 'rich-text'],
      [
        { code: 'block.unwrapped', block: 'core/media-text', detail: 'text beside media' },
        { code: 'block.skipped', block: 'core/video' },
      ],
    ],
    [
      'an image that is not in the export',
      mediaText(text, { mediaId: 77 }),
      ['heading', 'rich-text'],
      [
        { code: 'block.unwrapped', block: 'core/media-text', detail: 'text beside media' },
        { code: 'block.media-missing', block: 'core/image' },
      ],
    ],
    [
      'two columns of text',
      columns([text, text]),
      ['heading', 'rich-text', 'heading', 'rich-text'],
      [{ code: 'block.unwrapped', block: 'core/columns', detail: '2 columns' }],
    ],
    [
      'three columns',
      columns([image(), text, image()]),
      ['image', 'heading', 'rich-text', 'image'],
      [{ code: 'block.unwrapped', block: 'core/columns', detail: '3 columns' }],
    ],
    [
      'a second title beside the image',
      columns([image(), text + text]),
      ['image', 'heading', 'rich-text', 'heading', 'rich-text'],
      [{ code: 'block.unwrapped', block: 'core/columns', detail: '2 columns' }],
    ],
    [
      'two buttons',
      columns([image(), text + buttons(['A', 'https://a.example'], ['B', 'https://b.example'])]),
      ['image', 'heading', 'rich-text'],
      [
        { code: 'block.unwrapped', block: 'core/columns', detail: '2 columns' },
        { code: 'block.skipped', block: 'core/buttons' },
      ],
    ],
  ];
  it.each(cases)('%s', (_name, content, types, report) => {
    const result = run(content);
    expect(result.types).toEqual(types);
    expect(result.report).toEqual(report);
    expect(result.document).not.toHaveProperty('presentation');
  });

  it('an article, which has no wide layout', () => {
    const { types, report } = run(mediaText(text), 'post');
    expect(types).toEqual(['image', 'heading', 'rich-text']);
    expect(report.map((l) => l.code)).toEqual(['block.unwrapped']);
  });
});
