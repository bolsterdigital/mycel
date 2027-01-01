// The render model as Markdown (brief #8c § 4): the source for `llms.txt` (#9), the mail
// renderer (phase 4) and agents that read a page. It is derived from the same model as the HTML,
// so it carries the same locale, the same resolved links and nothing a restricted reference
// hid. No HTML in the output: text is escaped for Markdown, and a site-root path becomes an
// absolute URL on the site's own address (`siteRoot`, built by `siteUrl`, ADR 014 rule 6).
//
// Headings follow the same depth rules as the HTML (headings.ts). A form becomes one line with
// its submit label linking to the page itself; a paywall and a decorative image add nothing. A
// campaign card is its title linking to the campaign's page and its summary, never a form or a
// count (ADR 033 consequences); a form whose campaign is not open adds nothing.
//
// A language mark adds nothing: Markdown has no syntax for it and this output carries no HTML.
// The page's own `lang` comes with the representation; a passage in another language reads as
// text, as it does in a plain-text mail.

import type { Mark, MediaCredit, RichTextDoc } from '@mycel/core';
import { creditText } from './credit.js';
import { BLOCK_DEPTH, headingTag } from './headings.js';
import {
  VIDEO_PROVIDER_NAMES,
  type RenderBlock,
  type RenderCorrections,
  type RenderImage,
  type RenderModel,
} from './model.js';
import { linkTarget } from './rich-text.js';
import { ui } from '../../i18n/index.js';

export interface MarkdownOptions {
  /** The page's own absolute URL. */
  canonicalUrl: string;
  /** The site's absolute root without a trailing slash; site-root paths are appended to it. */
  siteRoot: string;
  /** The item's lead, a paragraph under the title (the HTML shows it in the intro). */
  facts?: { term: string; value: string }[] | undefined;
  lead?: string | null;
  /** An article's corrections, a section after the body as in the HTML. */
  corrections?: RenderCorrections | null;
  /**
   * Set when the body of a restricted item was left out: the notice that ends the document, with
   * the absolute address of the sign-in page when there is one.
   */
  gate?: { title: string; body: string; action: { label: string; url: string } | null } | null;
}

type Inline = { type: 'text'; text: string; marks?: Mark[] } | { type: 'hard_break' };

/** Characters with a meaning in inline Markdown, escaped so text stays text. */
export const md = (s: string): string => s.replace(/([\\`*_{}[\]()<>#+!|~])/g, '\\$1');
const heading = (depth: number, text: string) =>
  `${'#'.repeat(Number(headingTag(depth).slice(1)))} ${md(text)}`;

export function renderMarkdown(model: RenderModel, options: MarkdownOptions): string {
  const abs = (href: string) => (href.startsWith('/') ? `${options.siteRoot}${href}` : href);
  const link = (label: string, href: string) => `[${md(label)}](<${abs(href)}>)`;

  const inline = (nodes: readonly Inline[] | undefined, notes: string[]): string =>
    (nodes ?? [])
      .map((n) => {
        if (n.type === 'hard_break') return '  \n';
        const marks = n.marks ?? [];
        const has = (type: Mark['type']) => marks.some((m) => m.type === type);
        let out = has('code') ? `\`${n.text.replace(/`/g, "'")}\`` : md(n.text);
        if (has('italic')) out = `*${out}*`;
        if (has('bold')) out = `**${out}**`;
        let note = '';
        for (const m of marks) {
          if (m.type === 'link') {
            const href = linkTarget(m, model.links);
            if (href !== null) out = `[${out}](<${abs(href)}>)`;
          } else if (m.type === 'footnote_reference') {
            notes.push(m.attrs.text);
            note = `[^${notes.length}]`;
          }
        }
        return out + note;
      })
      .join('');

  const richText = (doc: RichTextDoc, depth: number): string => {
    const notes: string[] = [];
    const block = (node: { type: string; [k: string]: unknown }, indent = ''): string => {
      switch (node.type) {
        case 'paragraph':
          return indent + inline(node['content'] as Inline[], notes);
        case 'heading':
          return `${'#'.repeat(Number(headingTag(depth + (node['attrs'] as { level: number }).level).slice(1)))} ${inline(node['content'] as Inline[], notes)}`;
        case 'bullet_list':
        case 'ordered_list': {
          const start = (node['attrs'] as { start?: number } | undefined)?.start ?? 1;
          return (node['content'] as { content: { type: string }[] }[])
            .map((li, i) => {
              const marker = node.type === 'bullet_list' ? '-' : `${start + i}.`;
              const [first, ...rest] = li.content;
              const pad = `${indent}${' '.repeat(marker.length + 1)}`;
              return [
                `${indent}${marker} ${block(first as { type: string }, '').trimStart()}`,
                ...rest.map((c) => block(c as { type: string }, pad)),
              ].join('\n');
            })
            .join('\n');
        }
        default:
          throw new Error(`unknown rich-text node ${node.type}`);
      }
    };
    const body = doc.content.map((n) => block(n as { type: string })).join('\n\n');
    return notes.length
      ? `${body}\n\n${notes.map((t, i) => `[^${i + 1}]: ${md(t)}`).join('\n')}`
      : body;
  };

  const credit = (c: MediaCredit) => creditText(c, model.copy.credit);

  /** One image with its caption and credit; a decorative image says nothing here. */
  const image = (i: RenderImage): string | null => {
    if (!i.alt) return null;
    const lines = [`![${md(i.alt)}](<${abs(i.src)}>)`];
    const caption = [i.caption && md(i.caption), i.credit && md(credit(i.credit))]
      .filter(Boolean)
      .join(' · ');
    if (caption) lines.push(`*${caption}*`);
    return lines.join('\n');
  };

  const out: string[] = [`# ${md(model.title)}`, ...(options.lead ? [md(options.lead)] : [])];
  if (options.facts?.length)
    out.push(options.facts.map((f) => '- ' + md(f.term) + ': ' + md(f.value)).join('\n'));
  for (const b of model.blocks) {
    const part = blockMarkdown(b);
    if (part) out.push(part);
  }
  if (options.corrections) {
    const { title, entries } = options.corrections;
    out.push(
      heading(BLOCK_DEPTH, title),
      entries.map((e) => `- ${md(e.date.label)}: ${md(e.text)}`).join('\n')
    );
  }
  if (options.gate) {
    const { title, body, action } = options.gate;
    out.push(`${'#'.repeat(BLOCK_DEPTH)} ${md(title)}`, md(body));
    if (action) out.push(`[${md(action.label)}](<${action.url}>)`);
  }
  return `${out.join('\n\n')}\n`;

  function blockMarkdown(b: RenderBlock): string | null {
    switch (b.type) {
      case 'stories':
        return b.entries.length
          ? b.entries
              .map((e) => {
                const restricted = e.restricted ? ` (${md(model.copy.overview.restricted)})` : '';
                return [
                  `- ${link(e.title, e.href)}${restricted}`,
                  ...(e.summary ? [`  ${md(e.summary)}`] : []),
                ].join('\n');
              })
              .join('\n')
          : null;
      case 'overview':
        return [
          b.entries
            .map((e) => {
              const facts =
                b.layout === 'opening'
                  ? [e.leadStory?.section]
                  : [b.layout === 'cards' && e.section, e.vacancy ?? e.date.label, e.place];
              if (e.restricted) facts.push(model.copy.overview.restricted);
              const detail = facts.filter(Boolean).join(', ');
              return [
                `- ${link(e.title, e.href)}${detail ? ` (${md(detail)})` : ''}`,
                ...((b.layout === 'cards' || e.leadStory || b.introductions) && e.summary
                  ? [`  ${md(e.summary)}`]
                  : []),
              ].join('\n');
            })
            .join('\n'),
          ...[
            b.newer && link(model.copy.overview.newer, b.newer),
            b.older && link(model.copy.overview.older, b.older),
          ].filter((l): l is string => !!l),
        ]
          .filter(Boolean)
          .join('\n\n');
      case 'people-grid':
        return b.people
          .map((p) =>
            [
              p.href ? link(p.name, p.href) : md(p.name),
              b.showRole && p.role ? md(p.role) : '',
              b.showBio && p.bio ? md(p.bio) : '',
              ...(b.showContact
                ? [
                    p.publicEmail ? link(p.publicEmail, `mailto:${p.publicEmail}`) : '',
                    p.phone ? link(p.phone, `tel:${p.phone}`) : '',
                    ...p.links.map((l) => link(l.label, l.url)),
                  ]
                : []),
            ]
              .filter(Boolean)
              .join('\n\n')
          )
          .join('\n\n');
      case 'heading':
        return heading(BLOCK_DEPTH, b.text);
      case 'rich-text':
        return richText(b.doc, 1);
      case 'paywall':
        return null;
      case 'image':
        return b.image ? image(b.image) : null;
      case 'gallery': {
        const images = b.images.flatMap((i) => image(i) ?? []);
        return images.length ? images.join('\n\n') : null;
      }
      case 'hero':
      case 'cta': {
        const lines = [heading(BLOCK_DEPTH, b.title)];
        if (b.type === 'hero' && b.image?.alt)
          lines.push(`![${md(b.image.alt)}](<${abs(b.image.src)}>)`);
        if (b.body) lines.push(md(b.body));
        if (b.actions.length) lines.push(b.actions.map((a) => link(a.label, a.href)).join(' · '));
        return lines.join('\n\n');
      }
      case 'cards':
        return b.cards
          .flatMap((c) => [
            heading(BLOCK_DEPTH, c.title),
            ...(c.body ? [md(c.body)] : []),
            ...c.actions.map((a) => link(a.label, a.href)),
          ])
          .join('\n\n');
      case 'file-download': {
        if (!b.files.length) return null;
        return [
          ...(b.title ? [heading(BLOCK_DEPTH, b.title)] : []),
          ...(b.body ? [md(b.body)] : []),
          b.files.map((f) => `- ${link(f.label, f.href)} (${md(f.meta)})`).join('\n'),
        ].join('\n\n');
      }
      case 'audio':
        if (!b.file) return null;
        return [
          heading(BLOCK_DEPTH, b.title),
          `${link(model.copy.audioDownload, b.file.href)} (${md(b.file.meta)})`,
          ...(b.transcript ? [md(b.transcript)] : []),
        ].join('\n\n');
      case 'timeline':
        return [
          ...(b.title ? [heading(BLOCK_DEPTH, b.title)] : []),
          ...b.events.flatMap((e) => [
            heading(b.title ? BLOCK_DEPTH + 1 : BLOCK_DEPTH, e.title),
            `*${md(e.dateLabel)}*`,
            ...(e.body ? [md(e.body)] : []),
            ...e.actions.map((a) => link(a.label, a.href)),
          ]),
        ].join('\n\n');
      case 'callout': {
        const label = `*${md(model.copy.callout[b.variant])}*`;
        const lines = b.title ? [label, heading(BLOCK_DEPTH, b.title)] : [label];
        lines.push(richText(b.body, b.title ? BLOCK_DEPTH : 1));
        return lines.join('\n\n');
      }
      // The order of the HTML: the text before the image.
      case 'row':
        return [
          heading(BLOCK_DEPTH, b.title),
          richText(b.body, BLOCK_DEPTH),
          ...b.actions.map((a) => link(a.label, a.href)),
          ...(b.image ? [image(b.image) ?? ''] : []),
        ]
          .filter(Boolean)
          .join('\n\n');
      case 'faq': {
        const lines = b.title ? [heading(BLOCK_DEPTH, b.title)] : [];
        const depth = b.title ? BLOCK_DEPTH + 1 : BLOCK_DEPTH;
        for (const e of b.entries)
          lines.push(heading(depth, e.question), richText(e.answer, depth));
        return lines.join('\n\n');
      }
      case 'quote': {
        const who = [md(b.name), b.role && md(b.role)].filter(Boolean).join(', ');
        const source = b.source
          ? b.url
            ? link(b.source, b.url)
            : md(b.source)
          : b.url
            ? `<${b.url}>`
            : null;
        return `> ${md(b.text)}\n>\n> *${[who, source].filter(Boolean).join(', ')}*`;
      }
      case 'video':
        return [b.caption ? md(b.caption) : '', b.watch ? link(b.title, b.watch) : '']
          .filter(Boolean)
          .join('\n\n');
      case 'chart': {
        if (!b.spec) return null;
        const { title, note, source, table } = b.spec;
        const number = new Intl.NumberFormat(model.locale);
        const cell = (c: string | number) => md(typeof c === 'number' ? number.format(c) : c);
        // `md` escapes a pipe, so a cell cannot end its column.
        const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
        return [
          heading(BLOCK_DEPTH, title),
          [
            row(table.columns.map(md)),
            row(table.columns.map(() => '---')),
            ...table.rows.map((r) => row(r.map(cell))),
          ].join('\n'),
          ...(note ? [md(note)] : []),
          `*${md(source)}*`,
        ].join('\n\n');
      }
      case 'social-conversation':
        return [
          heading(BLOCK_DEPTH, model.copy.socialConversation),
          b.links.map(({ network, href }) => `- ${link(network, href)}`).join('\n'),
        ].join('\n\n');
      case 'video-embed': {
        const line = `${link(b.title, b.url)} (${md(model.copy.videoOn.replace('{provider}', VIDEO_PROVIDER_NAMES[b.provider]))})`;
        return b.caption ? `${line}\n\n*${md(b.caption)}*` : line;
      }
      case 'form':
        return b.form
          ? [
              b.title && heading(BLOCK_DEPTH, b.title),
              b.body && md(b.body),
              b.intro && md(b.intro),
              link(b.form.submitLabel, options.canonicalUrl),
            ]
              .filter(Boolean)
              .join('\n\n')
          : null;
      case 'podcast': {
        if (!b.podcast) return null;
        const { title, href, description, episode } = b.podcast;
        const t = ui(model.locale);
        const facts = episode && [
          ...(episode.restricted ? [model.copy.overview.restricted] : []),
          ...(episode.position ? [episode.position] : []),
          episode.date.label,
          ...(episode.duration ? [episode.duration.label] : []),
        ];
        return [
          `${'#'.repeat(BLOCK_DEPTH)} ${link(title, href)}`,
          ...(description ? [md(description)] : []),
          ...(episode && facts
            ? [
                `${md(t('block.podcast.latest'))}: ${link(episode.title, episode.href)} (${md(facts.join(', '))})`,
              ]
            : []),
        ].join('\n\n');
      }
      case 'campaign-card':
        if (!b.campaign) return null;
        return [
          `${'#'.repeat(BLOCK_DEPTH)} ${link(b.campaign.title, b.campaign.href)}`,
          ...(b.campaign.summary ? [md(b.campaign.summary)] : []),
        ].join('\n\n');
      default:
        return b satisfies never;
    }
  }
}
