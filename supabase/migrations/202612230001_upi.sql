-- An authenticated first pass can ask for a category without inserting a provisional row.
-- The final insert always uses the same checks and merchant rules as the original shortcut.
create function public.record_upi(credential text, receipt jsonb, try_ai boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  ref text := receipt->>'transaction_reference';
  result text;
  payment tandem.entries;
begin
  select id into actor from tandem.members where token_hash=sha256(convert_to(credential,'UTF8'));
  if actor is null then return jsonb_build_object('status','unauthorized'); end if;

  if try_ai and not exists(select 1 from tandem.entries where reference=ref)
     and not exists(select 1 from tandem.merchants where label=lower(trim(receipt->>'merchant')))
  then
    return jsonb_build_object('status','classify');
  end if;

  result := public.record_expense(credential,receipt);
  if result in ('saved','review') then
    select * into payment from tandem.entries where reference=ref and payer=actor;
    return jsonb_build_object('status',result,'merchant',payment.merchant,
                              'category',payment.category,'account',payment.account);
  end if;
  return jsonb_build_object('status',result);
end $$;

revoke all on function public.record_upi(text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.record_upi(text,jsonb,boolean) to service_role;
