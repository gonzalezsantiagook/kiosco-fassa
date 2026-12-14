-- Migración 3: stock seguro con varios dispositivos.
-- Suma o resta stock en el servidor en un solo paso, así dos ventas
-- simultáneas (celu y compu) nunca se pisan.
-- Se puede correr más de una vez sin problema.

create or replace function ajustar_stock(p_id uuid, p_delta numeric)
returns numeric
language sql
security invoker            -- respeta los permisos (solo usuarios permitidos)
set search_path = public
as $$
  update productos set stock = round(stock + p_delta, 2)
  where id = p_id
  returning stock;
$$;

grant execute on function ajustar_stock(uuid, numeric) to authenticated;
notify pgrst, 'reload schema';
