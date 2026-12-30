// The two lists of Campaigns: the campaigns, and the bar above the site that leads visitors to one
// of them, or to an event or an article (ADR 045). Tabs, as the two lists of Donations are.
// Rejected: a row of its own in the menu, which already holds as much as a laptop screen may ask
// for (e2e/lib/navigation/menu-rows.ts), and a place under Settings: a bar is written anew for
// each thing that is going on, and settings are made once.
import type { Ui } from '../../../i18n/index.js';

export const campaignTabs = (t: Ui, base: string, current: 'campaigns' | 'announcements') => [
  {
    href: `${base}/campaigns`,
    label: t('admin.campaign.title'),
    current: current === 'campaigns',
  },
  {
    href: `${base}/announcements`,
    label: t('admin.announcement.title'),
    current: current === 'announcements',
  },
];
