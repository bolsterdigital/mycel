// One notification of a form; `new` is the one being added. The commands are those of the overview.
import { refuse } from '#lib/server/http/refuse.js';
import { load as loadForm, actions as shared } from '../../../+page.server.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const data = await loadForm(event);
  const { id, mail } = event.params;
  const action = data.mail?.value.forms
    .find((entry) => entry.formId === id)
    ?.actions.find((item) => item.id === mail && item.kind === 'notification');
  // After a post the screen still shows what was typed in one that somebody else removed.
  if (!data.mail || (!action && mail !== 'new' && event.request.method === 'GET')) refuse(404);
  return { ...data, mail: data.mail, action };
};

export const actions = {
  settings: shared.settings,
  preview: shared.preview,
  sendTest: shared.sendTest,
};
