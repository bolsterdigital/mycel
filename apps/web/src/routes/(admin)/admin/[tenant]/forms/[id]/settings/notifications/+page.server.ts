// Reuse the authoring capability checks and versioned commands.
import { load as loadForm } from '../../+page.server.js';
import { actions as shared } from '../../+page.server.js';
export const load = loadForm;
export const actions = {
  settings: shared.settings,
  preview: shared.preview,
  sendTest: shared.sendTest,
};
