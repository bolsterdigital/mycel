<!-- The campaign of a landing page (ADR 033) in the editor's side column: participation,
     count, goal and window, then save, open and close. The side column is inside the editor's
     form, so every control here names the separate form `campaign-form` (rendered by the item's layout,
     outside the editor's form) and posts to `campaigns/[id]` with the base it was rendered with.
     Opening and closing are their own buttons and need publishing permission (rule 10); a member
     without it sees the window as text. The buttons stand in one column (`Actions stack`): the
     side column is narrow, and long nl/en labels never share a line (skill ui-action-layout).
     The result and, for a reader of supporters, who took part are links to screens of their own:
     a column this narrow holds no chart and no addresses. So is the button that makes an
     announcement bar: it opens that form filled in and stores nothing yet (ADR 045). A campaign
     that is closed has none, since a bar about it would be over at once. -->
<script lang="ts">
  import { Actions, Badge, Button, Field, MetaList, Notice } from '#lib/admin/ui/index.js';
  import { formatFull } from '../format.js';
  import { fill, ui } from '../../../i18n/index.js';
  import type { UiKey } from '../../../i18n/index.js';
  import type { CampaignPanel } from '../../server/admin/campaigns.js';
  import { countFigures, goalInput, milestonesInput } from '../../campaign-count.js';

  let {
    panel,
    action,
    announce,
    outcome,
    locale,
    timeZone,
  }: {
    panel: CampaignPanel;
    /** Where the form posts, `/admin/<tenant>/campaigns/<id>`. */
    action: string;
    /** The form of a new announcement bar that leads here. */
    announce: string;
    /** The outcome of the last post, as catalog copy; `refused` says how to show it. */
    outcome: { copy: UiKey; refused: boolean } | null;
    locale: string;
    /** Named under the window fields only when it differs from the site's. */
    timeZone: string | null;
  } = $props();

  const t = $derived(ui(locale));
  const f = 'campaign-form';
  const tone = { draft: 'neutral', open: 'success', closed: 'warning' } as const;
  const figures = $derived(countFigures(panel, panel.target, locale));
  const count = $derived(
    figures.target === null
      ? figures.count
      : fill(t('admin.campaign.count.ofTarget'), { count: figures.count, target: figures.target })
  );
  // A growing goal (MY-288) also says which step the site shows now.
  const shown = $derived(
    panel.milestones.length ? countFigures(panel, panel.shownTarget, locale).target : null
  );
  /** The window is the clock on the operator's wall, without a zone: written and read in UTC. */
  const planned = (local: string) =>
    local ? formatFull(`${local}Z`, { locale, zone: 'UTC', weekday: true }) : '–';
  const edits = $derived(panel.canWrite && !panel.archived);
</script>

<section id="campaign" aria-labelledby="campaign-title" class="campaign-panel">
  <h2 id="campaign-title">{t(`admin.campaign.kind.${panel.kind}`)}</h2>
  {#if outcome}
    <Notice tone={outcome.refused ? 'error' : 'success'}><p>{t(outcome.copy)}</p></Notice>
  {/if}
  <MetaList
    items={[
      {
        term: t('admin.campaign.column.state'),
        value: t(`admin.campaign.state.${panel.state}`),
      },
      { term: t('admin.campaign.column.count'), value: count },
      ...(shown ? [{ term: t('admin.campaign.column.shownTarget'), value: shown }] : []),
    ]}
  />
  <p class="ui-hint">
    <Badge tone={tone[panel.state]}>{t(`admin.campaign.state.${panel.state}`)}</Badge>
    {t(panel.archived ? 'admin.campaign.archivedHint' : `admin.campaign.stateHint.${panel.state}`)}
  </p>
  <p><a href="{action}/result">{t('admin.campaign.result.link')}</a></p>
  {#if panel.showParticipants}
    <p><a href="{action}/participants">{t('admin.campaign.participants.link')}</a></p>
  {/if}
  {#if edits}
    <input type="hidden" form={f} name="baseUpdatedAt" value={panel.baseUpdatedAt} />
    {#if panel.canPublish}
      <Field
        id="campaign-opens"
        name="opensAt"
        form={f}
        type="datetime-local"
        label={t('admin.campaign.field.opensAt')}
        hint={timeZone ? `${t('admin.content.publication.zone')} ${timeZone}` : undefined}
        {locale}
        value={panel.opensAt}
      />
      <Field
        id="campaign-closes"
        name="closesAt"
        form={f}
        type="datetime-local"
        label={t('admin.campaign.field.closesAt')}
        hint={timeZone ? `${t('admin.content.publication.zone')} ${timeZone}` : undefined}
        {locale}
        value={panel.closesAt}
      />
    {:else}
      <MetaList
        items={[
          {
            term: t('admin.campaign.field.opensAt'),
            value: planned(panel.opensAt),
          },
          {
            term: t('admin.campaign.field.closesAt'),
            value: planned(panel.closesAt),
          },
        ]}
      />
      <p class="ui-hint">{t('admin.campaign.windowNeedsPublish')}</p>
    {/if}
    <Field
      id="campaign-target"
      name="target"
      form={f}
      type="number"
      min={1}
      step={1}
      inputmode="numeric"
      label={t('admin.campaign.field.target')}
      hint={t('admin.campaign.field.target.hint')}
      {locale}
      value={goalInput(panel.target, panel.kind)}
    />
    <Field
      id="campaign-milestones"
      name="milestones"
      form={f}
      label={t('admin.campaign.field.milestones')}
      hint={t('admin.campaign.field.milestones.hint')}
      {locale}
      value={milestonesInput(panel.milestones, panel.kind)}
    />
    {#if panel.kind !== 'fundraiser'}
      <Field
        id="campaign-starting-count"
        name="startingCount"
        form={f}
        type="number"
        min={0}
        step={1}
        inputmode="numeric"
        label={t('admin.campaign.field.startingCount')}
        hint={t('admin.campaign.field.startingCount.hint')}
        {locale}
        value={panel.startingCount ? String(panel.startingCount) : ''}
      />
    {/if}
    <div class="ui-choice">
      <input
        type="checkbox"
        id="campaign-counter"
        name="counterVisible"
        form={f}
        checked={panel.counterVisible}
      />
      <label for="campaign-counter">{t('admin.campaign.field.counterVisible')}</label>
    </div>
    <Actions stack>
      <Button variant="secondary" form={f} formaction="{action}?/update"
        >{t('admin.campaign.action.save')}</Button
      >
      {#if panel.canPublish && panel.state !== 'open'}
        <Button form={f} formaction="{action}?/open">{t('admin.campaign.action.open')}</Button>
      {/if}
      {#if panel.canPublish && panel.state === 'open'}
        <Button variant="secondary" form={f} formaction="{action}?/close"
          >{t('admin.campaign.action.close')}</Button
        >
      {/if}
      {#if panel.state !== 'closed'}
        <Button variant="secondary" href={announce}>{t('admin.campaign.action.announce')}</Button>
      {/if}
    </Actions>
    {#if !panel.canPublish}<p class="ui-hint">{t('admin.campaign.openNeedsPublish')}</p>{/if}
  {/if}
</section>
