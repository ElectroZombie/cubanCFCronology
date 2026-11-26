# Pruebas con PostgreSQL Local

Esta guía explica cómo ejecutar CubanCFCronology con una base de datos PostgreSQL local,
sin Docker ni conexión a Supabase remoto. No requiere el proyecto de Supabase.

## Requisitos

- PostgreSQL 18+ instalado localmente (`psql`, `postgres`, `pg_ctl`, `initdb`)
- Node.js >= 22
- `vitest` (ya instalado como devDependency)

## Comandos

### 1. Iniciar PostgreSQL local

```bash
npm run db:start:local
```

Crea (si no existe) un clúster en `/tmp/opencode/cubancf-pgdata`, escucha en el puerto
`5433` con socket en `/tmp/opencode/pg_socket` y usa la base `cubancf_test`.

### 2. Reset completo (migración + seed)

```bash
npm run db:reset:local
```

Esto recrea la base de datos, aplica `supabase/migrations/20261025000000_init.local.sql`
y carga ambos seeds:

| Seed                                  | Autores | Obras |
| ------------------------------------- | ------- | ----- |
| `supabase/seed/korad-chronology.json` | 52      | 143   |
| `supabase/seed/extra-20.json`         | 20      | 20    |

Las inserciones usan `ON CONFLICT DO NOTHING`, así que el seed extra **nunca sobrescribe**
el de Korad.

### 3. Servir la API REST (mock de Supabase)

```bash
npm run mock:supabase
```

Levanta un mock de PostgREST en `http://localhost:54321` que traduce las consultas de
`supabase-js` a SQL contra el PostgreSQL local. Es de **solo lectura** y soporta:

- `GET /rest/v1/{tabla}`
- `select` (`*` o lista de columnas)
- `eq` repetido (`?eq=is_published=true&eq=slug=…`)
- `order` repetido (`?order=year.asc`)
- `limit`
- RLS: cabecera `X-User-Id` (o `MOCK_USER_ID`) para ejecutar como `authenticated`.

No soporta escrituras ni embeds (`select=...,tabla(...)`). Si una página necesita otra
forma de consulta, amplía `scripts/supabase-mock.mjs` antes de continuar.

`.env.local` (ignorado por git) apunta `PUBLIC_SUPABASE_URL` al mock:

```dotenv
PUBLIC_SUPABASE_URL=http://localhost:54321
```

### 4. Arrancar el sitio

```bash
npm run dev
```

Abre **<http://localhost:4321>**. Astro puede enlazar solo IPv6 en este entorno: si
`127.0.0.1:4321` da «connection refused», usa `localhost`.

### 5. Pruebas de integración

```bash
npm run test:db
```

Ejecuta 16 pruebas contra PostgreSQL real (esquema, RLS anónimo/lector/autor/admin,
integridad de semillas). Los datos de prueba (`*-rls`) se eliminan en `afterAll`, de modo
que `/obras` y `/cronologia` siguen renderizando tras `npm test`.

### 6. Todas las pruebas

```bash
npm test
```

Resultado esperado: **66 tests pasando** (50 unit + 16 integración).

### 7. Detener PostgreSQL

```bash
npm run db:stop:local
```

## Problemas conocidos

- **`pg` no está disponible**: la caché de npm local está corrupta. Todo el SQL local pasa
  por el CLI `psql` mediante `child_process`.
- **`pg_net` no existe en PostgreSQL local**: la migración del deploy hook
  (`20261115000000_deploy_hook.sql`) se omite localmente y se aplica solo en remoto.
- **`wrangler`/Cloudflare**: `npm run build` requiere red para el adaptador; usa
  `npm run dev:local` para desarrollo.
