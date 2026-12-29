// SSR controls are the no-script storage contract: unknown and unread ids must remain editable.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { Arranged } from '#lib/editor/block-form.js';
import BlockFields from './BlockFields.svelte';

const id = '01900000-0000-7000-8000-00000000f000';
const props = {
  values: { 'b.f.p.formId': id },
  locales: ['nl'],
  idPrefix: 'f',
  prefix: 'b.f.',
  media: [],
  base: '/admin/probe',
  upload: false,
  issues: [],
  locale: 'nl',
};
const refs = { items: [], people: [], personGroups: [] };
for (const type of ['form', 'signup-form'] as const)
  describe(type, () => {
    const block = { type, image: null };
    it('offers names as native options, retaining the stored id and a management link', () => {
      const html = render(BlockFields, {
        props: {
          ...props,
          block,
          references: { ...refs, forms: [{ id, label: 'Contact <ons>' }] },
        },
      }).body;
      expect(html).toContain('name="b.f.p.formId"');
      expect(html).toContain(`<option value="${id}" selected="">Contact &lt;ons></option>`);
      expect(html).toContain('href="/admin/probe/forms"');
      expect(html).not.toContain('<form');
    });
    it('keeps an unknown id selected even when the list is empty', () => {
      const html = render(BlockFields, {
        props: { ...props, block, references: { ...refs, forms: [] } },
      }).body;
      expect(html).toContain(
        `<option value="${id}" selected="">Ontbrekend formulier (${id})</option>`
      );
    });
    it('retains the raw editable reference without form access', () => {
      const html = render(BlockFields, {
        props: { ...props, block, references: { ...refs, forms: null } },
      }).body;
      expect(html).toContain(`value="${id}"`);
      expect(html).toContain('type="text"');
      expect(html).not.toContain('/admin/probe/forms');
      expect(html).not.toContain('<select name="b.f.p.formId"');
    });
  });

describe('overview', () => {
  const block = { type: 'overview' as const, image: null };
  const section = '01900000-0000-7000-8000-00000000f001';
  const item = '01900000-0000-7000-8000-00000000f002';
  const html = (sectionChoices?: { id: string; label: string }[]) =>
    render(BlockFields, {
      props: {
        ...props,
        block,
        values: {
          'b.f.p.sectionId': section,
          'b.f.p.pinned.rows': '1',
          'b.f.p.pinned.0.itemId': item,
        },
        references: {
          ...refs,
          items: [{ id: item, label: 'Pepernoten (/pepernoten)' }],
          ...(sectionChoices ? { sectionChoices } : {}),
        },
      },
    }).body;
  it('offers the sections by name and the pins by title, both native selects', () => {
    const out = html([{ id: section, label: 'Buurt' }]);
    expect(out).toContain('<select name="b.f.p.sectionId"');
    expect(out).toContain('<option value="">Alle rubrieken</option>');
    expect(out).toContain(`<option value="${section}" selected="">Buurt</option>`);
    expect(out).toContain(`<option value="${item}" selected="">Pepernoten (/pepernoten)</option>`);
  });
  it('keeps the section id editable where no list is offered', () => {
    const out = html();
    expect(out).not.toContain('<select name="b.f.p.sectionId"');
    expect(out).toContain(`value="${section}"`);
  });
});

describe('overview dossier filter (MY-260)', () => {
  const dossier = '01900000-0000-7000-8000-00000000f003';
  const gone = '01900000-0000-7000-8000-00000000f004';
  const html = (chosen: string) =>
    render(BlockFields, {
      props: {
        ...props,
        block: { type: 'overview', image: null },
        values: { 'b.f.p.dossierId': chosen },
        references: { ...refs, dossierChoices: [{ id: dossier, label: 'Betaalbaar wonen' }] },
      },
    }).body;
  it('offers only dossier pages, and keeps one that is gone selected and named', () => {
    expect(html(dossier)).toContain(
      `<option value="${dossier}" selected="">Betaalbaar wonen</option>`
    );
    expect(html(dossier)).toContain('<option value="">Geen dossierfilter</option>');
    expect(html(gone)).toContain(
      `<option value="${gone}" selected="">Ontbrekend dossier (${gone})</option>`
    );
  });
});

describe('the image of a row', () => {
  it('says what happens without one, and has no box to tick beside the picker', () => {
    const html = render(BlockFields, {
      props: { ...props, values: {}, block: { type: 'row' as const, image: null } },
    }).body;
    expect(html).toContain('Zonder beeld staat de kop links en de tekst rechts.');
    expect(html).not.toContain('p.image.present');
    // The picker stands before what belongs to a chosen image, which block-row.css then shows.
    expect(html.indexOf('data-name="b.f.p.image.mediaId"')).toBeLessThan(
      html.indexOf('class="ui-image-use"')
    );
  });
});

describe('call to action', () => {
  const html = (wide: boolean) =>
    render(BlockFields, {
      props: {
        ...props,
        block: { type: 'cta' as const, image: null },
        values: { 'b.f.p.variant': 'card', 'b.f.p.width': 'wide', 'b.f.p.align': 'end' },
        wide,
        groups: { display: 'Weergave', source: 'Bron' },
      },
    }).body;
  it('offers width and alignment on a reading page only, for a wide page decides them', () => {
    for (const key of ['width', 'align']) {
      expect(html(false)).toContain(`name="b.f.p.${key}"`);
      expect(html(true)).not.toContain(`name="b.f.p.${key}"`);
    }
    expect(html(true)).toContain('name="b.f.p.variant"');
  });
});

describe('gallery', () => {
  const media = ['a', 'b', 'c'].map((m) => ({ id: m, label: `${m}.jpg`, thumb: true }));
  const list = 'b.f.p.images';
  const html = (photos: number, arranged?: Arranged) =>
    render(BlockFields, {
      props: {
        ...props,
        arranged,
        block: { type: 'gallery' as const, image: null },
        media,
        upload: true,
        groups: { display: 'Weergave', source: 'Bron' },
        values: {
          [`${list}.rows`]: String(photos),
          [`${list}.0.alt.nl`]: 'Het plein',
          ...Object.fromEntries(
            Array.from({ length: photos }, (_, i) => [`${list}.${i}.mediaId`, media[i % 3]!.id])
          ),
        },
      },
    }).body;
  const count = (body: string, part: string) => body.split(part).length - 1;
  /** What stands on the page itself: every dialog out, the innermost first. */
  const onPage = (body: string): string => {
    const without = body.replace(/<dialog\b(?:(?!<dialog\b)[\s\S])*?<\/dialog>/g, '');
    return without === body ? body : onPage(without);
  };
  const TEXT_FIELD = /type="text"|<textarea/;

  it('asks an empty one for photos and nothing else', () => {
    const page = onPage(html(0));
    expect(page).toContain('Foto’s kiezen');
    expect(page).not.toMatch(TEXT_FIELD);
    // How it looks is still posted, so a save changes nothing, and is not there to see.
    expect(page).toMatch(/<details[^>]* hidden[^>]*>\s*<summary>(<!---->)*Weergave/);
    expect(page).toContain('name="b.f.p.variant"');
  });

  it('keeps every text field in the dialog of its photo, under the name it is saved by', () => {
    const body = html(3);
    expect(onPage(body)).not.toMatch(TEXT_FIELD);
    expect(onPage(body)).toContain('Beschrijf foto’s');
    for (const i of [0, 1, 2])
      for (const field of ['alt.nl', 'decorative', 'caption.nl', 'caption.nl.mode', 'from'])
        expect(count(body, ` name="${list}.${i}.${field}"`), `${i} ${field}`).toBe(1);
  });

  it('holds the library once, whatever the number of photos, and not at all when it is full', () => {
    for (const photos of [0, 2, 12]) {
      const body = html(photos);
      expect(count(body, ` name="pick.${list}"`), `${photos}`).toBe(media.length);
      // A photo's own picker comes with its choice; the script fetches the rest.
      for (let i = 0; i < photos; i++)
        expect(count(body, ` name="${list}.${i}.mediaId"`), `${photos} ${i}`).toBe(1);
    }
    expect(html(24)).not.toContain(` name="pick.${list}"`);
  });

  it('at its maximum offers no more, and names the chosen photos that did not fit', () => {
    const page = onPage(html(24, { list, step: 'pick', at: 0, left: ['een-te-veel.jpg'] }));
    expect(page).toContain('De galerij is vol');
    expect(page).toMatch(/role="status"[\s\S]*een-te-veel\.jpg/);
    expect(page).not.toContain('Foto’s toevoegen');
  });
});
