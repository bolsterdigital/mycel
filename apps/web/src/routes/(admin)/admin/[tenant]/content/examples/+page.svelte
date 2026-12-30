<!-- Clearing the examples of a new site: what goes to the trash, what stays and why, and one
     button that does what stands above it. A petition that goes closes for good and its form
     stays, so both are said here; the rest can come back from the trash. The home page is named
     because it always stays. The button is the filled dangerous one, because this screen is its
     question; it is a native form post. Rejected: a box per example (choosing is what the list
     and its trash are for, and half a set leaves a menu that leads nowhere). -->
<script lang="ts">
  import {
    Actions,
    Button,
    EmptyState,
    Notice,
    PageHeader,
    Row,
    Rows,
    Section,
  } from '#lib/admin/ui/index.js';
  import { pickAny } from '@mycel/core';
  import { plural, refusalCopy, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const title = $derived(t('admin.content.examples.title'));
  const goes = $derived(data.examples.filter((example) => !example.stays));
  const stays = $derived(data.examples.filter((example) => example.stays));
  const forms = $derived(
    goes.flatMap(({ petition }) => (petition?.formId ? [{ ...petition, id: petition.formId }] : []))
  );
  type Named = { title: Record<string, string>; slug: string; defaultLocale: string };
  const nameOf = (item: Named) =>
    pickAny(item.title, data.contentLocale, item.defaultLocale) ?? item.slug;
  /** The sentence that names pages, around their links. */
  const linked = $derived(t('admin.content.examples.stays.linked').split('{pages}'));
</script>

<svelte:head>
  <title>{form ? `${t('error.prefix')} ` : ''}{title} · {data.tenant.name}</title>
</svelte:head>

<main class="page admin">
  <PageHeader
    {title}
    locale={data.locale}
    breadcrumb={[
      { label: data.tenant.name, href: base },
      { label: t('admin.content.filter.page'), href: `${base}/content?type=page` },
      { label: title },
    ]}
  />
  {#if form}
    <Notice tone="error" title={t('error.summary.title')}><p>{refusalCopy(t, form)}</p></Notice>
  {/if}

  {#if goes.length}
    <Section
      id="goes"
      title={t('admin.content.examples.goes')}
      intro={t('admin.content.examples.goes.intro')}
      locale={data.locale}
    >
      <Rows>
        {#each goes as example (example.id)}
          <Row>
            <a href="{base}/content/{example.id}">{nameOf(example)}</a>
            {#if example.petition}<br />{t('admin.content.examples.petition')}{/if}
            {#snippet state()}{t(`admin.content.type.${example.type}`)}{/snippet}
          </Row>
        {/each}
      </Rows>
    </Section>
  {:else}
    <EmptyState title={t('admin.content.examples.none')} level={2} icon="circle-check">
      {#if stays.length}<p>{t('admin.content.examples.none.stays')}</p>{/if}
    </EmptyState>
  {/if}

  {#if stays.length || forms.length}
    <Section
      id="stays"
      title={t('admin.content.examples.stays')}
      intro={t('admin.content.examples.stays.intro')}
      locale={data.locale}
    >
      <Rows>
        {#each stays as example (example.id)}
          {@const { reason, by } = example.stays!}
          <Row block>
            <a href="{base}/content/{example.id}">{nameOf(example)}</a>
            <p class="ui-row-state">
              {#if reason === 'linked'}{linked[0]}{#each by as page, i (page.id)}{#if i}{', '}{/if}<a
                    href="{base}/content/{page.id}">{nameOf(page)}</a
                  >{/each}{linked[1]}{:else}{t(`admin.content.examples.stays.${reason}`)}{/if}
            </p>
          </Row>
        {/each}
        {#each forms as { id, formName } (id)}
          <Row block>
            <a href="{base}/forms/{id}"
              >{(formName && pickAny(formName, data.contentLocale, data.tenant.defaultLocale)) ??
                t('admin.launch.form.untitled')}</a
            >
            <p class="ui-row-state">{t('admin.content.examples.stays.form')}</p>
          </Row>
        {/each}
      </Rows>
    </Section>
  {/if}

  <form method="post" action={data.links.clear}>
    {#each goes as example (example.id)}<input
        type="hidden"
        name="item"
        value={example.id}
      />{/each}
    <Actions>
      {#if goes.length}
        <Button variant="danger">{plural(t, 'admin.content.examples.clear', goes.length)}</Button>
      {/if}
      <Button variant="link" href={data.links.back}>{t('admin.content.examples.back')}</Button>
    </Actions>
  </form>
</main>
