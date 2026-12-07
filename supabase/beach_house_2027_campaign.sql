begin;

alter table public.beach_house_reminder_deliveries
  add column if not exists campaign text not null default 'legacy';

-- Locate the old unique constraint by its columns because PostgreSQL truncates its generated name.
do $$
declare old_unique name;
begin
  select conname into old_unique
  from pg_constraint
  where conrelid = 'public.beach_house_reminder_deliveries'::regclass
    and contype = 'u'
    and pg_get_constraintdef(oid) = 'UNIQUE (subscriber_id, payment_date, days_before)';
  if old_unique is not null then
    execute format('alter table public.beach_house_reminder_deliveries drop constraint %I', old_unique);
  end if;
end;
$$;

alter table public.beach_house_reminder_deliveries
  drop constraint if exists beach_house_reminder_deliveries_days_before_check,
  add constraint beach_house_reminder_deliveries_days_before_check
    check (days_before in (14, 7, 1, 0));

create unique index if not exists beach_house_reminder_delivery_campaign_uidx
  on public.beach_house_reminder_deliveries (subscriber_id, payment_date, days_before, campaign);

commit;
