-- Reject unpaired phones before the Edge Function reads their receipt text.
-- The write RPC still checks the token in case it was revoked during processing.
create function public.phone_authorized(credential text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from tandem.members where token_hash=sha256(convert_to(credential,'UTF8'))
  )
$$;
revoke all on function public.phone_authorized(text) from public,anon,authenticated;
grant execute on function public.phone_authorized(text) to service_role;
