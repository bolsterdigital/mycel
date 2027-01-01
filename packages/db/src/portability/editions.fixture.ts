// Seed one sent newsletter edition (migration 0070), a welcome series with one person in it
// (0082), a launch step with a note (0085), a followed section (0097) and podcast (0126) with one
// announcement each,
// an image a mail shows (0107), a reported campaign (0108) and the row of a site that started with
// examples (0119), so the export conformance carries `mail_editions`, `mail_automations` and their
// steps, `launch_steps`, `mail_follows`, `mail_follow_announcements`, their podcast pair, `result_mails` and
// `site_starter` through export and import and the RLS conformance has a row to hide in each of
// those tables.
// Written through the repository, as `mailing.edition.send` writes it, against a real revision
// (the row's foreign key). Rejected: sending through the use case, which needs a published
// article and an e-mail renderer in suites that are about neither.
import {
  ensureMailImage,
  useCases,
  type Invoker,
  type Principal,
  type UnitOfWork,
} from '@mycel/core';
import type { Kysely } from 'kysely';
import { uuidv7 } from '../infra/ids.js';
import type { Database } from '../infra/schema.js';
import { createSiteMailAccounts } from '../mailing/mail-accounts.js';

export async function seedEdition(invoker: Invoker, uow: UnitOfWork, admin: Principal) {
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    slug: 'nieuwsbrief',
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Nieuwsbrief' },
      blocks: [],
    },
  });
  const editionId = uuidv7();
  await uow.run(admin, (ctx) =>
    ctx.mailEditions.insert({
      id: editionId,
      itemId: item.id,
      list: 'newsletter',
      recipients: 1,
      skipped: 0,
      exceptLists: ['podcast', 'rubriek'],
      sentAt: new Date(),
      locales: [
        {
          locale: 'nl',
          revisionId: revision.id,
          subject: 'Nieuwsbrief',
          html: '<p>Nieuwsbrief</p>',
          text: 'Nieuwsbrief',
        },
      ],
    })
  );
  // The image a mail of that revision shows, with its file: the export wants both (0107).
  await uow.run(admin, (ctx) =>
    ensureMailImage(
      ctx,
      {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
        blockId: 'chart',
        fingerprint: 'a'.repeat(64),
      },
      async () => ({
        bytes: new TextEncoder().encode(`chart of ${admin.tenantId}`),
        width: 1200,
        height: 1200,
        alt: 'Grafiek',
      })
    )
  );
  // Through the repository too: the use case asks for a published item, which this article is not.
  const automationId = uuidv7();
  await uow.run(admin, async (ctx) => {
    await ctx.mailAutomations.save({
      id: automationId,
      list: 'newsletter',
      enabled: true,
      steps: [{ itemId: item.id, delayDays: 0 }],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await ctx.mailAutomations.start(automationId, uuidv7(), new Date());
  });
  const section = await invoker.run(useCases.createSection, admin, {
    slug: 'volgen',
    title: { nl: 'Volgen' },
  });
  const podcast = await invoker.run(useCases.createPodcast, admin, {
    slug: 'volgen',
    title: { nl: 'Volgen' },
  });
  const form = await invoker.run(useCases.createForm, admin, { kind: 'signup' });
  await uow.run(admin, async (ctx) => {
    for (const target of [
      { kind: 'section', id: section.id },
      { kind: 'podcast', id: podcast.id },
    ] as const) {
      await ctx.mailFollows.save({
        target,
        formId: form.id,
        enabled: true,
        enabledSince: new Date(),
        updatedAt: new Date(),
      });
      await ctx.mailFollows.announce({
        itemId: item.id,
        target,
        editionId,
        skipped: null,
        announcedAt: new Date(),
      });
    }
    await ctx.resultMails.record('closing', uuidv7(), new Date());
    await ctx.starter.request({ pack: 'campaign', locale: 'nl', topic: 'other' }, new Date());
    await ctx.starter.settle('placed', new Date());
  });
  await invoker.run(useCases.updateLaunchStep, admin, {
    stepId: 'go-no-go',
    done: true,
    note: 'Approved',
  });
}

/**
 * A pending send and a sending domain (0111) are installation-local, but RLS still has a row of
 * each to isolate. The tenant id keeps the domain unique over the runs.
 */
export async function seedEditionSchedule(
  invoker: Invoker,
  uow: UnitOfWork,
  admin: Principal,
  db?: Kysely<Database>
) {
  const scheduled = await invoker.run(useCases.createItem, admin, {
    document: {
      type: 'article',
      profile: 'edition',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Planned' },
      blocks: [],
    },
  });
  await uow.run(admin, (ctx) =>
    ctx.mailEditions.setSchedule({
      id: ctx.ids.next(),
      itemId: scheduled.item.id,
      at: new Date(),
      locales: ['nl'],
      site: { name: 'Probe', url: 'https://probe.example.org', defaultLocale: 'nl' },
      actor: admin.actor,
      failure: null,
    })
  );
  await uow.run(admin, (ctx) =>
    ctx.sendingDomain.insert({
      domain: `post-${admin.tenantId}.example.org`,
      createdAt: new Date(),
    })
  );
  await uow.run(admin, (ctx) =>
    ctx.siteSettings.updateMailSender(0, {
      name: 'Probe news',
      localPart: 'news',
      replyTo: 'reply@example.org',
    })
  );
  if (db)
    await createSiteMailAccounts(db, '10'.repeat(32)).save(admin.tenantId, {
      accountId: 'account',
      secret: 'secret',
    });
}
