// Query results use the same upgrades as revision reads. An invalid stored document
// stays local to its own row so it cannot interrupt a listing or a whole search rebuild.
import { ContentDocument, upgradeStoredDocument } from '@mycel/core';

export function readableDocument(stored: unknown): ContentDocument | null {
  try {
    return ContentDocument.parse(upgradeStoredDocument(stored));
  } catch {
    return null;
  }
}
