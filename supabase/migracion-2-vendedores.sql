-- Migración 2: registrar qué vendedor hizo cada venta, gasto y cierre.
-- Supabase → SQL Editor → New query → pegar → Run.
alter table ventas  add column if not exists vendedor text;
alter table egresos add column if not exists vendedor text;
alter table cierres add column if not exists vendedor text;
notify pgrst, 'reload schema';
