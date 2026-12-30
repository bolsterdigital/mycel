import type { MediaCredit, StoredMediaFocal } from '@mycel/core';

// One file a media picker offers (brief media-picker): shared by the server that lists them and
// the component that renders them, so neither invents its own shape.
export interface MediaChoice {
  id: string;
  /** The filename, the name an editor recognises. */
  label: string;
  /** Whether `media/<id>/thumb` exists; a failed or document upload has none. */
  thumb: boolean;
  focal?: StoredMediaFocal | undefined;
  /** A document, offered by a document slot's picker and not by an image slot's. */
  document?: boolean;
  /** A sound file, offered by a sound slot's picker and by no other. */
  audio?: boolean;
  /**
   * What a block card shows at rest (MY-110 A): a variant file at card scale for
   * `media/<id>/variant/<file>`, the pixel size for its aspect ratio, and the file's own caption
   * and credit, which a block inherits unless it overrides them. Absent for an image the
   * operator may not read or that is gone: the card then says so.
   */
  card?: {
    file: string;
    width: number;
    height: number;
    caption: Record<string, string>;
    credit: MediaCredit;
  } | null;
}

/** What the pickers offer, with what a form that came back had chosen beside it: each file once. */
export const withChosen = (
  offered: readonly MediaChoice[],
  chosen: readonly MediaChoice[] = []
): MediaChoice[] => [
  ...offered,
  ...chosen.filter((file) => !offered.some((other) => other.id === file.id)),
];
