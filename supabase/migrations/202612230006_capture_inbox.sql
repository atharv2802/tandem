-- Both an authenticated upload and a later retry use the original payer.
-- Keep the existing validation, reference matching and row locking in one function.
create or replace function tandem.record_payment(actor uuid, receipt jsonb) returns text language plpgsql security definer set search_path='' as $$
declare
  person tandem.members;
  rule tandem.merchants;
  label text := trim(coalesce(receipt->>'merchant',''));
  cat text := coalesce(nullif(trim(receipt->>'category'),''),'Uncategorized');
  prior tandem.entries;
  suffix text := receipt->>'short_reference';
  ref text := receipt->>'transaction_reference';
  app_ref text := receipt->>'app_reference';
  bank text := coalesce(nullif(trim(receipt->>'account_label'),''),trim(receipt->>'bank'));
  acct text;
  paid timestamp;
  paise bigint;
  reason text := '';
  complete_name boolean;
begin
  -- Serialize both capture orders for this payer, including simultaneous retries.
  select * into person from tandem.members where id=actor for update;
  if not found then return 'unauthorized'; end if;
  if jsonb_typeof(receipt) is distinct from 'object' then return 'invalid'; end if;
  if receipt->'success' is distinct from 'true'::jsonb then return 'skipped'; end if;
  if exists (select 1 from jsonb_each(receipt) f
             where f.key in ('merchant','bank','account_label','category') and jsonb_typeof(f.value) not in ('string','null'))
     or receipt - array['amount','date','time','merchant','category','bank','transaction_reference','short_reference','app_reference','account_label','needs_review','success'] <> '{}'::jsonb
     or (receipt ? 'app_reference' and (jsonb_typeof(receipt->'app_reference') <> 'string'
         or app_ref !~ '^[A-Z0-9-]{8,48}$' or app_ref !~ '[A-Z]' or app_ref !~ '[0-9]'))
     or not (
       (app_ref is not null and not receipt ? 'transaction_reference' and not receipt ? 'short_reference')
       or (jsonb_typeof(receipt->'transaction_reference') is not distinct from 'string'
        and ref ~ '^[0-9]{12}$' and not receipt ? 'short_reference')
       or (jsonb_typeof(receipt->'short_reference') is not distinct from 'string'
        and suffix ~ '^[0-9]{4}$' and not receipt ? 'transaction_reference')
     )
     or coalesce(receipt->>'amount','') !~ '^[0-9]{1,9}([.][0-9]{1,2})?$'
     or coalesce(receipt->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(receipt->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or length(label)>120 or length(cat)>50 or label ~ '@' or cat ~ '@'
     then return 'invalid'; end if;
  paise := (receipt->>'amount')::numeric*100;
  if paise<=0 or (receipt->>'date')<'1900-01-01' then return 'invalid'; end if;
  paid := ((receipt->>'date') || ' ' || (receipt->>'time'))::timestamp;
  select l into acct from unnest(person.accounts) l where lower(l)=lower(bank);
  -- Match either full ID. Only use the last four digits for a partial
  -- reference from the same person and printed payment minute.
  select * into prior from tandem.entries
    where reference=ref or app_reference=app_ref or (
      payer=person.id and coalesce(receipt_minute,paid_at)=paid
      and (short_reference is not null or suffix is not null)
      and coalesce(short_reference,right(reference,4))=coalesce(suffix,right(ref,4)))
    order by (reference=ref or app_reference=app_ref) desc nulls last, (amount=paise) desc
    limit 1 for update;
  if found then
    if prior.amount<>paise or prior.payer<>person.id or prior.reference<>ref or prior.app_reference<>app_ref
       or exists(select 1 from tandem.entries where id<>prior.id and (reference=ref or app_reference=app_ref)) then
      update tandem.entries set review='Check duplicate reference' where id=prior.id;
    elsif prior.captured and ((ref is not null and prior.reference is null)
          or (app_ref is not null and prior.app_reference is null)) then
      -- OCR can drop the ellipsis from the compact receipt. Extend a prefix
      -- only while the original label is still unreviewed and uncorrected.
      complete_name := prior.review<>'' and label<>'' and
        (prior.merchant='Unknown merchant' or (prior.merchant=prior.original and prior.short_reference is not null
          and starts_with(lower(label),lower(rtrim(prior.original,'.')))));
      update tandem.entries set reference=coalesce(reference,ref),app_reference=coalesce(app_reference,app_ref),
        short_reference=case when ref is null then short_reference end,
        account=coalesce(nullif(account,''),acct,''),
        merchant=case when complete_name then label else merchant end,
        original=case when complete_name then label else original end
        where id=prior.id;
    end if;
    return 'duplicate';
  end if;
  select * into rule from tandem.merchants where tandem.merchants.label=lower(trim(receipt->>'merchant'));
  if rule.label is null and (receipt->'needs_review' is distinct from 'false'::jsonb or label='' or label ~* '^q[0-9]+'
    or cat not in ('Food','Groceries','Shopping','Fuel','Parking','Transport','Entertainment','Healthcare','Utilities','Rent','Travel','Education','Personal Care','Subscriptions'))
    then reason := 'Check merchant and category'; end if;
  if suffix is not null then reason := 'Check amount, merchant and category'; end if;
  insert into tandem.entries(payer,amount,paid_at,original,merchant,category,account,kind,reference,app_reference,short_reference,receipt_minute,review,captured)
    values(person.id,paise,paid,label,coalesce(rule.name,nullif(label,''),'Unknown merchant'),coalesce(rule.category,cat),
           coalesce(acct,''),'Expense',ref,app_ref,suffix,paid,reason,true)
    on conflict do nothing;
  if not found then
    update tandem.entries set review='Check duplicate reference' where (reference=ref or app_reference=app_ref) and (amount<>paise or payer<>person.id);
    return 'duplicate';
  end if;
  return case when reason='' then 'saved' else 'review' end;
exception when datetime_field_overflow or invalid_datetime_format or invalid_text_representation then return 'invalid';
end $$;

revoke all on function tandem.record_payment(uuid,jsonb) from public,anon,authenticated;

create or replace function public.record_expense(credential text, receipt jsonb)
returns text language sql security definer set search_path='' as $$
  select tandem.record_payment((select id from tandem.members
    where token_hash=sha256(convert_to(credential,'UTF8'))),receipt)
$$;

-- Keep the image with its draft so a single commit can save the expense and remove both.
create table tandem.captures (
  id uuid primary key default gen_random_uuid(),
  payer uuid not null references tandem.members,
  created_at timestamptz not null default now(),
  started_at timestamptz not null default now(),
  attempt integer not null default 1,
  ocr text not null,
  photo bytea not null,
  account_label text,
  draft jsonb not null,
  reason text
);
alter table tandem.captures enable row level security;
revoke all on tandem.captures from public,anon,authenticated;

create function tandem.capture_reason(c tandem.captures) returns text language sql stable set search_path='' as $$
  select coalesce(c.reason,case when c.started_at < now()-interval '2 minutes'
    then 'Processing interrupted. Retry or enter the details.' end)
$$;

create function public.enqueue_capture(credential text,ocr text,photo text,account_label text,draft jsonb)
returns uuid language sql security definer set search_path='' as $$
  insert into tandem.captures(payer,ocr,photo,account_label,draft)
    select id,ocr,decode(photo,'base64'),account_label,draft from tandem.members
    where token_hash=sha256(convert_to(credential,'UTF8'))
  returning id
$$;

create function public.retry_capture(capture_id uuid,actor uuid)
returns jsonb language sql security definer set search_path='' as $$
  update tandem.captures c set attempt=attempt+1,started_at=now(),reason=null
    where id=capture_id and payer=actor and tandem.capture_reason(c) is not null
    returning jsonb_build_object('attempt',attempt,'ocr',ocr,'account_label',account_label,
      'photo',replace(encode(photo,'base64'),chr(10),''))
$$;

create function public.finish_capture(capture_id uuid,attempt_no integer,receipt jsonb,failure text)
returns text language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  result text;
begin
  select payer into actor from tandem.captures where id=capture_id
    and attempt=attempt_no and reason is null for update;
  if not found then return 'stale'; end if;
  if receipt is not null then result := tandem.record_payment(actor,receipt); end if;
  if result in ('saved','review','duplicate') then
    delete from tandem.captures where id=capture_id;
    return result;
  end if;
  update tandem.captures set reason=coalesce(failure,'Check the payment details.') where id=capture_id;
  return 'failed';
end $$;

create function public.capture_image(capture_id uuid) returns text language plpgsql security definer set search_path='' as $$
begin
  perform tandem.member();
  return (select replace(encode(photo,'base64'),chr(10),'') from tandem.captures where id=capture_id);
end $$;

create function public.resolve_capture(capture_id uuid,item jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  -- Deleting first locks the draft. Any validation or duplicate error rolls back the delete.
  delete from tandem.captures c where id=capture_id and payer=actor and tandem.capture_reason(c) is not null;
  if not found then raise exception 'Capture is unavailable'; end if;
  if item is not null then perform public.save_entry(item-'id',false); end if;
end $$;

create or replace function public.ledger() returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  return jsonb_build_object(
    'me',actor,
    'connected',(select token_hash is not null from tandem.members where id=actor),
    'members',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'accounts',accounts) order by id) from tandem.members),
    'entries',coalesce((select jsonb_agg(e order by paid_at desc,id) from tandem.entries e),'[]'),
    'captures',coalesce((select jsonb_agg(jsonb_build_object('id',id,'payer',payer,'draft',draft,
      'created_at',created_at,'reason',tandem.capture_reason(c)) order by created_at desc) from tandem.captures c),'[]'),
    'rules',coalesce((select jsonb_agg(m order by label) from tandem.merchants m),'[]')
  );
end $$;

revoke all on function public.enqueue_capture(text,text,text,text,jsonb),public.finish_capture(uuid,integer,jsonb,text),
  public.retry_capture(uuid,uuid),public.capture_image(uuid),public.resolve_capture(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_capture(text,text,text,text,jsonb),public.finish_capture(uuid,integer,jsonb,text),
  public.retry_capture(uuid,uuid) to service_role;
grant execute on function public.capture_image(uuid),public.resolve_capture(uuid,jsonb) to authenticated;
