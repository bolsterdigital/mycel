// Where an episode stands in its podcast, as a reader sees it: "Season 2, episode 5", either alone,
// or nothing when the editor gave neither (ADR 046 rule 2). On the podcast's page and above the
// title of the episode itself.
import { fill, ui } from '../../i18n/index.js';

export function episodePosition(
  { season, number }: { season?: number | undefined; number?: number | undefined },
  locale: string
): string | null {
  const t = ui(locale);
  if (season && number) return fill(t('public.podcasts.seasonEpisode'), { season, number });
  if (season) return fill(t('public.podcasts.season'), { season });
  return number ? fill(t('public.podcasts.episode'), { number }) : null;
}
