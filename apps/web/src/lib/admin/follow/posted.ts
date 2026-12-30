// What the two follow actions answer with, on a screen that has other actions too: each part of such
// a screen reads only its own answer.
import type { UiKey } from '../../../i18n/index.js';

export interface FollowPosted {
  action: 'follow' | 'followTest';
  /** Switching on is asked once more. */
  confirm?: boolean;
  error?: UiKey;
  what?: UiKey;
  values?: Record<string, string>;
}

export const followPosted = (posted: object | null | undefined): FollowPosted | null =>
  posted && 'action' in posted && (posted.action === 'follow' || posted.action === 'followTest')
    ? (posted as FollowPosted)
    : null;
