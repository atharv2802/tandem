-- Savings are typed in by hand and never count as spending.
create table tandem.goals (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  target bigint not null check (target between 1 and 99999999999)
);
create table tandem.savings (
  id uuid primary key default gen_random_uuid(),
  saver uuid not null references tandem.members,
  amount bigint not null check (amount between 1 and 99999999999),
  saved_on date not null check (saved_on between '1900-01-01' and '9999-12-31'),
  kind text not null check (kind in ('Saved','Already saved','Taken out')),
  place text not null check (length(trim(place)) between 1 and 50),
  goal uuid references tandem.goals on delete set null,
  notes text not null default '' check (length(notes)<=500),
  entry uuid unique references tandem.entries on delete set null -- the payment it was moved from
);
alter table tandem.goals enable row level security;
alter table tandem.savings enable row level security;
revoke all on tandem.goals,tandem.savings from public,anon,authenticated;

create function public.save_saving(item jsonb) returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := tandem.member();
  s tandem.savings := jsonb_populate_record(null::tandem.savings,item);
begin
  if s.id is not null then
    update tandem.savings set amount=s.amount,saved_on=s.saved_on,kind=s.kind,place=trim(s.place),goal=s.goal,
      notes=coalesce(s.notes,'') where id=s.id and saver=actor;
    if not found then raise exception 'Cannot edit this saving'; end if;
    return;
  end if;
  -- A payment that was really savings stays in the ledger as a transfer, so its receipt is still a known one.
  if s.entry is not null then
    update tandem.entries set kind='Transfer',category='Transfers',review=''
      where id=s.entry and payer=actor and kind<>'Refund';
    if not found then raise exception 'Cannot move this payment'; end if;
  end if;
  insert into tandem.savings(saver,amount,saved_on,kind,place,goal,notes,entry)
    values(actor,s.amount,s.saved_on,s.kind,trim(s.place),s.goal,coalesce(s.notes,''),s.entry);
end $$;

create function public.delete_saving(saving_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := tandem.member();
begin
  delete from tandem.savings where id=saving_id and saver=actor;
  if not found then raise exception 'Cannot delete this saving'; end if;
end $$;

-- Goals belong to both people.
create function public.save_goal(item jsonb) returns void language plpgsql security definer set search_path='' as $$
declare g tandem.goals := jsonb_populate_record(null::tandem.goals,item);
begin
  perform tandem.member();
  insert into tandem.goals values(coalesce(g.id,gen_random_uuid()),trim(g.name),g.target)
    on conflict(id) do update set name=excluded.name,target=excluded.target;
end $$;

create function public.delete_goal(goal_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform tandem.member();
  delete from tandem.goals where id=goal_id;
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
      'created_at',created_at,'reason',tandem.capture_reason(c),
      'rule',(select to_jsonb(m) from tandem.merchants m where tandem.merchant_key(m.label)=tandem.merchant_key(c.draft->>'merchant'))) order by created_at desc) from tandem.captures c),'[]'),
    'rules',coalesce((select jsonb_agg(m order by label) from tandem.merchants m),'[]'),
    'savings',coalesce((select jsonb_agg(s order by saved_on desc,id) from tandem.savings s),'[]'),
    'goals',coalesce((select jsonb_agg(g order by name,id) from tandem.goals g),'[]')
  );
end $$;

revoke all on function public.save_saving(jsonb),public.delete_saving(uuid),public.save_goal(jsonb),public.delete_goal(uuid)
  from public,anon,authenticated;
grant execute on function public.save_saving(jsonb),public.delete_saving(uuid),public.save_goal(jsonb),public.delete_goal(uuid)
  to authenticated;
