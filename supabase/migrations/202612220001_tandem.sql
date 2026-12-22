-- This instance serves one household. Only explicitly enrolled auth users are members.
create schema tandem;
revoke all on schema tandem from public, anon, authenticated;
create table tandem.members (
  id uuid primary key references auth.users on delete restrict,
  name text not null check (length(trim(name)) between 1 and 50),
  accounts text[] not null default '{}',
  token_hash bytea unique
);
create table tandem.merchants (
  label text primary key,
  name text not null,
  category text not null
);
create table tandem.entries (
  id uuid primary key default gen_random_uuid(),
  payer uuid not null references tandem.members,
  amount bigint not null check(amount between 1 and 99999999999),
  paid_at timestamp(0) not null check (isfinite(paid_at) and paid_at >= '1900-01-01' and paid_at < '10000-01-01'), -- wall clock in Asia/Kolkata
  original text not null,
  merchant text not null check(length(trim(merchant)) between 1 and 120),
  category text not null check(length(trim(category)) between 1 and 50),
  account text not null,
  kind text not null check(kind in ('Expense','Transfer','Refund')),
  reference text unique check(reference ~ '^[0-9]{12}$'),
  notes text not null default '' check(length(notes)<=500),
  review text not null default '',
  captured boolean not null default false
);
alter table tandem.members enable row level security;
alter table tandem.merchants enable row level security;
alter table tandem.entries enable row level security;

-- Tables stay private. Every operation below checks the session or a phone token.
create function tandem.member() returns uuid language plpgsql stable set search_path='' as $$
begin
  if not exists(select 1 from tandem.members where id=auth.uid()) then
    raise exception 'Household membership required' using errcode='42501';
  end if;
  return auth.uid();
end $$;

create function public.ledger() returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  return jsonb_build_object(
    'me',actor,
    'connected',(select token_hash is not null from tandem.members where id=actor),
    'members',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'accounts',accounts) order by id) from tandem.members),
    'entries',coalesce((select jsonb_agg(e order by paid_at desc,id) from tandem.entries e),'[]'),
    'rules',coalesce((select jsonb_agg(m order by label) from tandem.merchants m),'[]')
  );
end $$;

create function public.save_profile(display_name text, labels text[]) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  if cardinality(labels)>10 or exists(select 1 from unnest(labels) l where l is null or length(trim(l)) not between 1 and 60 or lower(trim(l))='cash')
    or (select count(distinct lower(trim(l))) from unnest(labels) l)<>cardinality(labels)
    then raise exception 'Invalid account labels'; end if;
  update tandem.members set name=trim(display_name), accounts=array(select trim(l) from unnest(labels) l) where id=actor;
end $$;

create function public.phone_token(issue boolean) returns text language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member(); secret text;
begin
  if issue then secret := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''); end if;
  update tandem.members set token_hash=sha256(convert_to(secret,'UTF8')) where id=actor;
  return secret;
end $$;

create function public.forget_merchant(original_label text) returns void language plpgsql security definer set search_path='' as $$
begin
  perform tandem.member();
  delete from tandem.merchants where label=original_label;
end $$;

create function public.delete_entry(entry_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  delete from tandem.entries where id=entry_id and payer=actor;
  if not found then raise exception 'Cannot delete this entry'; end if;
end $$;

create function public.save_entry(item jsonb, remember boolean) returns void language plpgsql security definer set search_path='' as $$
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
  if not e.captured or target is null then e.reference := nullif(trim(item->>'reference'),''); end if;
  if item->>'account' <> 'Cash' and (target is null or e.account is distinct from item->>'account')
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
    insert into tandem.entries(payer,amount,paid_at,original,merchant,category,account,kind,reference,notes)
      values(actor,e.amount,e.paid_at,e.original,e.merchant,e.category,e.account,e.kind,e.reference,e.notes);
  else
    update tandem.entries set amount=e.amount,paid_at=e.paid_at,merchant=e.merchant,category=e.category,
      account=e.account,kind=e.kind,reference=e.reference,notes=e.notes,review='' where id=target;
  end if;
  if remember and e.original<>'' and e.kind='Expense' then
    insert into tandem.merchants values(lower(trim(e.original)),e.merchant,e.category)
    on conflict(label) do update set name=excluded.name,category=excluded.category;
  end if;
end $$;

-- Only the Edge Function can call this RPC. The phone cannot select a payer.
create function public.record_expense(credential text, receipt jsonb) returns text language plpgsql security definer set search_path='' as $$
declare
  person tandem.members;
  rule tandem.merchants;
  label text := trim(coalesce(receipt->>'merchant',''));
  cat text := coalesce(nullif(trim(receipt->>'category'),''),'Uncategorized');
  ref text := receipt->>'transaction_reference';
  bank text := coalesce(nullif(trim(receipt->>'account_label'),''),trim(receipt->>'bank'));
  acct text;
  paid timestamp;
  paise bigint;
  reason text := '';
begin
  select * into person from tandem.members where token_hash=sha256(convert_to(credential,'UTF8'));
  if not found then return 'unauthorized'; end if;
  if jsonb_typeof(receipt) is distinct from 'object' then return 'invalid'; end if;
  if receipt->'success' is distinct from 'true'::jsonb then return 'skipped'; end if;
  if exists (select 1 from jsonb_each(receipt) f
             where f.key in ('merchant','bank','account_label','category') and jsonb_typeof(f.value) not in ('string','null'))
     or receipt - array['amount','date','time','merchant','category','bank','transaction_reference','account_label','needs_review','success'] <> '{}'::jsonb
     or jsonb_typeof(receipt->'transaction_reference') is distinct from 'string'
     or ref !~ '^[0-9]{12}$'
     or coalesce(receipt->>'amount','') !~ '^[0-9]{1,9}([.][0-9]{1,2})?$'
     or coalesce(receipt->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(receipt->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or length(label)>120 or length(cat)>50 or label ~ '@' or cat ~ '@'
     then return 'invalid'; end if;
  paise := (receipt->>'amount')::numeric*100;
  if paise<=0 or (receipt->>'date')<'1900-01-01' then return 'invalid'; end if;
  paid := ((receipt->>'date') || ' ' || (receipt->>'time'))::timestamp;
  select l into acct from unnest(person.accounts) l where lower(l)=lower(bank);
  select * into rule from tandem.merchants where tandem.merchants.label=lower(trim(receipt->>'merchant'));
  if rule.label is null and (receipt->'needs_review' is distinct from 'false'::jsonb or label='' or label ~* '^q[0-9]+'
    or cat not in ('Food','Groceries','Shopping','Fuel','Parking','Transport','Entertainment','Healthcare','Utilities','Rent','Travel','Education','Personal Care','Subscriptions'))
    then reason := 'Check merchant and category'; end if;
  if acct is null then reason := concat_ws(' · ',nullif(reason,''),'Choose account'); end if;
  insert into tandem.entries(payer,amount,paid_at,original,merchant,category,account,kind,reference,review,captured)
    values(person.id,paise,paid,label,coalesce(rule.name,nullif(label,''),'Unknown merchant'),coalesce(rule.category,cat),
           coalesce(acct,''),'Expense',ref,reason,true)
    on conflict(reference) do nothing;
  if not found then
    update tandem.entries set review='Check duplicate reference' where reference=ref and (amount<>paise or payer<>person.id);
    return 'duplicate';
  end if;
  return case when reason='' then 'saved' else 'review' end;
exception when datetime_field_overflow or invalid_datetime_format or invalid_text_representation then return 'invalid';
end $$;

revoke all on function public.record_expense(text,jsonb) from public, anon, authenticated;
grant execute on function public.record_expense(text,jsonb) to service_role;
revoke all on function public.ledger(),public.save_profile(text,text[]),public.phone_token(boolean),
  public.save_entry(jsonb,boolean),public.delete_entry(uuid),public.forget_merchant(text) from public, anon;
grant execute on function public.ledger(),public.save_profile(text,text[]),public.phone_token(boolean),
  public.save_entry(jsonb,boolean),public.delete_entry(uuid),public.forget_merchant(text) to authenticated;
