// Assistance depends on a model and tenant-owned records through ports. A worker invokes the
// model between two short units of work; no provider call can hold a database transaction open.

import type { z } from 'zod';

export type ModelFailure = 'unavailable' | 'timeout' | 'rejected' | 'invalid-output';
/** The named assistance tasks (ADR 021 rule 1); the suggestion row stores which one it is. */
export type AssistTask = 'alt' | 'translate' | 'lead' | 'headline' | 'section' | 'framing';
/** The tasks a `TextModel` answers; `framing` is the `VisionModel`'s. */
export type TextTask = Exclude<AssistTask, 'framing'>;

export class TextModelError extends Error {
  constructor(readonly failure: ModelFailure) {
    super(failure);
  }
}

export interface TextModel {
  describe(): { label: string; models: { text: string; vision: string } };
  complete(request: {
    task: TextTask;
    system: string;
    parts: readonly (
      { kind: 'text'; text: string } | { kind: 'image'; contentType: string; bytes: Uint8Array }
    )[];
    output: z.ZodTypeAny;
    maxTokens: number;
    signal: AbortSignal;
  }): Promise<{
    json: unknown;
    model: string;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}

/** One face, in pixels of the picture the model was given. */
export interface FaceRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  /** The height of the eyes, from the top of the picture. */
  eyeY: number;
  /** 0 to 1. */
  score: number;
}

/**
 * What a picture shows. `gave-up` is an answer, not an error: a picture that cannot be read, or
 * that takes more time or memory than the model is allowed, has no certain crop. A model that
 * cannot run at all throws, so a broken installation is seen.
 */
export type SeenPicture =
  | { kind: 'seen'; width: number; height: number; faces: FaceRegion[] }
  | { kind: 'gave-up'; reason: 'unreadable' | 'timeout' | 'memory' };

/** Finds faces in a picture. An adapter keeps neither the picture nor what it found. */
export interface VisionModel {
  describe(): { label: string; model: string };
  look(request: { bytes: Uint8Array }): Promise<SeenPicture>;
}

/** Consent to one named processor, by whom and when. */
export interface ProviderConsent {
  provider: string;
  by: string | null;
  at: Date;
}

export interface AssistSettings {
  enabled: boolean;
  allowRestricted: boolean;
  consentedProvider: string | null;
  consentedBy: string | null;
  consentedAt: Date | null;
  /** The site's consent to the processor that looks at images; apart from the one for text. */
  vision: ProviderConsent | null;
}

/**
 * What a suggestion is for: an item at the revision it was asked on, or a person, who has no
 * revisions. Never both and never neither (migration 0122).
 */
export type SuggestionTarget =
  | { itemId: string; baseRevisionId: string; personId: null }
  | { itemId: null; baseRevisionId: null; personId: string };

export type AssistSuggestion = SuggestionTarget & {
  id: string;
  task: AssistTask;
  /**
   * The image block (alt), the encoded translation descriptor, the task name (lead, headline),
   * the hash of the offered sections (section, `sectionToken`), the place (framing of an item),
   * or the media id of the portrait (framing of a person).
   */
  blockId: string;
  /** The prose blocks a lead was asked from, in document order; empty for the other tasks. */
  sourceBlockIds: string[];
  locale: string;
  status: 'pending' | 'ready' | 'failed' | 'accepted' | 'dismissed';
  value: string | null;
  failure: ModelFailure | null;
  provider: string;
  requestedBy: string | null;
  model: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface AssistRepository {
  settings(): Promise<AssistSettings>;
  /** Everything but the consent for images, which `saveVisionConsent` alone writes. */
  saveSettings(settings: Omit<AssistSettings, 'vision'>): Promise<void>;
  saveVisionConsent(consent: ProviderConsent | null): Promise<void>;
  /** Serialises quota checks against other requests for this tenant. */
  lockQuota(): Promise<void>;
  countSince(since: Date): Promise<number>;
  pendingCount(since: Date): Promise<number>;
  countByOperatorSince(operatorId: string, since: Date): Promise<number>;
  insert(suggestion: AssistSuggestion): Promise<void>;
  get(id: string): Promise<AssistSuggestion | null>;
  list(itemId: string): Promise<AssistSuggestion[]>;
  /** Only changes a pending row, so a late worker cannot undo an editor decision. */
  complete(
    id: string,
    patch: Pick<AssistSuggestion, 'status' | 'value' | 'failure' | 'model' | 'updatedAt'>
  ): Promise<boolean>;
  decide(id: string, status: 'accepted' | 'dismissed', at: Date): Promise<boolean>;
  deleteBefore(before: Date): Promise<number>;
}

declare module '../ports.js' {
  interface TransactionContext {
    assist: AssistRepository;
    /** Configured processor shown at consent time; null means no provider can run. */
    assistProviderLabel: string | null;
    /** The same for the processor that looks at images. */
    visionProviderLabel: string | null;
  }
}
