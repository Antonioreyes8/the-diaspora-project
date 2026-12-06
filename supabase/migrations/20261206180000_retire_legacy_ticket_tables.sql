-- Apply only after deploying the retired-fulfillment app and verifying that
-- the ticketing service's historical archive still matches these tables.
begin;

lock table public.ticket_orders, public.tickets in access exclusive mode;

do $$
begin
  if (select count(*) from public.ticket_orders) <> 18
    or (select count(*) from public.tickets) <> 38 then
    raise exception 'Legacy ticket counts changed; reverify the archive and review this migration';
  end if;
end;
$$;

drop function public.fulfill_paid_ticket_order(text, text, text, bigint, uuid, text, integer, bigint, text);
drop function public.fulfill_paid_ticket_order(text, text, text, jsonb, text, bigint, text);
drop table public.tickets;
drop table public.ticket_orders;

commit;
