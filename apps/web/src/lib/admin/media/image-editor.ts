// What the image editor's host does outside its components: talk to the site's own media routes.
// `send` is the one upload every admin script uses; it is a static module, so it is imported by
// its address, as AdminScript does. Rejected: a second upload in the bundle, which would drift in
// its limits and its reading of an expired session.
import type { DraftBrandProfile, Font, FontSource } from 'dreamkit-image-editor';

/** The same shape as `HouseStyle` on the server, which a browser module may not import. */
export interface EditorStyle {
  key: string;
  profiles: [DraftBrandProfile, ...DraftBrandProfile[]];
  /** By `key:weight` for a catalogue font, by the asset's id for the site's own. */
  fonts: Record<string, { url: string; weight: string }>;
  logo: string | null;
}

/** A photo from Media as `media/create/source` describes it. */
export interface PhotoFacts {
  id: string;
  filename: string;
  url: string;
  /** Its licence does not say that it may be adapted; the editor has to. */
  confirm: boolean;
  maker: string;
  source: string;
  licence: string;
}

/** The chosen photo; the host holds it, because the picker goes while the colour layout is on. */
export interface PhotoState {
  chosen: string;
  facts: PhotoFacts | null;
  confirmed: boolean;
  problem: 'signedOut' | 'forbidden' | 'photo.failed' | null;
  /** The server's own sentence about why this photo may not be used. */
  refused: string;
  fetching: boolean;
  /** Whether the photo layout is on, so the image holds this photo. */
  shown: boolean;
  /** Counts choices: an answer to an earlier one is dropped. */
  turn: number;
}
export const noPhoto = (): PhotoState => ({
  chosen: '',
  facts: null,
  confirmed: false,
  problem: null,
  refused: '',
  fetching: false,
  shown: false,
  turn: 0,
});

type Reason = 'signed-out' | 'forbidden' | 'too-large' | 'rejected' | 'unknown';
export interface Sent {
  choice?: { id: string };
  error?: string;
  reason?: Reason;
}
type Send = (url: string, file: File, onProgress?: (percent: number) => void) => Promise<Sent>;

const adminModule = (path: `/_admin/${string}.js`) =>
  import(/* @vite-ignore */ new URL(path, document.baseURI).href);

export const upload = async (...[url, file, onProgress]: Parameters<Send>): Promise<Sent> => {
  const { send } = (await adminModule('/_admin/upload-file.js')) as { send: Send };
  return send(url, file, onProgress);
};

/** Shows the copy button of a field that was added after copy.js ran. */
export async function offerCopy(field: HTMLElement): Promise<void> {
  const button = field.querySelector('button[data-copy]');
  const copy = (await adminModule('/_admin/copy.js')) as { offerCopy(button: Element): void };
  if (button?.isConnected) copy.offerCopy(button);
}

/** An expired session is a redirect that `fetch` follows, so it shows as the login's address. */
const signedOut = (response: Response) => new URL(response.url).pathname === '/admin/login';

export async function photoFacts(
  base: string,
  id: string
): Promise<{ facts: PhotoFacts } | { problem: PhotoState['problem']; refused?: string }> {
  try {
    const response = await fetch(`${base}/media/create/source?id=${encodeURIComponent(id)}`, {
      headers: { accept: 'application/json' },
    });
    if (signedOut(response)) return { problem: 'signedOut' };
    if (response.status === 403) return { problem: 'forbidden' };
    const body = (await response.json()) as PhotoFacts & { error?: string };
    if (response.ok) return { facts: body };
    return body.error ? { problem: null, refused: body.error } : { problem: 'photo.failed' };
  } catch {
    return { problem: 'photo.failed' };
  }
}

/** The photo's pixels: its widest variant, from the admin's own origin, so a canvas may export. */
export async function photoFile(facts: PhotoFacts): Promise<File | null> {
  try {
    const response = await fetch(facts.url);
    if (!response.ok) return null;
    return new File([await response.blob()], facts.filename, { type: 'image/webp' });
  } catch {
    return null;
  }
}

/** Copies the photo's maker, source and licence to the new item; false when that did not happen. */
export async function copyOrigin(
  base: string,
  id: string,
  photo: { id: string; confirmed: boolean }
): Promise<boolean> {
  const data = new FormData();
  data.set('id', id);
  data.set('source', photo.id);
  if (photo.confirmed) data.set('confirmed', 'yes');
  try {
    const response = await fetch(`${base}/media/create/origin`, {
      method: 'POST',
      body: data,
      headers: { accept: 'application/json' },
    });
    return response.ok && !signedOut(response);
  } catch {
    return false;
  }
}

/**
 * The file a profile's font is drawn with. The site's own font goes as bytes, because the package
 * holds them against the hash in the profile; a login page or a replaced file fails there.
 */
export async function fontSource(
  style: Pick<EditorStyle, 'fonts'>,
  { face, weight }: Font
): Promise<FontSource> {
  const source = style.fonts[face.kind === 'asset' ? face.asset.id : `${face.key}:${weight}`];
  if (!source) throw new Error('unknown font');
  if (face.kind === 'catalog') return source;
  const response = await fetch(source.url);
  if (!response.ok) throw new Error('font unavailable');
  return { bytes: await response.arrayBuffer(), weight: source.weight };
}

/** The public file name: the title in plain letters, or a fixed word when nothing is left of it. */
export function imageName(title: string): string {
  const words = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  return `${words || 'image'}.png`;
}
