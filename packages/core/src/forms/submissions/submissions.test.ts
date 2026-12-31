// Historic labels, purpose-specific permissions and erasure must hold at the registry boundary.
import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { exampleId } from '../../util/ids.js';
import { systemPrincipal, type Principal } from '../../principal.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { conditionalProbeForm, MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import type { Submission } from '../model.js';
const admin = systemPrincipal(TENANT, 'submissions-test'),
  formId = exampleId(1),
  submissionId = exampleId(2);
const form = conditionalProbeForm(formId),
  email = 'case@example.org';
const entry: Submission = {
  id: submissionId,
  formId,
  createdAt: new Date('2026-01-01T10:00:00Z'),
  locale: 'en',
  pageUrl: null,
  ipHash: 'private-test-hash',
  list: 'newsletter',
  consentTextVersion: 'v1',
  confirmedAt: null,
  values: { email, message: '=100+1', interests: ['local', 'events'] },
  evaluation: {
    version: 'v1',
    definition: form,
    activeFieldIds: ['email', 'message', 'interests'],
    requiredFieldIds: ['email'],
    discardedFieldIds: ['consent'],
  },
};
describe('submission reads and exports', () => {
  let uow: MemoryUnitOfWork, run: Invoker;
  beforeEach(async () => {
    uow = new MemoryUnitOfWork();
    run = new Invoker(buildRegistry(), uow);
    await uow.run(admin, async (c) => {
      await c.forms.insert({ ...form, fields: form.fields.filter((f) => f.name !== 'message') });
      await c.submissions.insert(entry);
    });
  });
  it('reads the submitted version and exports removed fields after current fields', async () => {
    const detail = await run.run(useCases.getFormSubmission, admin, { formId, submissionId });
    expect(detail.fields).toContainEqual(
      expect.objectContaining({
        fieldId: 'message',
        label: { en: 'Your question', nl: 'Je vraag' },
        value: '=100+1',
      })
    );
    expect(detail.fields).toContainEqual(
      expect.objectContaining({ fieldId: 'consent', value: null, state: 'discarded' })
    );
    const list = await run.run(useCases.listFormSubmissions, admin, {
      formId,
      q: 'CASE@',
      status: 'unconfirmed',
    });
    expect(list.submissions[0]?.summary).toHaveLength(2);
    const file = await run.run(useCases.exportFormSubmissions, admin, { formId, q: 'CASE@' });
    expect(file.csv.split('\r\n')[0]).toBe(
      [
        'submitted_at',
        'confirmed_at',
        'locale',
        'page_url',
        'submission_id',
        ...form.fields.filter((f) => f.name !== 'message').map((f) => f.id ?? f.name),
        'message',
      ].join(',')
    );
    expect(file.csv).toContain(",'=100+1\r\n");
    expect(file.csv).toContain('Local news; Events');
    expect(detail.fields).toContainEqual(
      expect.objectContaining({ value: ['local', 'events'], text: 'Local news; Events' })
    );
    // A list or file reads in one language, whatever each visitor used.
    const dutch = { formId, locale: 'nl' };
    expect((await run.run(useCases.exportFormSubmissions, admin, dutch)).csv).toContain(
      'Lokaal nieuws; Bijeenkomsten'
    );
    expect(
      (await run.run(useCases.listFormSubmissions, admin, dutch)).submissions[0]?.summary
    ).toContainEqual(expect.objectContaining({ value: 'Lokaal nieuws; Bijeenkomsten' }));
    expect(JSON.stringify({ detail, list, file })).not.toMatch(/ipHash|private-test-hash/);
    const audit = await run.run(useCases.listAudit, admin, { operation: 'form.submission.export' });
    expect(audit.items[0]).toMatchObject({ result: 'ok', exportedRows: 1 });
  });
  it('separates reading from export, binds details to the form and isolates tenants', async () => {
    const editor: Principal = { ...admin, capabilities: ['content:write'] };
    for (const principal of [editor, systemPrincipal(exampleId(8), 'other')]) {
      const code = principal === editor ? 'forbidden' : 'not_found';
      await expect(
        run.run(useCases.getFormSubmission, principal, { formId, submissionId })
      ).rejects.toMatchObject({ code });
      await expect(
        run.run(useCases.listFormSubmissions, principal, { formId })
      ).rejects.toMatchObject({ code });
      await expect(
        run.run(useCases.exportFormSubmissions, principal, { formId })
      ).rejects.toMatchObject({ code });
    }
    await expect(
      run.run(
        useCases.exportFormSubmissions,
        { ...admin, capabilities: ['supporters:read'] },
        { formId }
      )
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      run.run(useCases.getFormSubmission, admin, { formId: exampleId(7), submissionId })
    ).rejects.toMatchObject({ code: 'not_found' });
  });
  it('removes erased submissions from list, detail and export', async () => {
    await uow.run(admin, async (c) => {
      await c.erasures.register(exampleId(9), email);
      await c.erasures.apply();
    });
    expect((await run.run(useCases.listFormSubmissions, admin, { formId })).total).toBe(0);
    await expect(
      run.run(useCases.getFormSubmission, admin, { formId, submissionId })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect((await run.run(useCases.exportFormSubmissions, admin, { formId })).rows).toBe(0);
  });
  it('caps a file and reports the total, including rows tied at the page boundary', async () => {
    const store = uow.store.for(TENANT);
    for (let i = 3; i <= 50002; i++) {
      const id = exampleId(i);
      store.submissions.set(id, { ...entry, id, values: { email }, evaluation: null });
    }
    const result = await run.run(useCases.exportFormSubmissions, admin, { formId });
    expect(result).toMatchObject({ rows: 50000, total: 50001, truncated: true });
    expect(result.csv.split('\r\n')).toHaveLength(50002);
  }, 30000);
});
