-- Migración 4: fiado / cuenta corriente de clientes.
-- Supabase → SQL Editor → New query → pegar → Run. Se puede correr más de una vez.
create table if not exists clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text,
  limite numeric,                 -- tope de deuda (opcional)
  notas text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists cuenta_movs (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default current_date,
  cliente_id uuid references clientes(id) on delete cascade,
  tipo text not null,             -- fiado (suma deuda) | pago (resta deuda)
  monto numeric not null,
  medio_pago text,                -- con qué pagó (solo pagos)
  detalle text,
  ventas jsonb not null default '[]',  -- ids de las ventas fiadas
  vendedor text,
  created_at timestamptz not null default now()
);
create index if not exists cuenta_movs_cliente_idx on cuenta_movs (cliente_id);
create index if not exists cuenta_movs_fecha_idx on cuenta_movs (fecha);
grant select, insert, update, delete on clientes, cuenta_movs to authenticated;
grant select on clientes, cuenta_movs to service_role;
do $$
declare t text;
begin
  foreach t in array array['clientes','cuenta_movs']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "solo usuarios permitidos" on %I', t);
    execute format('create policy "solo usuarios permitidos" on %I for all to authenticated using (es_usuario_permitido()) with check (es_usuario_permitido())', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
