// Form actions share transactional delivery and conservative recovery with opt-in mail.
// Rejected: sending in form.submit or retrying a timeout as if it proved non-delivery.
import type { Subscriber } from '../ports.js';
import { systemPrincipal } from '../principal.js';
import type { TenantAccess } from '../entitlements/model.js';
import type { TenantDirectory } from '../tenants/ports.js';
import { t } from '../i18n/index.js';
import type { PlatformConfig } from '../tenants/ports.js';
import { siteAdminUrl } from '../tenants/url.js';
import { siteSender } from '../mailing/domain/model.js';
import { testSubject } from '../mailing/edition.js';
import { FormMailTestProps, FORM_MAIL_TEST_REQUESTED, testInbox } from './mail-test.js';
import { entitled } from '../entitlements/guards.js';
import { sendOnce, type DeliveryDeps, type MailSource } from '../mailing/send-attempts.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { FORM_MAIL_SUBSCRIBER, formMailAllowed, type FormMailEventProps } from './mail-planning.js';

export interface FormMailDeliveryDeps extends DeliveryDeps {
  tenants: TenantDirectory;
  from: MailAddress;
  platform: Pick<PlatformConfig, 'platformOrigin'>;
  access(tenantId: string): Promise<TenantAccess>;
}
const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function transactional(
  from: MailAddress,
  email: string,
  locale: string,
  subject: string,
  text: string,
  link?: { label: string; url: string }
): MailMessage {
  return {
    from,
    to: { email },
    subject,
    text: link ? `${text}\n\n${link.label}: ${link.url}` : text,
    html: `<!doctype html><html lang="${escape(locale)}"><head><meta charset="utf-8"><title>${escape(subject)}</title></head><body style="overflow-wrap:break-word"><p>${escape(text).replace(/\n/g, '<br>')}</p>${link ? `<p><a href="${escape(link.url)}">${escape(link.label)}</a></p>` : ''}</body></html>`,
    stream: 'transactional',
  };
}
export function formMailSource(deps: FormMailDeliveryDeps): MailSource {
  const siteOf = async (tenantId: string) => {
    const tenant = await deps.tenants.findById(tenantId);
    if (!tenant) throw new Error(`tenant ${tenantId} not found`);
    return tenant;
  };
  return async (event) => {
    if (event.type !== 'form.mail.planned' && event.type !== FORM_MAIL_TEST_REQUESTED) return null;
    const access = await deps.access(event.tenantId);
    const principal = systemPrincipal(event.tenantId, FORM_MAIL_SUBSCRIBER, access);
    if (access.status === 'suspended' || !entitled(principal, 'mailing.enabled')) return null;
    if (event.type === FORM_MAIL_TEST_REQUESTED) {
      if (event.actor.kind !== 'operator') return null;
      const { operatorId } = event.actor;
      const parsed = FormMailTestProps.safeParse(event.props);
      if (!parsed.success) return null;
      const { inboxKey, locale, copy } = parsed.data;
      const inbox = await deps.uow.run(principal, (ctx) => testInbox(ctx, operatorId));
      if (!inbox || inbox.key !== inboxKey) return null;
      return transactional(
        siteSender(deps.from, await siteOf(event.tenantId)),
        inbox.email,
        locale,
        testSubject(locale, copy.subject),
        copy.text
      );
    }
    const p = event.props as unknown as FormMailEventProps;
    if (typeof p.submissionId !== 'string' || typeof p.email !== 'string' || !p.copy) return null;
    if (!(await deps.uow.run(principal, (ctx) => formMailAllowed(ctx, p, event.id)))) return null;
    const site = await siteOf(event.tenantId);
    // Under every notification, also one with its own copy. It opens the admin, so it asks for a
    // login and says nothing by itself; a receipt goes to the visitor and has none.
    const link =
      p.kind === 'notification'
        ? {
            label: t(p.locale, 'mail.form.notification.link'),
            url: `${siteAdminUrl(deps.platform, site.slug)}/forms/${p.formId}/submissions/${p.submissionId}`,
          }
        : undefined;
    return transactional(
      siteSender(deps.from, site),
      p.recipient,
      p.locale,
      p.copy.subject,
      p.copy.text,
      link
    );
  };
}
export function formMailSubscriber(deps: FormMailDeliveryDeps): Subscriber {
  const source = formMailSource(deps);
  return {
    name: FORM_MAIL_SUBSCRIBER,
    types: ['form.mail.planned', FORM_MAIL_TEST_REQUESTED],
    async handle(event) {
      const message = await source(event);
      if (message) await sendOnce(deps, event, FORM_MAIL_SUBSCRIBER, message);
    },
  };
}
