<!-- Each page profile owns its metadata fields in the shared editor. -->
<script lang="ts">
  import EventFields from '../event-fields/EventFields.svelte';
  import VacancyFields from './VacancyFields.svelte';
  import type { ContentProfile } from '@mycel/core';
  import type { SiteGeneral } from '@mycel/core';
  import type { RegistrationChoices } from '#lib/server/events/registration.js';
  let {
    data,
    work,
    v,
  }: {
    data: {
      locale: string;
      siteTimeZone: string;
      contentProfile: ContentProfile | null;
      vacancyFacets: SiteGeneral['vacancyFacets'];
      organisations: { id: string; name: string }[];
      registration: RegistrationChoices | null;
    };
    work: string;
    v: (key: string) => string;
  } = $props();
</script>

{#if data.contentProfile === 'event'}<EventFields
    locale={data.locale}
    {work}
    zone={data.siteTimeZone}
    registration={data.registration}
    {v}
  />
{:else if data.contentProfile === 'vacancy'}<VacancyFields
    locale={data.locale}
    {work}
    {v}
    vacancyFacets={data.vacancyFacets}
    organisations={data.organisations}
  />{/if}
