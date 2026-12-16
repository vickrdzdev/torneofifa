-- Video de resumen al cerrar el Mercado de cada Jornada (compras y ventas del Fast Track, el
-- Draft de la Jornada y el Mercado abierto; nunca el Draft inicial). El mensaje de WhatsApp solo
-- dice "Esto pasó en el Mercado rumbo a la Jx"; el detalle va en el video.
-- (La idea de que la tarjeta volara a la plantilla del comprador se probó y se quitó.)
--
-- El resumen lo pide la app con un aviso programado (kind 'market_recap', key cal:<jornada>:recap)
-- a la hora del cierre; la función notify llama walkout_recap() con la ventana de tiempo
-- (desde el cierre del Mercado de la Jornada anterior hasta este). Si no hubo movimientos, no se manda.

alter table public.walkout_jobs alter column purchase_id drop not null;
alter table public.walkout_jobs add column if not exists kind text not null default 'buy';  -- buy | recap
alter table public.walkout_jobs add column if not exists payload jsonb;                      -- recap: { label, since, until }
create unique index if not exists walkout_jobs_recap_uq on public.walkout_jobs (season_id, (payload->>'label')) where kind = 'recap';

create or replace function public.walkout_recap(p_season uuid, p_label text, p_since timestamptz, p_until timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare jid uuid; n int;
begin
  select count(*) into n from team_purchases
   where season_id = p_season
     and ((draft is distinct from 'initial' and created_at > coalesce(p_since, '-infinity') and created_at <= p_until)
       or (sold_at > coalesce(p_since, '-infinity') and sold_at <= p_until));
  if n = 0 then return 'sin movimientos'; end if;
  insert into walkout_jobs (kind, season_id, payload)
  values ('recap', p_season, jsonb_build_object('label', p_label, 'since', p_since, 'until', p_until))
  on conflict (season_id, (payload->>'label')) where kind = 'recap' do nothing
  returning id into jid;
  if jid is null then return 'ya se había pedido'; end if;
  perform walkout_dispatch(jid);
  return 'pedido (' || n || ' movimientos)';
end $$;
revoke execute on function public.walkout_recap(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.walkout_recap(uuid, text, timestamptz, timestamptz) to service_role;
