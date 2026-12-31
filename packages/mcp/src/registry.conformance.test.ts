// Registry conformance for the MCP front (testing.md): generic over `buildRegistry().list()`, so a
// new use case is covered without touching this file. Domain behaviour lives in mcp.test.ts.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import {
  Invoker,
  buildRegistry,
  requiredCapabilities,
  toJsonSchema,
  type Capability,
  type UseCase,
} from '@mycel/core';
import { MemoryUnitOfWork, principal } from '@mycel/core/testing';
import { createMcpServer } from './index.js';

const registry = buildRegistry();
const useCases = registry.list();

async function connect(capabilities: Capability[]) {
  const caller = principal({
    // An agent never carries tenant:admin, and the member and key use cases refuse one that
    // claims it (TODO #20a); background work is the actor that does hold it without a membership.
    actor: capabilities.includes('tenant:admin')
      ? { kind: 'system', job: 'conformance' }
      : { kind: 'agent', sessionId: 'conformance', keyId: 'conformance' },
    capabilities,
  });
  const server = createMcpServer(new Invoker(registry, new MemoryUnitOfWork()), async () => caller);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'conformance', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

/** A tool schema with its `$defs` substituted back in, comparable with the OpenAPI schema. */
function inlined(schema: unknown): unknown {
  const defs = ((schema as { $defs?: Record<string, unknown> }).$defs ?? {}) as Record<
    string,
    unknown
  >;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const { $ref, $defs: _defs, ...rest } = node as Record<string, unknown>;
    const own = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, walk(v)]));
    if (typeof $ref !== 'string') return own;
    const target = defs[$ref.replace('#/$defs/', '')];
    if (target === undefined) throw new Error(`unresolved ${$ref}`);
    return { ...(walk(target) as object), ...own };
  };
  return walk(schema);
}

const payload = (r: unknown) =>
  JSON.parse((r as { content: { text: string }[] }).content[0]!.text) as Record<string, unknown>;

describe('MCP conformance: listing', () => {
  // The client compiles every output schema on a listing; with the schemas inlined that took 6s
  // locally and over 30s on a loaded CI runner, with `$defs` well under a second.
  it(
    'lists exactly the registry as tools, with the OpenAPI input and output schemas',
    { timeout: 30_000 },
    async () => {
      const { tools } = await (await connect([])).listTools();
      // A guard against inlining again: the inlined listing was 6.5 MB and with `$defs` under 1 MB.
      // It is 2 MB now by plain growth: 256 tools, 27 schemas of which hold every block type, so a
      // new type adds some 3 KB to each. Inlined that would be several times as much.
      expect(JSON.stringify(tools).length).toBeLessThan(2_500_000);
      expect(tools.map((t) => t.name).sort()).toEqual(useCases.map((u) => u.name).sort());
      for (const u of useCases) {
        const tool = tools.find((t) => t.name === u.name)!;
        expect(tool.description).toBe(u.description);
        expect(inlined(tool.inputSchema)).toEqual(toJsonSchema(u.input, 'input'));
        expect(inlined(tool.outputSchema)).toMatchObject(toJsonSchema(u.output, 'output'));
        expect(tool.annotations?.readOnlyHint).toBe(u.kind === 'query');
      }
    }
  );

  it('lists every query with a resource as a resource template', async () => {
    const { resourceTemplates } = await (await connect([])).listResourceTemplates();
    expect(resourceTemplates.map((r) => r.uriTemplate).sort()).toEqual(
      useCases
        .filter((u) => u.kind === 'query' && u.resource)
        .map((u) => u.resource!.uriTemplate)
        .sort()
    );
  });
});

/**
 * Each capability missing on its own, and each held on its own; the empty set has its own case. Up
 * to three capabilities that is every proper subset. Rejected: every subset of any size, which
 * doubles per capability (62 connections for the six of `supporter.record.export`).
 */
const partsOf = <T>(all: readonly T[]): T[][] => [
  ...all.map((missing) => all.filter((c) => c !== missing)),
  ...(all.length > 2 ? all.map((c) => [c]) : []),
];

/**
 * Closed to the session these cases run as, whatever it holds: another kind of actor only, or only
 * a key the hoster issued, which this one is not.
 */
const closedToAgent = (useCase: UseCase): boolean =>
  !!useCase.hosterOnly ||
  (!!useCase.actors &&
    !useCase.actors.includes(useCase.requires === 'tenant:admin' ? 'system' : 'agent'));

describe.each(useCases.map((u) => [u.name, u] as const))('MCP conformance: %s', (_n, useCase) => {
  const call = async (capabilities: Capability[], args: unknown) =>
    (await connect(capabilities)).callTool({
      name: useCase.name,
      arguments: args as Record<string, unknown>,
    });

  it('returns forbidden for a principal without the capability', async () => {
    const result = await call([], useCase.examples[0].input);
    expect(result.isError).toBe(true);
    expect(payload(result)).toMatchObject({ code: 'forbidden' });
  });

  // A use case with `alsoRequires` needs all of them: holding some is still a refusal.
  if (requiredCapabilities(useCase).length > 1)
    it('returns forbidden for a principal with only part of the required capabilities', async () => {
      for (const part of partsOf(requiredCapabilities(useCase))) {
        const result = await call(part, useCase.examples[0].input);
        expect(result.isError).toBe(true);
        expect(payload(result)).toMatchObject({ code: 'forbidden' });
      }
    });

  it('returns invalid_input with issues for arguments that violate the schema', async () => {
    const result = await call(requiredCapabilities(useCase), brokenArgs(useCase));
    expect(result.isError).toBe(true);
    const error = payload(result);
    if (closedToAgent(useCase)) {
      expect(error).toMatchObject({ code: 'forbidden' });
      return;
    }
    expect(error).toMatchObject({ code: 'invalid_input' });
    expect((error.issues as unknown[]).length).toBeGreaterThan(0);
  });

  it('accepts examples[0] with exactly the required capability', async () => {
    const result = await call(requiredCapabilities(useCase), useCase.examples[0].input);
    if (closedToAgent(useCase)) {
      expect(result.isError).toBe(true);
      expect(payload(result)).toMatchObject({ code: 'forbidden' });
      return;
    }
    // The example's data need not exist in an empty tenant: not_found and conflict are fine.
    if (result.isError) expect(['not_found', 'conflict']).toContain(payload(result).code);
    else expect(result.structuredContent).toBeDefined();
  });
});

/**
 * Every input field set to a value no scalar or object schema of a real field accepts. An input
 * without fields gets an unknown one, so such a use case has to declare its input strict.
 */
function brokenArgs(useCase: UseCase): Record<string, unknown> {
  const properties = Object.keys(toJsonSchema(useCase.input, 'input').properties ?? {});
  if (!properties.length) return { unexpected: [null] };
  return Object.fromEntries(properties.map((field) => [field, [null]]));
}
