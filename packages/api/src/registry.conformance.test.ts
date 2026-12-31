// Registry conformance for the HTTP front (testing.md): generic over `buildRegistry().list()`, so
// a new use case is covered without touching this file. Domain behaviour lives in app.test.ts.

import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it } from 'vitest';
import {
  Invoker,
  buildRegistry,
  requiredCapabilities,
  toJsonSchema,
  type Capability,
  type Principal,
  type UseCase,
} from '@mycel/core';
import { MemoryUnitOfWork, principal } from '@mycel/core/testing';
import { createApp } from './app.js';
import { flatQueryFields, methodsOf } from './http-shape.js';
import { CONTENT_READ_PATH, SECTION_READ_PATH } from './content-read.js';
import { openApiDocument } from './openapi.js';

const registry = buildRegistry();
const useCases = registry.list();

// A key never carries tenant:admin, and the member and key use cases refuse one that claims it
// (TODO #20a); background work is the actor that does hold it without a membership.
const caller = (capabilities: Capability[], operator = false): Principal =>
  principal({
    actor: operator
      ? { kind: 'operator', operatorId: 'conformance' }
      : capabilities.includes('tenant:admin')
        ? { kind: 'system', job: 'conformance' }
        : { kind: 'api-key', keyId: 'conformance' },
    capabilities,
  });

// Bearer tokens name the capabilities, so each request picks its own principal.
const app = createApp({
  invoker: new Invoker(registry, new MemoryUnitOfWork()),
  authenticate: async (header) => {
    const auth = header?.match(/^Bearer (operator-)?caps:(.*)$/);
    return auth ? caller(auth[2] ? (auth[2].split(',') as Capability[]) : [], !!auth[1]) : null;
  },
});

const post = (useCase: UseCase, body: string, auth?: string) =>
  app.request(`/v1/${useCase.name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
    body,
  });

const exactly = (useCase: UseCase) =>
  `Bearer ${useCase.actors?.includes('operator') ? 'operator-' : ''}caps:${requiredCapabilities(useCase).join(',')}`;

/** Every non-empty proper subset of `all`; the empty one has its own case. */
const properSubsets = <T>(all: readonly T[]): T[][] =>
  Array.from({ length: 2 ** all.length - 2 }, (_, mask) =>
    all.filter((_, i) => ((mask + 1) >> i) & 1)
  );

/** A body that fails every object schema: the wrong top-level type. */
const SCHEMA_VIOLATION = '[]';

async function expectProblem(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toBe('application/problem+json');
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ type: `urn:mycel:problem:${code}`, status, code });
  expect(typeof body.title).toBe('string');
  return body;
}

describe.each(useCases.map((u) => [u.name, u] as const))('HTTP conformance: %s', (_n, useCase) => {
  const example = JSON.stringify(useCase.examples[0].input);

  it('401 without credentials', async () => {
    await expectProblem(await post(useCase, example), 401, 'unauthorized');
  });

  it('403 for a principal without the capability', async () => {
    await expectProblem(await post(useCase, example, 'Bearer caps:'), 403, 'forbidden');
  });

  // A use case with `alsoRequires` needs all of them: holding some is still a refusal.
  if (requiredCapabilities(useCase).length > 1)
    it('403 for a principal with only part of the required capabilities', async () => {
      const operator = useCase.actors?.includes('operator') ? 'operator-' : '';
      for (const part of properSubsets(requiredCapabilities(useCase)))
        await expectProblem(
          await post(useCase, example, `Bearer ${operator}caps:${part.join(',')}`),
          403,
          'forbidden'
        );
    });

  // A use case for a visitor or a reader only (a reader's own sign-in) has no caller over HTTP:
  // a key or an operator is refused before the input is read, whatever capabilities it holds.
  // The same holds for what only a key of the hoster may call: this key holds the capability and
  // was made by the site.
  const closedToKeys =
    !!useCase.hosterOnly ||
    (!!useCase.actors &&
      !useCase.actors.includes('operator') &&
      !useCase.actors.includes('api-key'));

  it('400 Problem Details with issues for a schema violation and for a non-JSON body', async () => {
    if (closedToKeys) {
      await expectProblem(
        await post(useCase, SCHEMA_VIOLATION, exactly(useCase)),
        403,
        'forbidden'
      );
      return;
    }
    for (const body of [SCHEMA_VIOLATION, '{not json']) {
      const problem = await expectProblem(
        await post(useCase, body, exactly(useCase)),
        400,
        'invalid_input'
      );
      expect(Array.isArray(problem.issues) && problem.issues.length > 0).toBe(true);
    }
  });

  it('accepts examples[0] with exactly the required capability', async () => {
    const res = await post(useCase, example, exactly(useCase));
    if (closedToKeys) {
      await expectProblem(res, 403, 'forbidden');
      return;
    }
    // The example's data need not exist in an empty tenant: 404 and 409 are fine, rejection is not.
    expect([200, 404, 409]).toContain(res.status);
  });

  it('serves GET exactly when the input is a flat query', async () => {
    const res = await app.request(`/v1/${useCase.name}`, {
      headers: { authorization: exactly(useCase) },
    });
    if (flatQueryFields(useCase)) expect(res.status).not.toBe(405);
    else await expectProblem(res, 405, 'method_not_allowed');
  });

  it('never serves GET for a query keyed by an e-mail address', () => {
    const properties = toJsonSchema(useCase.input, 'input').properties as
      Record<string, { format?: string }> | undefined;
    const keyedByEmail = Object.values(properties ?? {}).some((p) => p.format === 'email');
    if (keyedByEmail) expect(methodsOf(useCase)).toEqual(['POST']);
  });
});

describe('OpenAPI document', () => {
  const doc = openApiDocument(registry) as {
    paths: Record<string, Record<string, { operationId: string; requestBody?: any }>>;
  };

  it('is served without credentials and validates as OpenAPI 3.1', async () => {
    const res = await app.request('/openapi.json');
    expect(res.status).toBe(200);
    const served = await res.json();
    expect(served).toEqual(doc);
    await expect(
      SwaggerParser.validate(
        structuredClone(served) as Parameters<typeof SwaggerParser.validate>[0]
      )
    ).resolves.toBeTruthy();
    // One validation of the whole document, which grows with every use case: seconds on a CI runner.
  }, 30_000);

  it('has one operation per use case per method, the read route, and nothing else', () => {
    const operations = Object.entries(doc.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]) => `${method} ${path} ${op.operationId}`)
    );
    const expected = useCases.flatMap((u) =>
      flatQueryFields(u)
        ? [`get /v1/${u.name} ${u.name}`, `post /v1/${u.name} ${u.name}.post`]
        : [`post /v1/${u.name} ${u.name}`]
    );
    expected.push(
      `get ${CONTENT_READ_PATH} sites.content.read`,
      `get ${SECTION_READ_PATH} sites.section.read`
    );
    expect(operations.sort()).toEqual(expected.sort());
  });

  it("describes every request body with the use case's input schema", () => {
    for (const u of useCases)
      for (const op of Object.values(doc.paths[`/v1/${u.name}`]!))
        if (op.requestBody)
          expect(op.requestBody.content['application/json'].schema).toEqual(
            toJsonSchema(u.input, 'input')
          );
  });
});
