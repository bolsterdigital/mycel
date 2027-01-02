// The render model (brief #8c § 1): one published locale of one published revision, with every
// tenant reference already resolved, as plain data. The components and the Markdown renderer are
// functions of this model and nothing else: no database access, no `{ nl, en }` maps, no paths
// of restricted media or unpublished items. #11 builds the same model from an authorised
// revision for its preview; #19 adds the reader's view.
//
// Paths in the model are site-root paths (`/media/<id>/w640.avif`, `/<slug>`) or external URLs.
// `base` is the prefix of the current address form (`''` on a hostname, `/probe` in the dev
// path form); HTML prepends it, Markdown makes the path absolute through `siteUrl`. Rejected:
// storing finished hrefs, which would make the Markdown of a dev request carry the dev prefix.

import type { RenderOverviewFilters } from './overview-filters.js';
import type { RenderOverviewSearch } from './overview-search.js';
import type { framingAttributes } from './framing.js';
import type { ChartLanguage } from '@mycel/chart';
import type { ChartSpec } from '@mycel/chart/check';
import { bunnyStreamVideoUrl, type EmbedId } from '@mycel/core';
import type {
  BlockProps,
  DocumentHeader,
  CampaignCardReason,
  CampaignKind,
  CampaignPhase,
  PublicPersonCard,
  CreditKind,
  FormField,
  MediaCredit,
  ProofChallenge,
  RichTextDoc,
  Section,
  socialConversationLinks,
  TranscriptCue,
  Chapter,
} from '@mycel/core';

/** UI text that does not come from the document (ADR 007), resolved for the model's locale. */
export interface BlockCopy {
  callout: { info: string; note: string; warning: string };
  /** What a carousel of images is called for assistive technology. */
  galleryCarousel: string;
  audioDownload: string;
  audioTranscript: string;
  /** Per kind of image, `{name}` filled by the renderer: 'Foto: {name}'. */
  credit: Record<CreditKind, string>;
  /** `{provider}` filled by the renderer. */
  videoOn: string;
  /** The play button of a placed player; `{title}` and `{provider}` filled by the renderer. */
  videoPlay: string;
  socialConversation: string;
  videoCredit: string;
  videoYouTube: string;
  footnotes: string;
  footnoteBack: string;
  /** The cover header's arrow down to the content. */
  toContent: string;
  /** The line in a timeline between what happened and what is still to come (MY-278). */
  timelineNow: string;
  /** The words of the lightbox; `count` holds `{n}` and `{total}`. */
  lightbox: {
    enlarge: string;
    dialog: string;
    close: string;
    previous: string;
    next: string;
    zoom: string;
    count: string;
  };
  honeypotLabel: string;
  /** What stands where an event's form was, once registration closed. */
  registrationOver: string;
  summaryTitle: string;
  /** Where a membership form's tier sells nothing now (MY-254 PR 4). */
  membershipUnavailable: string;
  /** A membership shown while the site cannot take a payment (`MembershipPlan.svelte`). */
  membershipPlan: {
    kind: string;
    per: Record<'month' | 'year', string>;
    notYet: string;
    notYetText: string;
    /** With the newsletter to offer. */
    notYetNewsletter: string;
  };
  /** A campaign card's and a closed campaign form's words (ADR 033 rule 4). */
  campaign: {
    kind: Record<CampaignKind, string>;
    phase: Record<CampaignPhase, string>;
    /** What the counter counts, per kind: 'Handtekeningen'. */
    unit: Record<CampaignKind, string>;
    /** `{target}`: 'Doel: 5.000'. */
    goal: string;
    /** Nothing counted yet, per kind: 'Nog geen handtekeningen'. */
    none: Record<CampaignKind, string>;
    /** `{date}`: a campaign that opens on a known day. */
    opensOn: string;
    /** The action column's heading on a landing page outside open participation. */
    heading: Record<'upcoming' | 'closed', string>;
    /** The button to the landing page while participation is open, per kind. */
    act: Record<CampaignKind, string>;
    /** The button to the landing page otherwise. */
    more: string;
    /** The buttons under a full card's shortened campaign text (campaign-body.js). */
    readMore: string;
    readLess: string;
    /** Where a card's text leaves blocks out: the link to the rest on the landing page. */
    readOn: string;
    /** In place of a form whose campaign does not accept participation now. */
    notOpen: Record<'upcoming' | 'closed', string>;
  };
  /** The page links under an overview with an archive. */
  overview: { older: string; newer: string; label: string; restricted: string };
}

export interface RenderImage {
  /** `''` for a decorative image. */
  alt: string;
  width: number;
  height: number;
  /** A WebP variant of moderate width, for browsers that ignore `srcset`. */
  src: string;
  /** WebP widths for the `<img>`, AVIF widths for the `<source>`; `''` when there are none. */
  srcset: string;
  avifSrcset: string;
  caption: string | null;
  /**
   * Who made it and the licence it is used under: its words in this locale and the
   * licence text it links to (null for a statement such as "All rights reserved").
   */
  credit:
    | (MediaCredit & {
        photographerHref?: string | null;
        licence?: { label: string; href: string | null } | null;
      })
    | null;
  /** The focal point quantised to steps of 10 % (0..10), rendered as classes under the CSP. */
  focal: { x: number; y: number };
  framing?: ReturnType<typeof framingAttributes>;
  /** The widest public WebP variant, which the lightbox opens; null without a variant. */
  large: { src: string; width: number; height: number } | null;
}

/** An article's line under its header; each part is absent when the article has none. */
export interface RenderMeta {
  date: { iso: string; label: string } | null;
  byline: string | null;
  /** Structured public links; previews can keep the plain-text byline. */
  bylineParts?: { text: string; href?: string }[];
  /** Every section it stands in, in the editor's order (ADR 012 rule 1); a card names the first. */
  sections: { name: string; href?: string }[];
}

/**
 * An article's corrections after its body (ADR 012 rule 1): the heading and each dated note in
 * this locale, in the order the editor added them. Absent where there are none to show.
 */
export interface RenderCorrections {
  title: string;
  entries: { date: { iso: string; label: string }; text: string }[];
}

/**
 * An event page's when and where under its lead, with the words of its labels: `iso` is
 * the start as an HTML local date and time, in the site's zone like the label.
 */
export interface RenderEvent {
  when: { iso: string; label: string; term: string };
  where: { text: string; term: string } | null;
  online: { href: string; text: string; term: string } | null;
  /**
   * How to register: until when or that it closed, and the button there. `text` is null when it
   * simply closes as the event starts; `action` is null once closed.
   */
  registration: { term: string; text: string | null; action: RenderAction | null } | null;
}

/** The lead and hero image between an item's title and its blocks (#86). */
export interface RenderIntro {
  lead: string | null;
  hero: RenderImage | null;
  /**
   * `cover` and `split` only with a hero image to fill them with (brief #105 rule 8); `split` is a
   * page's (ADR 025, amended 2026-11-23).
   */
  header: DocumentHeader;
  /** The front page in the frame layout under a standard header: the `h1` is read, not seen. */
  titleHidden?: boolean;
  article?: {
    series?: string;
    portraits: boolean;
    initial: boolean;
    readingTime: string | null;
    authors: { name: string; href: string | null; image: RenderImage | null }[];
  };
  /** The split header's one button; absent without one or when its target is unavailable. */
  action?: RenderAction | null;
  meta: RenderMeta | null;
  /** Absent on everything but an event page with a start. */
  vacancy?: {
    facts: { term: string; value: string }[];
    action: { href: string; label: string } | null;
  };
  event?: RenderEvent | null;
  /**
   * The media profile's recording on top (ADR 025, amended 2026-11-27): the article's first
   * `video` block, rendered between the lead and the meta line instead of a hero image. The
   * model keeps the block and names it `lifted`, so the body skips it.
   */
  recording?: Extract<RenderBlock, { type: 'video' }>;
  /**
   * The show an episode belongs to, above its title and under its player (ADR 046 rule 5): the
   * podcast's name and cover as one link to its page, the season and number, and where to
   * subscribe. Absent on everything but an episode of a podcast that is on.
   */
  episode?: RenderEpisodeShow;
  /**
   * An episode's own MP3 (ADR 046 rules 4 and 7): the same-site play action, never the file. With
   * a recording on top too, the video keeps its place and this is the listening version under it.
   */
  audio?: RenderEpisodeAudio;
}

export interface RenderEpisodeShow {
  title: string;
  /** The podcast's page, a site-root path the renderer bases. */
  href: string;
  cover: RenderImage | null;
  /** "Season 2, episode 5", or null when the editor gave neither. */
  position: string | null;
  links: readonly { kind: Section['links'][number]['kind']; url: string; label: string | null }[];
  /** The podcast's feed, a path under the site. */
  feed: string;
  support: { url: string; label: string | null } | null;
  /**
   * Where this reader makes a podcast address of their own (ADR 048), `href` a path under the
   * site: on an episode that is not public, for a reader who may hear it. Null for everybody else.
   */
  personal: { href: string; label: string } | null;
}

export interface RenderEpisodeAudio {
  /** The play action, a site-root path a form posts to. */
  play: string;
  /** The article's title, for the player's name. */
  title: string;
  duration: { iso: string; label: string } | null;
}

/** A podcast on a page with its newest episode (the `podcast` block); paths are site-root paths. */
export interface RenderPodcast {
  title: string;
  /** The podcast's page. */
  href: string;
  description: string | null;
  /** Decorative: the name beside it says what it is. */
  cover: RenderImage | null;
  /** Null while nothing is published in this locale. */
  episode: {
    title: string;
    href: string;
    /** "season 2, ep. 5", or null when the editor gave neither. */
    position: string | null;
    date: { iso: string; label: string };
    duration: { iso: string; label: string } | null;
    /** For members: named so and without a play button, because nobody hears it here. */
    restricted: boolean;
    /** The play action of its own sound; null when it plays on its own page only. */
    play: string | null;
  } | null;
}

export interface RenderAction {
  label: string;
  /** A site-root path (`/x`) or an external URL. */
  href: string;
}

export interface MembershipPlan {
  name: string;
  prices: { interval: 'month' | 'year'; amount: string }[];
  /** The newsletter of the site's paywall setting, in place of joining. */
  newsletter?: { href: string; label: string };
}

export interface RenderForm {
  formId: string;
  /**
   * A membership form (MY-254 PR 4): the tier's prices to choose from, posted as
   * `membership-interval`; null when the tier sells nothing now, absent on every other form.
   * `plan` is there while the site cannot take a payment (ADR 050 rule 9): the name and prices to
   * show instead of the form.
   */
  membership?: {
    legend: string;
    options: { value: string; label: string }[];
    plan?: MembershipPlan;
  } | null;
  startedToken?: string;
  /** The ALTCHA challenge the form script solves (`forms/proof.ts`); fresh per render. */
  proof?: ProofChallenge;
  /**
   * How this visitor reached the page (`arrivalText`), posted back as `_arrival`; null or absent
   * while the site records none (ADR 044 rule 4). Per visit, like the token above.
   */
  arrival?: string | null;
  submitLabel: string;
  /** Shown on the page's thank-you page after a successful post. */
  thankYou: string;
  version?: string;
  conditionalHelp?: string;
  fields: {
    id?: string;
    baseRequired?: boolean;
    pattern?: string;
    activeWhen?: FormField['activeWhen'];
    requiredWhen?: FormField['requiredWhen'];
    name: string;
    type: FormField['type'];
    layout?: 'compact' | 'half';
    label: string;
    required: boolean;
    help?: string;
    conditional?: boolean;
    options?: { value: string; label: string }[];
    value?: string;
    min?: number;
    max?: number;
    maxLength?: number;
    /** An amount field's choices, with their label in the page's locale ("€ 25"). */
    presets?: { value: string; label: string }[];
    /** The localized option and input for a custom amount, absent when it is unavailable. */
    customAmount?: { choice: string; name: string; option: string; label: string };
    /** A gift's choice of once, monthly or yearly, posted as `<name>-interval` (MY-254). */
    intervals?: { legend: string; options: { value: string; label: string }[] };
  }[];
}

/**
 * A campaign as a card or a closed form shows it (ADR 033 rule 4): only aggregates, never a
 * participant. `revisionId` is the landing page's published revision; the host page's ETag
 * digests it with the phase and the count (rule 6).
 */
export interface RenderCampaign {
  campaignId: string;
  kind: CampaignKind;
  phase: CampaignPhase;
  /** The landing page's site-root path in this locale. */
  href: string;
  title: string;
  summary: string | null;
  /** Decorative: the heading beside it names the campaign. */
  image: RenderImage | null;
  /** A fundraiser counts `raised` (minor units) against a target in minor units. */
  counter: {
    participants: number;
    raised: { amount: number; currency: string } | null;
    target: number | null;
  } | null;
  /** Not open yet with a known opening: the date in the site's words; else null. */
  opens: { iso: string; label: string } | null;
  revisionId: string;
}

type Width = 'content' | 'wide' | 'full';
type Align = 'start' | 'center' | 'end';

export type RenderBlock = { id: string } & (
  | { type: 'heading'; text: string }
  | {
      type: 'people-grid';
      showRole: boolean;
      showBio: boolean;
      showContact: boolean;
      people: (PublicPersonCard & { image: RenderImage | null; href: string | null })[];
    }
  | {
      type: 'rich-text';
      doc: RichTextDoc;
      /** Set on the heading split off above a float (`float-order.ts`): the block it came from. */
      sourceId?: string;
    }
  | { type: 'paywall' }
  | {
      type: 'image';
      layout: 'content' | 'wide' | 'full' | 'float-left' | 'float-right';
      image: RenderImage | null;
    }
  | {
      type: 'hero';
      variant: 'minimal' | 'cover' | 'split';
      title: string;
      body: string | null;
      image: RenderImage | null;
      actions: RenderAction[];
      width: Width;
      align: Align;
    }
  | {
      type: 'cta';
      variant: BlockProps<'cta'>['variant'];
      continueReading: boolean;
      title: string;
      body: string | null;
      actions: RenderAction[];
      width: BlockProps<'cta'>['width'];
      align: Align;
    }
  | {
      type: 'cards';
      accent: 'none' | 'bar' | 'filled';
      width: Width;
      cards: { title: string; body: string | null; actions: RenderAction[] }[];
    }
  | {
      type: 'file-download';
      title: string | null;
      body: string | null;
      /** Only what a visitor may fetch; a restricted, deleted or failed file is left out. */
      files: { label: string; href: string; meta: string }[];
    }
  | {
      type: 'audio';
      title: string;
      /** Null when a visitor may not fetch it: restricted, deleted or failed. */
      file: { href: string; meta: string } | null;
      transcript: string | null;
    }
  | {
      type: 'gallery';
      variant: 'grid' | 'carousel';
      width: Width;
      /** Only what a visitor may see; a restricted, deleted or failed image is left out. */
      images: RenderImage[];
    }
  | {
      type: 'timeline';
      title: string | null;
      /** In the order they are shown; the date is ISO, its label is in the model's locale. */
      events: {
        date: string;
        dateLabel: string;
        /** Reached on the site's clock when the page was rendered (today counts), or still to come. */
        when: 'past' | 'future';
        title: string;
        body: string | null;
        actions: RenderAction[];
      }[];
    }
  | {
      type: 'callout';
      variant: 'info' | 'note' | 'warning';
      title: string | null;
      body: RichTextDoc;
    }
  | {
      /** A title and a text beside an image, or the title beside the text without one. */
      type: 'row';
      title: string;
      body: RichTextDoc;
      /** At most one. */
      actions: RenderAction[];
      image: RenderImage | null;
    }
  | {
      type: 'faq';
      variant: 'list' | 'accordion';
      width: Width;
      title: string | null;
      entries: { question: string; answer: RichTextDoc }[];
    }
  | {
      type: 'quote';
      variant: 'blockquote' | 'pullquote';
      width: Width;
      text: string;
      name: string;
      role: string | null;
      source: string | null;
      url: string | null;
    }
  | {
      type: 'video';
      caption: string | null;
      title: string;
      duration: number | null;
      poster: RenderImage | null;
      maker: string | null;
      licence: { label: string; href: string | null } | null;
      watch: string | null;
      /** The published transcript in this locale, line by line, for a playable recording. */
      transcript: TranscriptCue[];
      /** Its published chapters in this locale (MY-305), for a playable recording. */
      chapters: Chapter[];
      play: string | null;
      /** The CDN origin playback reaches, for the page's CSP; null when there is no `play`. */
      origin: string | null;
      /**
       * The recording can also be listened to, in step with its picture (ADR 040, amendment): the
       * same play action grants its sound. Only the recording on top offers the choice.
       */
      listen?: boolean;
      /** The page's `?t=` moment in whole seconds, on the recording on top only (MY-305). */
      start?: number;
    }
  | {
      type: 'chart';
      /** The chart in this locale, checked; null when it does not pass (a stored draft of a newer build). */
      spec: ChartSpec | null;
      language: ChartLanguage;
    }
  | {
      type: 'social-conversation';
      links: (ReturnType<typeof socialConversationLinks>[number] & {
        counts?: { replies?: number; reposts?: number };
      })[];
    }
  | {
      type: 'video-embed';
      provider: EmbedId;
      url: string;
      /** The player's address, used only where the site placed that provider (`embeds.ts`). */
      player: string;
      title: string;
      caption: string | null;
      width: Width;
      poster: RenderImage | null;
      duration: number | null;
      maker: { label: string; href: string | null } | null;
      licence: { label: string; href: string | null } | null;
      youtube: string | null;
      page: string | null;
    }
  | {
      type: 'form';
      variant: 'default' | 'card';
      width: Width;
      form: RenderForm | null;
      /** The block's own title and text, beside the form where the block is wide. */
      title?: string | undefined;
      body?: string | undefined;
      /** What someone signs up for, above the form: a newsletter's promise under its edition. */
      intro?: string;
      /**
       * The campaign the form is bound to, while it does not accept participation: the block then
       * shows where it stands instead of its fields (ADR 033 rule 2). Null otherwise.
       */
      campaign?: RenderCampaign | null;
      /** An event's form after registration closed: the block then says so (ADR 022 rule 3). */
      registrationClosed?: true;
      /**
       * Why the public page shows no form here, while this model keeps it: set only for the admin
       * preview (`diagnose`), where an editor checks the form before participation opens.
       */
      diagnosis?: CampaignCardReason | 'upcoming' | 'closed' | 'registration';
    }
  | {
      type: 'overview';
      filters?: RenderOverviewFilters;
      /** The search of a newsletter's archive, above its list. */
      search?: RenderOverviewSearch;
      /** A list that shows each entry's summary: a newsletter's editions. */
      introductions?: true;
      layout: BlockProps<'overview'>['layout'];
      width: Width;
      entries: {
        id: string;
        /** Site-root path of the item in this locale. */
        href: string;
        title: string;
        summary: string | null;
        /**
         * An event's when as its header writes it (wall clock, `YYYY-MM-DDTHH:mm`); else the
         * first publication in this locale, as a date in the site's time zone.
         */
        date: { iso: string; label: string };
        /** An event's place, or the host of its online address; null for anything else. */
        place: string | null;
        /** `date` is when an event takes place, which a card shows beside a campaign's kind too. */
        event: boolean;
        vacancy?: string;
        /** Decorative: the title beside it names the item. */
        image: RenderImage | null;
        leadStory?: { section: string | null };
        /** An article's first section by name, above the title of its card. */
        section: string | null;
        pinned: boolean;
        /** For members or a tier: the card names it, and its link leads to the teaser. */
        restricted: boolean;
        /** In a campaign index (MY-292): kind, phase now and the public count; else null. */
        campaign: Pick<RenderCampaign, 'kind' | 'phase' | 'counter'> | null;
        /** A Video/audio article's recording (MY-304); else null. */
        recording: RenderCardRecording | null;
        revisionId: string;
      }[];
      /** Site-root paths of the neighbouring pages; only with `archive` on. */
      older: string | null;
      newer: string | null;
    }
  | {
      /** A newsletter's pieces (ADR 042 rule 2), each a card whose title is its one link. */
      type: 'stories';
      width: Width;
      entries: {
        /** Site-root path of a piece of the site; absolute address of one elsewhere. */
        href: string;
        external: boolean;
        title: string;
        summary: string | null;
        /** Usually decorative: the title beside it names the piece. */
        image: RenderImage | null;
        restricted: boolean;
      }[];
    }
  | {
      type: 'podcast';
      width: 'content' | 'wide';
      /** Null: the podcast is off or gone, and the page shows nothing for it. */
      podcast: RenderPodcast | null;
      /** Why `podcast` is null; the admin preview only. */
      diagnosis?: 'off';
    }
  | {
      type: 'campaign-card';
      variant: 'compact' | 'full';
      width: Width;
      /** Null: the campaign is not available here, and the page shows nothing for it. */
      campaign: RenderCampaign | null;
      /** The campaign's form, on a `full` card while participation is open; else null. */
      form: RenderForm | null;
      /**
       * On a `full` card, the campaign's text from the same landing revision (ADR 038 rule 4), its
       * ids prefixed with the card's; `more` when the page holds more than the card shows, `open`
       * when it is short enough to show without `<details>`. Null on compact or without text.
       */
      body: { blocks: RenderBlock[]; more: boolean; open: boolean } | null;
      /** Why `campaign` is null; set only for the admin preview (`diagnose`), never publicly. */
      diagnosis?: CampaignCardReason;
    }
);

/** What the page's form action returned after a failed post, if anything. */
export interface FormState {
  formId: string;
  errors: { field: string; message: string }[];
  message: string | null;
  values?: Record<string, string | string[]> | undefined;
  /** The arrival the refused post brought back: this page came from itself and knows none. */
  arrival?: string | undefined;
}

/**
 * The campaign of a bound landing page as its campaign layout shows it (ADR 038 rules 2, 5-7):
 * the page itself supplies title, lead and header image. Absent on every other page.
 */
export interface RenderLanding {
  kind: CampaignKind;
  phase: CampaignPhase;
  /** Not open yet with a known opening: the date in the site's words; else null. */
  opens: RenderCampaign['opens'];
  counter: RenderCampaign['counter'];
  /** The campaign's form while participation is open (in the preview: always, with `diagnosis`). */
  form: RenderForm | null;
  /** Why the public page shows no form here; the admin preview only. */
  diagnosis?: 'upcoming' | 'closed';
}

export interface RenderModel {
  locale: string;
  title: string;
  /** Set when this item is a campaign's landing page: it renders in the campaign layout. */
  campaign?: RenderLanding | null;
  /** Set on a page whose parts start on the site's frame (ADR 025, amended 2026-12-24). */
  layout?: 'frame';
  /** The address-form prefix HTML puts in front of a site-root path. */
  base: string;
  blocks: RenderBlock[];
  /** Item id to its public site-root path, or null: published in this locale and public, or not. */
  links: Record<string, string | null>;
  copy: BlockCopy;
  /**
   * What a card without an image shows in its image area (MY-277): the site's logo, else the
   * first letter of its name, on the primary pair. Absent where a caller has no site (fixtures),
   * and such a card has no image area.
   */
  placeholder?: CardPlaceholder;
  /**
   * The id of a block the document header renders (`RenderIntro.recording`), which the block
   * list then leaves out. The Markdown, the embed check and the anchors still see the block.
   */
  lifted?: string;
}

/** The decorative stand-in for a card's missing image: the site's logo or its initial. */
/**
 * A card's recording (MY-304): a Video/audio article shows a play mark with the word for it and,
 * unless its profile hides it, the length in whole minutes as the article's meta line writes it.
 */
export interface RenderCardRecording {
  label: string;
  duration: { iso: string; label: string } | null;
}

export interface CardPlaceholder {
  logo: { src: string; width: number; height: number } | null;
  initial: string;
}

/** The provider's own page for a video: a plain link, no embed (brief #8c § 2). */
export function videoUrl(provider: EmbedId, videoId: string): string {
  if (provider === 'bunny-stream') return bunnyStreamVideoUrl(videoId);
  return provider === 'youtube'
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
    : `https://vimeo.com/${encodeURIComponent(videoId)}`;
}

/**
 * The provider's player, without its tracking cookies: YouTube's nocookie host, Vimeo with `dnt`.
 * It starts playing, because the visitor's click on the play button is what loads it.
 */
export function videoPlayerUrl(provider: EmbedId, videoId: string): string {
  if (provider === 'bunny-stream') return `${bunnyStreamVideoUrl(videoId)}?autoplay=true`;
  const id = encodeURIComponent(videoId);
  return provider === 'youtube'
    ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`
    : `https://player.vimeo.com/video/${id}?dnt=1&autoplay=1`;
}

export const VIDEO_PROVIDER_NAMES = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  'bunny-stream': 'Bunny Stream',
} as const;
