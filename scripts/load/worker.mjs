// The worker of the load test (load-test.mjs starts it): the real outbox and job loops of
// `createRuntime` around a mail provider that sends nothing. A process of its own, as in
// production, so the mail work does not share an event loop with the visitors.
//
// The provider keeps what it took in memory and answers in one of these ways, set by the parent:
// `ok` after `ms`; `refuse`, a full quota; `down`, half the calls fail at once and half hang until
// the adapter's time-out. With `lose`, one answer in that many is lost after the mail was taken,
// which is what a careful sender has to survive without sending twice.

import { MailRefusedError, SEND_TIMEOUT_MS } from '@mycel/core';
import { createRuntime, loadConfig } from '@mycel/api/compose';
import { setTimeout as sleep } from 'node:timers/promises';

const behaviour = { mode: 'ok', ms: 250, lose: 0 };
/** Per intent key, how often it was taken; anything above one is a mail somebody got twice. */
const taken = new Map();
const byRecipient = new Map();
let calls = 0;

const provider = {
  async send(message, key) {
    const n = ++calls;
    if (!message.to.email.endsWith('@example.org')) throw new Error('not a load-test address');
    if (behaviour.mode === 'down') {
      if (n % 2) await sleep(SEND_TIMEOUT_MS);
      throw new Error('provider is down');
    }
    const { mode, ms, lose } = behaviour;
    await sleep(ms);
    if (mode === 'refuse') throw new MailRefusedError('quotas_exceeded');
    const mail = { id: `load-${n}`, subject: message.subject, at: new Date() };
    taken.set(key, (taken.get(key) ?? 0) + 1);
    byRecipient.set(message.to.email, [...(byRecipient.get(message.to.email) ?? []), mail]);
    if (lose && n % lose === 0) throw new Error('answer lost');
    return { providerId: mail.id };
  },
  async lookup(message, { since, until }) {
    if (behaviour.mode === 'down') return null;
    await sleep(behaviour.ms);
    return {
      providerIds: (byRecipient.get(message.to.email) ?? [])
        .filter((m) => m.subject === message.subject && m.at >= since && m.at <= until)
        .map((m) => m.id),
    };
  },
  async outcomes() {
    return [];
  },
};

const signals = [];
const runtime = createRuntime(loadConfig(), {
  service: 'worker',
  mailer: provider,
  writeLog: (line) => {
    const entry = JSON.parse(line);
    if (entry.errorType === 'CapacityWarning') signals.push({ at: entry.time, msg: entry.msg });
    else if (entry.level === 'error') process.stderr.write(`${line}\n`);
  },
});
runtime.startWorker();

process.on('message', async (message) => {
  if (message.behave) Object.assign(behaviour, message.behave);
  if (message.report)
    process.send({
      taken: taken.size,
      twice: [...taken.values()].filter((n) => n > 1).length,
      calls,
      signals,
    });
  if (message.stop) {
    await runtime.close();
    process.exit(0);
  }
});
process.send({ ready: true });
