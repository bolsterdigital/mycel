-- Check the current verified inbox both when test mail is queued and when it is delivered.
-- The existing member_read policy scopes this column to members of the current tenant.
grant select (email_verified_at) on operators to mycel_app;
