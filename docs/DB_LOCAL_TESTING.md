# Pruebas con PostgreSQL Local

Esta guía explica cómo ejecutar CubanCFCronology con una base de datos PostgreSQL local,
sin Docker ni conexión a Supabase remoto.

## Requisitos

- PostgreSQL 18+ instalado localmente (`psql`, `postgres`, `pg_ctl`, `initdb`)
- Node.js >= 22
- `vitest` (ya instalado como devDependency)

## Comandos

### 1. Iniciar PostgreSQL local

```bash
npm run db:start:local
```

### 2. Reset completo (migración + seed)

```bash
npm run db:reset:local
```

Esto recrea la base de datos, aplica migraciones y semea 143 obras, 52 autores, 34 editoriales.

### 3. Ejecutar pruebas de integración

```bash
npm run test:db
```

Ejecuta 16 pruebas contra PostgreSQL real (RLS, schema, integridad de datos).

### 4. Todas las pruebas

```bash
npm test
```

Resultado esperado: **66 tests pasando** (50 unit + 16 integración).

### 5. Detener PostgreSQL

```bash
npm run db:stop:local