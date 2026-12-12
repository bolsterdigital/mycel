-- An attributed intent exists before a refund moves money (ADR 005 and ADR 019 rule 6).
-- The payment row serialises writers; the partial unique index also holds that rule at rest.
-- Supporter erasure clears the payment's supporter link. The intent carries no donor data.
create table refund_attempts (
  tenant_id   uuid not null references tenants(id),
  key         uuid not null,
  payment_id  uuid not null,
  status      text not null check (status in ('pending', 'sent', 'unknown', 'done', 'refused')),
  reason      text check (reason in ('already-refunded', 'too-old', 'insufficient-balance',
                'provider-refused', 'provider-failed', 'provider-canceled',
                'payment-ineligible', 'site-inactive')),
  actor       jsonb not null check (jsonb_typeof(actor) = 'object'),
  created_at  timestamptz not null,
  updated_at  timestamptz not null,
  primary key (tenant_id, key),
  foreign key (tenant_id, payment_id) references payments (tenant_id, id),
  check ((status = 'refused') = (reason is not null))
);
create unique index refund_attempts_one_open on refund_attempts (tenant_id, payment_id)
  where status in ('pending', 'sent', 'unknown');
create index refund_attempts_latest on refund_attempts
  (tenant_id, payment_id, created_at desc, key desc);
create index refund_attempts_due on refund_attempts (tenant_id, updated_at, key)
  where status in ('pending', 'sent', 'unknown');
alter table refund_attempts enable row level security;
alter table refund_attempts force row level security;
create policy tenant_isolation on refund_attempts to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (status, reason, updated_at) on refund_attempts to mycel_app;
