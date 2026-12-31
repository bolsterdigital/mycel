// A card that was pasted again, until the save: what the card it copies shows at rest, without its
// fields, and what those fields said when it was pasted. The save reads those under the copy's own
// id, as it reads the fields of any block.
// Rejected: a second set of the card's fields. They are the server's HTML, named and labelled by
// block id, and the next screen brings them anyway.
import type { Attrs } from '@tiptap/pm/model';

/** What `blockPrefix` in `server/content/edit-form.ts` puts before the name of a block's field. */
const prefix = (blockId: string) => `b.${blockId}.`;

/** The values of one block's fields in the form, by their name within the block. */
export function cardFields(form: HTMLFormElement | null, blockId: string): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!form) return fields;
  const start = prefix(blockId);
  for (const [name, value] of new FormData(form))
    // The first of a name counts, as on the server.
    if (name.startsWith(start) && typeof value === 'string')
      fields[name.slice(start.length)] ??= value;
  return fields;
}

export function copiedCard(
  { blockId, blockType, fields }: Attrs,
  source: Element | undefined,
  label: (type: string) => string
): HTMLElement {
  const view = document.createElement('div');
  view.className = 'editor-copied';
  const words = document.createElement('p');
  words.textContent = label(
    source?.querySelector('.ui-block-card-type')?.textContent?.trim() ?? blockType ?? ''
  );
  view.append(words);
  const rest = source?.querySelector('[data-block-rest]')?.cloneNode(true);
  if (rest instanceof HTMLElement) {
    // To look at only: its links and players belong to the card it was copied from.
    rest.inert = true;
    rest.removeAttribute('data-block-rest');
    for (const element of rest.querySelectorAll('[id]')) element.removeAttribute('id');
    view.append(rest);
  }
  for (const [name, value] of Object.entries((fields ?? {}) as Record<string, string>)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = `${prefix(blockId)}${name}`;
    input.value = value;
    view.append(input);
  }
  return view;
}
