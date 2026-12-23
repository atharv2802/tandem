-- Phones that want to hear when the other person pays. Only real push services are allowed,
-- because the server posts to these addresses.
create table tandem.devices (
  endpoint text primary key check (length(endpoint)<1000 and
    endpoint ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)/'),
  member uuid not null references tandem.members,
  keys jsonb not null
);
alter table tandem.devices enable row level security;
revoke all on tandem.devices from public,anon,authenticated;

-- Payments already recorded are old news.
alter table tandem.entries add column announced boolean not null default true;
alter table tandem.entries alter column announced set default false;

-- Without keys, the phone stops hearing about payments.
create function public.save_device(address text, secrets jsonb) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  if secrets is null then
    delete from tandem.devices where endpoint=address and member=actor;
  else
    insert into tandem.devices values(address,actor,secrets)
      on conflict(endpoint) do update set member=actor,keys=secrets;
  end if;
end $$;

-- Each captured payment is handed out once, to everyone except its payer.
create function public.take_news() returns jsonb language sql security definer set search_path='' as $$
  with news as (
    update tandem.entries set announced=true where captured and not announced
    returning payer,amount,merchant
  )
  select coalesce(jsonb_agg(jsonb_build_object('name',m.name,'amount',n.amount,'merchant',n.merchant,
      'device',jsonb_build_object('endpoint',d.endpoint,'keys',d.keys))),'[]')
    from news n join tandem.members m on m.id=n.payer join tandem.devices d on d.member<>n.payer
$$;

-- For a phone that has removed Tandem.
create function public.drop_device(address text) returns void language sql security definer set search_path='' as $$
  delete from tandem.devices where endpoint=address
$$;

revoke all on function public.save_device(text,jsonb),public.take_news(),public.drop_device(text) from public,anon,authenticated;
grant execute on function public.save_device(text,jsonb) to authenticated;
grant execute on function public.take_news(),public.drop_device(text) to service_role;
