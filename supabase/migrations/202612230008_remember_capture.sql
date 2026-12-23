-- A receipt fixed by hand can teach the household its merchant. The rule follows the
-- printed label, not the corrected name. The default keeps an already open page working.
drop function public.resolve_capture(uuid,jsonb);
create function public.resolve_capture(capture_id uuid,item jsonb,remember boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := tandem.member();
  printed text;
begin
  -- Deleting first locks the draft. Any validation or duplicate error rolls back the delete.
  delete from tandem.captures c where id=capture_id and payer=actor and tandem.capture_reason(c) is not null
    returning coalesce(draft->>'merchant','') into printed;
  if not found then raise exception 'Capture is unavailable'; end if;
  if item is not null then
    perform public.save_entry((item-'id')||jsonb_build_object('original',printed),remember);
  end if;
end $$;
revoke all on function public.resolve_capture(uuid,jsonb,boolean) from public,anon;
grant execute on function public.resolve_capture(uuid,jsonb,boolean) to authenticated;

-- Unchanged apart from the printed label of a new entry.
create or replace function public.save_entry(item jsonb, remember boolean) returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := tandem.member();
  target uuid := (item->>'id')::uuid;
  e tandem.entries;
begin
  if target is not null then
    select * into e from tandem.entries where id=target and payer=actor for update;
    if not found then raise exception 'Cannot edit this entry'; end if;
  else
    e.original := coalesce(nullif(trim(item->>'original'),''),trim(item->>'merchant'));
  end if;
  if not e.captured or target is null then
    e.reference := nullif(trim(item->>'reference'),'');
    e.app_reference := null;
    if e.reference ~ '[a-zA-Z]' then
      e.app_reference := upper(e.reference);
      e.reference := null;
    end if;
  end if;
  if item->>'account' not in ('Cash','') and (target is null or e.account is distinct from item->>'account')
     and not exists(select 1 from tandem.members where id=actor and (item->>'account')=any(accounts))
     then raise exception 'Choose one of your accounts'; end if;
  e.amount := (item->>'amount')::bigint;
  e.paid_at := (item->>'paid_at')::timestamp;
  e.merchant := trim(item->>'merchant');
  e.category := trim(item->>'category');
  e.account := item->>'account';
  e.kind := item->>'kind';
  e.notes := coalesce(item->>'notes','');
  if target is null then
    insert into tandem.entries(payer,amount,paid_at,original,merchant,category,account,kind,reference,app_reference,notes)
      values(actor,e.amount,e.paid_at,e.original,e.merchant,e.category,e.account,e.kind,e.reference,e.app_reference,e.notes);
  else
    update tandem.entries set amount=e.amount,paid_at=e.paid_at,merchant=e.merchant,category=e.category,
      account=e.account,kind=e.kind,reference=e.reference,app_reference=e.app_reference,notes=e.notes,review='' where id=target;
  end if;
  if remember and tandem.merchant_key(e.original)<>'' and e.kind='Expense' then
    insert into tandem.merchants values(lower(trim(e.original)),e.merchant,e.category)
    on conflict(tandem.merchant_key(label)) do update set name=excluded.name,category=excluded.category;
  end if;
end $$;

-- Unchanged apart from the remembered merchant of each capture.
create or replace function public.ledger() returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  return jsonb_build_object(
    'me',actor,
    'connected',(select token_hash is not null from tandem.members where id=actor),
    'members',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'accounts',accounts) order by id) from tandem.members),
    'entries',coalesce((select jsonb_agg(e order by paid_at desc,id) from tandem.entries e),'[]'),
    'captures',coalesce((select jsonb_agg(jsonb_build_object('id',id,'payer',payer,'draft',draft,
      'created_at',created_at,'reason',tandem.capture_reason(c),
      'rule',(select to_jsonb(m) from tandem.merchants m where tandem.merchant_key(m.label)=tandem.merchant_key(c.draft->>'merchant'))) order by created_at desc) from tandem.captures c),'[]'),
    'rules',coalesce((select jsonb_agg(m order by label) from tandem.merchants m),'[]')
  );
end $$;
