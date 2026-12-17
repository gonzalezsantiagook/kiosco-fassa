-- Migración 5: pedidos con día de llegada y costo total (opcional).
-- Supabase → SQL Editor → New query → pegar → Run. Se puede correr más de una vez.
alter table pedidos add column if not exists llega date;
alter table pedidos add column if not exists costo_total numeric;
notify pgrst, 'reload schema';
