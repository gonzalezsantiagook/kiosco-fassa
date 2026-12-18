-- Migración 6: fondos / pozos de plata, sus movimientos y gastos fijos del mes.
-- Supabase → SQL Editor → New query → pegar → Run. Se puede correr más de una vez.
create table if not exists fondos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text not null default 'efectivo',   -- efectivo | digital
  orden int not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists fondo_movs (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default current_date,
  fondo_id uuid references fondos(id) on delete cascade,
  monto numeric not null,          -- positivo entra, negativo sale
  motivo text,                     -- Cierre del día | Pago a proveedor | Gasto fijo | ...
  detalle text,
  gasto_fijo_id uuid,
  proveedor_id uuid references proveedores(id) on delete set null,
  ref text,                        -- cierre:AAAA-MM-DD | pase:<id>
  vendedor text,
  created_at timestamptz not null default now()
);
create index if not exists fondo_movs_fondo_idx on fondo_movs (fondo_id);
create index if not exists fondo_movs_fecha_idx on fondo_movs (fecha);
create table if not exists gastos_fijos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  monto numeric not null default 0,
  dia int,                         -- día del mes en que vence (opcional)
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on fondos, fondo_movs, gastos_fijos to authenticated;
grant select on fondos, fondo_movs, gastos_fijos to service_role;
do $$
declare t text;
begin
  foreach t in array array['fondos','fondo_movs','gastos_fijos']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "solo usuarios permitidos" on %I', t);
    execute format('create policy "solo usuarios permitidos" on %I for all to authenticated using (es_usuario_permitido()) with check (es_usuario_permitido())', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
