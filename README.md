# Kiosco Fassa · Stock y caja

Sistema web para manejar el kiosco día a día: stock, ventas, cierre de caja, pedidos a proveedores, vencimientos e informes.
Funciona en la compu y en el celular, entrando con usuario y contraseña.

## Qué incluye

| Pantalla | Para qué sirve |
|---|---|
| **Inicio** | Ventas de hoy, de la semana y del mes, pendientes del día, stock bajo y próximos vencimientos |
| **Ventas del día** | *Venta rápida por categoría* (rubro + importe + forma de pago) o *venta por producto* con buscador o lector de código de barras (descuenta el stock solo) |
| **Cierre de caja** | 1) totales por categoría y forma de pago · 2) descontar del stock lo vendido ("cargo lo que vendí" o "cuento lo que queda") · 3) gastos, pagos y retiros · 4) arqueo de efectivo con contador de billetes |
| **Stock y productos** | Costo, % de ganancia y precio de venta (con redondeo), stock mínimo e ideal, ajustes (merma, consumo, conteo), historial, ingreso de mercadería y aumento de precios por % para toda una categoría o proveedor |
| **Pedidos** | Sugiere qué pedir según el stock mínimo, agrupado por proveedor, y lo manda por WhatsApp. Al recibir el pedido, suma el stock |
| **Vencimientos** | Lotes con fecha de vencimiento, avisos y retiro como merma |
| **Informes** | Por día, semana, mes o fechas elegidas: ventas por categoría y forma de pago, promedio por día de la semana, productos más vendidos (unidades, $, % y ganancia), productos que no rotan, gastos, diferencias de caja y exportación a CSV/Excel |
| **Ajustes** | Categorías, proveedores, formas de pago, redondeo, copia de seguridad |

## Probarlo ya (modo demo)

Sin configurar nada, la app arranca en **modo demo**: los datos quedan guardados solo en ese navegador.
En *Ajustes* → **Cargar datos de ejemplo** se cargan 45 días de datos para ver cómo queda.

```bash
cd kiosco-miramar
python3 -m http.server 8080
# abrir http://localhost:8080
```

## Ponerlo en internet (gratis)

Se usan dos servicios gratuitos: **Supabase** (base de datos y usuarios) y **Netlify**, **Vercel** o **Cloudflare Pages** (la página).

### 1. Base de datos (Supabase)
1. Crear una cuenta en supabase.com y un proyecto nuevo (región São Paulo).
2. **SQL Editor** → *New query* → pegar todo `supabase/schema.sql`. Antes de ejecutarlo, en la última línea poner el email del usuario (por ejemplo `kiosco@kiosco.app`). Ejecutar con **Run**.
3. **Authentication → Sign In / Providers → Email**: desactivar *Allow new users to sign up*. Así nadie más puede crearse una cuenta.
4. **Authentication → Users → Add user → Create new user**: email `kiosco@kiosco.app`, una contraseña fuerte y tildar *Auto Confirm User*.
   Para entrar se escribe solo `kiosco` (el dominio se agrega automáticamente).
5. **Project Settings → API**: copiar *Project URL* y la clave *anon / publishable* en `js/config.js`.

> La clave *anon* puede estar en la página: los datos están protegidos por las reglas de seguridad (RLS). Solo pueden leer y escribir los emails que figuran en la tabla `usuarios_permitidos`.
> Para sumar un empleado: crear el usuario en Supabase y agregar su email con `insert into usuarios_permitidos values ('empleado@kiosco.app');`

### 2. La página
- **Netlify**: arrastrar la carpeta del proyecto a app.netlify.com/drop.
- **Vercel / Cloudflare Pages**: subir el proyecto a GitHub y conectarlo. No hace falta ningún paso de compilación: son archivos estáticos.

En el celular, abrir la página y elegir **"Agregar a pantalla de inicio"** para tenerla como una app.

### Para tener en cuenta
- Si el proyecto gratuito de Supabase pasa **7 días sin uso**, se pausa (se reactiva desde el panel). Con uso diario esto no pasa.
- Una vez por semana conviene descargar una **copia de seguridad** desde *Ajustes*.

## Cómo está armado
- HTML, CSS y JavaScript sin compilación (`index.html`, `css/`, `js/`). Cada pantalla está en `js/views/`.
- `js/db.js` usa Supabase si está configurado y, si no, el almacenamiento del navegador (modo demo).
- `supabase/schema.sql` crea las tablas, los índices y las reglas de seguridad.
- La marca (toldo y "fassa.") está dibujada en SVG en `js/ui.js`. Los colores están en las variables `--brand`, `--cream` y `--black` de `css/styles.css`.
