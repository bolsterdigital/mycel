// Bind both display and replay to the form in the route before reading mail or scheduling a retry.
import { can, useCases } from '@mycel/core';
import { act, loaded, text } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';
export const load: PageServerLoad = async ({ locals, params, parent }) => {
  await parent();
  const p = locals.principal!,
    run = runtime().invoker;
  const submission = await loaded(
    run.run(useCases.getFormSubmission, p, { formId: params.id, submissionId: params.sid })
  );
  const delivery = can(p, 'mailing:read')
    ? await loaded(run.run(useCases.getFormMailStatus, p, { submissionId: params.sid }))
    : null;
  return { submission, delivery, canReplay: can(p, 'mailing:send'), formId: params.id };
};
export const actions: Actions = {
  replay: (event) =>
    act(
      event,
      'replay',
      {
        conflict: 'admin.forms.conflict',
        invalid: 'admin.forms.invalid',
        notFound: 'admin.forms.missing',
      },
      async (p, data) => {
        const run = runtime().invoker,
          submissionId = event.params.sid;
        await run.run(useCases.getFormSubmission, p, { formId: event.params.id, submissionId });
        return run.run(useCases.replayFormMail, p, {
          submissionId,
          eventId: text(data, 'eventId'),
        });
      }
    ),
};
