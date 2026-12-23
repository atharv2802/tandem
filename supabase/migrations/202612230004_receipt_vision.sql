create or replace function public.record_upi(credential text, receipt jsonb, try_ai boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  ref text := receipt->>'transaction_reference';
  result text;
  payment tandem.entries;
begin
  select id into actor from tandem.members where token_hash=sha256(convert_to(credential,'UTF8'));
  if actor is null then return jsonb_build_object('status','unauthorized'); end if;

  if try_ai and ref is not null and not exists(select 1 from tandem.entries where reference=ref)
     and not exists(select 1 from tandem.merchants where label=lower(trim(receipt->>'merchant')))
  then
    return jsonb_build_object('status','classify');
  end if;

  result := public.record_expense(credential,receipt);
  if result in ('saved','review') then
    select * into payment from tandem.entries where payer=actor and
      (reference=ref or (short_reference=receipt->>'short_reference' and
        receipt_minute=((receipt->>'date') || ' ' || (receipt->>'time'))::timestamp));
    return jsonb_build_object('status',result,'merchant',payment.merchant,
      'vision_id',case when result='review' and payment.category='Uncategorized'
        and not exists(select 1 from tandem.merchants where label=lower(trim(payment.original)))
        then payment.id end,
                              'category',payment.category,'account',payment.account);
  end if;
  return jsonb_build_object('status',result);
end $$;

-- Only enrich a new, unreviewed capture. A correction, another capture that
-- completed the label, deletion or token rotation wins over a late response.
create function public.apply_vision(credential text,entry_id uuid,source_label text,recipient text,suggestion text)
returns void language plpgsql security definer set search_path='' as $$
declare
  rule tandem.merchants;
begin
  select * into rule from tandem.merchants where label=lower(trim(recipient));
  update tandem.entries e
  set original=recipient, merchant=coalesce(rule.name,recipient),
      category=coalesce(rule.category,nullif(suggestion,''),e.category)
  from tandem.members m
  where e.id=entry_id and e.payer=m.id and m.token_hash=sha256(convert_to(credential,'UTF8'))
    and e.captured and e.review<>'' and e.review<>'Check duplicate reference'
    and e.category='Uncategorized' and e.original=source_label
    and (source_label='' or source_label=recipient);
end $$;
revoke all on function public.apply_vision(text,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.apply_vision(text,uuid,text,text,text) to service_role;
