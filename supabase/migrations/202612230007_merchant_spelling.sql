-- Apps print one shop as FRESH_BREAD, Fresh Bread or Fresh-Bread. Remembered
-- merchants ignore case, spaces and punctuation, and read & as "and".
create function tandem.merchant_key(label text) returns text language sql immutable set search_path='' as $$
  select regexp_replace(replace(lower(normalize(label,NFKC)),'&','and'),'[][\s_.,:;''’`"“”()/\\|*•·–—-]+','','g')
$$;
revoke all on function tandem.merchant_key(text) from public,anon,authenticated;

-- Keep one correction per shop, preferring the name that is easiest to read.
delete from tandem.merchants where label in (
  select label from (
    select label,row_number() over (partition by tandem.merchant_key(label) order by name=upper(name),name ~ '_',label) n
    from tandem.merchants) m where n>1);
create unique index merchants_key on tandem.merchants(tandem.merchant_key(label));
-- Payments that only differ from the kept name in spelling take that name.
update tandem.entries e set merchant=m.name from tandem.merchants m
  where e.merchant<>m.name and tandem.merchant_key(e.merchant)=tandem.merchant_key(m.name)
    and tandem.merchant_key(e.original)=tandem.merchant_key(m.label);

-- Unchanged apart from the remembered merchant lookup.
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
  select * into rule from tandem.merchants m where tandem.merchant_key(m.label)=tandem.merchant_key(receipt->>'merchant');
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

-- Unchanged apart from how a remembered merchant is stored.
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
    e.original := trim(item->>'merchant');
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
