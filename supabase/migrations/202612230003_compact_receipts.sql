-- A partial reference is never a globally unique UPI ID. Keep the printed
-- minute stable even if the household later edits the expense time.
alter table tandem.entries
  add column short_reference text check (short_reference is null or (short_reference ~ '^[0-9]{4}$' and reference is null)),
  add column receipt_minute timestamp(0);

create or replace function public.record_expense(credential text, receipt jsonb) returns text language plpgsql security definer set search_path='' as $$
declare
  person tandem.members;
  rule tandem.merchants;
  label text := trim(coalesce(receipt->>'merchant',''));
  cat text := coalesce(nullif(trim(receipt->>'category'),''),'Uncategorized');
  prior tandem.entries;
  suffix text := receipt->>'short_reference';
  ref text := receipt->>'transaction_reference';
  bank text := coalesce(nullif(trim(receipt->>'account_label'),''),trim(receipt->>'bank'));
  acct text;
  paid timestamp;
  paise bigint;
  reason text := '';
begin
  -- Serialize both capture orders for this payer, including simultaneous retries.
  select * into person from tandem.members where token_hash=sha256(convert_to(credential,'UTF8')) for update;
  if not found then return 'unauthorized'; end if;
  if jsonb_typeof(receipt) is distinct from 'object' then return 'invalid'; end if;
  if receipt->'success' is distinct from 'true'::jsonb then return 'skipped'; end if;
  if exists (select 1 from jsonb_each(receipt) f
             where f.key in ('merchant','bank','account_label','category') and jsonb_typeof(f.value) not in ('string','null'))
     or receipt - array['amount','date','time','merchant','category','bank','transaction_reference','short_reference','account_label','needs_review','success'] <> '{}'::jsonb
     or not (
       (jsonb_typeof(receipt->'transaction_reference') is not distinct from 'string'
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
  -- Full references retain their existing global uniqueness. Only compare
  -- endings when at least one of the two captures lacks a full reference.
  select * into prior from tandem.entries
    where payer=person.id and coalesce(receipt_minute,paid_at)=paid
      and (short_reference is not null or suffix is not null)
      and coalesce(short_reference,right(reference,4))=coalesce(suffix,right(ref,4))
    order by (amount=paise) desc limit 1 for update;
  if found then
    if prior.amount<>paise then
      update tandem.entries set review='Check duplicate reference' where id=prior.id;
    elsif ref is not null and not exists(select 1 from tandem.entries where reference=ref) then
      update tandem.entries set reference=ref, short_reference=null,
        account=coalesce(nullif(account,''),acct,''),
        review=case when acct is not null then replace(review,' · Choose account','') else review end,
        merchant=case when review<>'' and label<>'' and (merchant like '%...' or merchant='Unknown merchant')
                      then label else merchant end,
        original=case when review<>'' and label<>'' and (original like '%...' or original='')
                      then label else original end
        where id=prior.id;
    end if;
    return 'duplicate';
  end if;
  select * into rule from tandem.merchants where tandem.merchants.label=lower(trim(receipt->>'merchant'));
  if rule.label is null and (receipt->'needs_review' is distinct from 'false'::jsonb or label='' or label ~* '^q[0-9]+'
    or cat not in ('Food','Groceries','Shopping','Fuel','Parking','Transport','Entertainment','Healthcare','Utilities','Rent','Travel','Education','Personal Care','Subscriptions'))
    then reason := 'Check merchant and category'; end if;
  if suffix is not null then reason := 'Check amount, merchant and category'; end if;
  if acct is null then reason := concat_ws(' · ',nullif(reason,''),'Choose account'); end if;
  insert into tandem.entries(payer,amount,paid_at,original,merchant,category,account,kind,reference,short_reference,receipt_minute,review,captured)
    values(person.id,paise,paid,label,coalesce(rule.name,nullif(label,''),'Unknown merchant'),coalesce(rule.category,cat),
           coalesce(acct,''),'Expense',ref,suffix,paid,reason,true)
    on conflict(reference) do nothing;
  if not found then
    update tandem.entries set review='Check duplicate reference' where reference=ref and (amount<>paise or payer<>person.id);
    return 'duplicate';
  end if;
  return case when reason='' then 'saved' else 'review' end;
exception when datetime_field_overflow or invalid_datetime_format or invalid_text_representation then return 'invalid';
end $$;

-- An authenticated first pass can ask for a category without inserting a provisional row.
-- The final insert always uses the same checks and merchant rules as the original shortcut.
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
                              'category',payment.category,'account',payment.account);
  end if;
  return jsonb_build_object('status',result);
end $$;
