-- =====================================================================
--  Kiosco · Gestión diaria — esquema de base de datos para Supabase
--  Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
--  IMPORTANTE: al final, cambiá el email en "usuarios_permitidos".
-- =====================================================================

create extension if not exists pgcrypto;

create table if not exists ajustes (
  id text primary key,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  color text,
  orden int default 0,
  created_at timestamptz not null default now()
);

create table if not exists proveedores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text,
  dias_visita text,
  notas text,
  created_at timestamptz not null default now()
);

create table if not exists productos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  categoria_id uuid references categorias(id) on delete set null,
  proveedor_id uuid references proveedores(id) on delete set null,
  codigo text,
  unidad text default 'u',
  costo numeric not null default 0,
  margen numeric not null default 0,
  precio numeric not null default 0,
  stock numeric not null default 0,
  stock_minimo numeric not null default 0,
  stock_ideal numeric,
  controla_vencimiento boolean not null default false,
  activo boolean not null default true,
  notas text,
  created_at timestamptz not null default now()
);

-- Cada entrada o salida de stock (venta, ingreso, merma, ajuste…)
create table if not exists movimientos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default current_date,
  producto_id uuid references productos(id) on delete set null,
  tipo text not null,            -- venta | ingreso | ajuste | merma | consumo | inicial
  cantidad numeric not null,     -- positivo suma stock, negativo resta
  costo_unit numeric,
  precio_unit numeric,
  nota text,
  ref text,                      -- agrupa movimientos (venta, cierre del día, pedido…)
  created_at timestamptz not null default now()
);

-- Dinero que entra por ventas (por categoría o por producto)
create table if not exists ventas (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default current_date,
  categoria_id uuid references categorias(id) on delete set null,
  medio_pago text not null,
  monto numeric not null,
  producto_id uuid references productos(id) on delete set null,
  cantidad numeric,
  nota text,
  vendedor text,
  created_at timestamptz not null default now()
);

-- Dinero que sale (pago a proveedores, gastos, retiros)
create table if not exists egresos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default current_date,
  tipo text,
  medio_pago text,
  monto numeric not null,
  proveedor_id uuid references proveedores(id) on delete set null,
  descripcion text,
  vendedor text,
  created_at timestamptz not null default now()
);

create table if not exists cierres (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique,
  efectivo_inicial numeric default 0,
  efectivo_esperado numeric,
  efectivo_contado numeric,
  diferencia numeric,
  total_ventas numeric,
  notas text,
  vendedor text,
  created_at timestamptz not null default now()
);

create table if not exists pedidos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default current_date,
  proveedor_id uuid references proveedores(id) on delete set null,
  estado text not null default 'borrador',   -- borrador | enviado | recibido
  items jsonb not null default '[]',
  notas text,
  recibido_fecha date,
  llega date,                 -- día en que tiene que llegar
  costo_total numeric,        -- lo que cuesta el pedido (opcional)
  created_at timestamptz not null default now()
);

-- Lotes con fecha de vencimiento
create table if not exists lotes (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid references productos(id) on delete cascade,
  cantidad numeric not null default 0,
  vencimiento date not null,
  estado text not null default 'activo',     -- activo | agotado | retirado
  nota text,
  created_at timestamptz not null default now()
);

create index if not exists movimientos_fecha_idx on movimientos (fecha);
create index if not exists movimientos_producto_idx on movimientos (producto_id);
create index if not exists movimientos_ref_idx on movimientos (ref);
create index if not exists ventas_fecha_idx on ventas (fecha);
create index if not exists egresos_fecha_idx on egresos (fecha);
create index if not exists lotes_venc_idx on lotes (vencimiento) where estado = 'activo';

-- =====================================================================
--  SEGURIDAD
--  Solo los emails de esta lista pueden leer o escribir datos, aunque
--  alguien lograra crearse una cuenta.
-- =====================================================================
create table if not exists usuarios_permitidos (
  email text primary key
);

create or replace function es_usuario_permitido() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from usuarios_permitidos
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

alter table usuarios_permitidos enable row level security;  -- sin políticas: nadie la lee desde la web

grant usage on schema public to authenticated;
grant select, insert, update, delete on
  ajustes, categorias, proveedores, productos, movimientos, ventas, egresos, cierres, pedidos, lotes
  to authenticated;

-- La copia de seguridad automática (repo kiosco-fassa-backups) lee con la clave secreta.
grant usage on schema public to service_role;
grant select on all tables in schema public to service_role;

do $$
declare t text;
begin
  foreach t in array array['ajustes','categorias','proveedores','productos','movimientos','ventas','egresos','cierres','pedidos','lotes']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "solo usuarios permitidos" on %I', t);
    execute format('create policy "solo usuarios permitidos" on %I for all to authenticated using (es_usuario_permitido()) with check (es_usuario_permitido())', t);
  end loop;
end $$;

-- 👇 CAMBIÁ ESTOS EMAILS por los usuarios que creaste en Authentication → Users
-- (el usuario "fassa" tiene el email fassa@kiosco.app)
insert into usuarios_permitidos (email) values
  ('fassa@kiosco.app')
on conflict do nothing;

-- Stock seguro con varios dispositivos: suma/resta en un solo paso en el servidor.
create or replace function ajustar_stock(p_id uuid, p_delta numeric)
returns numeric language sql security invoker set search_path = public as $$
  update productos set stock = round(stock + p_delta, 2) where id = p_id returning stock;
$$;
grant execute on function ajustar_stock(uuid, numeric) to authenticated;

-- Fiado / cuenta corriente de clientes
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
