// `nobody@probe.test` has a session and nothing of probe: a member of a second site, because a
// login nobody invited is no operator at all. The specs prove with it that a membership of one
// site opens nothing of another. A file of its own because e2e.mjs is at its line ceiling.
// Rejected: a fresh site per spec that needs a stranger (workers would race for one slug, or
// leave a site behind per test).

/** The site `e2e-elders`, made once and reused, with its one member. */
export async function seedNeighbour(operatorDb, invoker) {
  const { ensureTenant, uuidv7Ids } = await import('@mycel/db');
  const { systemPrincipal, useCases } = await import('@mycel/core');
  const { FakeInputHasher, memoryPlatform } = await import('@mycel/core/testing');
  const site = await ensureTenant(
    operatorDb,
    { id: uuidv7Ids.next(), slug: 'e2e-elders', name: 'Elders', locales: ['nl'] },
    { ...memoryPlatform, domain: process.env.PLATFORM_DOMAIN ?? memoryPlatform.domain },
    { actorId: 'e2e', hasher: new FakeInputHasher(process.env.AUDIT_HASH_KEY) }
  );
  const system = systemPrincipal(site.id, 'e2e');
  const { members } = await invoker.run(useCases.listMembers, system, {});
  if (!members.some((m) => m.email === 'nobody@probe.test'))
    await invoker.run(useCases.inviteMember, system, {
      email: 'nobody@probe.test',
      capabilities: ['content:read'],
    });
}
