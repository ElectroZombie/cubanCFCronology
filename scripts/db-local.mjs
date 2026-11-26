import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * db-local.mjs — Utilidades para pruebas contra PostgreSQL local.
 *
 * Ejecuta consultas SQL mediante el CLI de `psql` pasando el SQL por stdin
 * (no requiere el paquete `pg`, que no está disponible sin conexión a red).
 *
 * Cada llamada es un proceso psql independiente. Para probar RLS (Row Level
 * Security), use las funciones *_AsUser que envuelven el SQL en una
 * transacción con SET ROLE authenticated + SET app.current_user_id
 * (sustituto de auth.uid() de Supabase).
 *
 * Para pruebas como usuario anónimo, use execSqlAnon.
 *
 * Requiere que PostgreSQL esté corriendo localmente (ver scripts/db-start.mjs).
 *
 * Variables de entorno:
 *   PG_HOST     — socket directory o host (default: /tmp/opencode/pg_socket)
 *   PG_PORT     — puerto (default: 5433)
 *   PG_USER     — usuario (default: postgres)
 *   PG_DATABASE — base de datos (default: cubancf_test)
 */

const PG_HOST = process.env.PG_HOST ?? '/tmp/opencode/pg_socket';
const PG_PORT = process.env.PG_PORT ?? '5433';
const PG_USER = process.env.PG_USER ?? 'postgres';
const PG_DATABASE = process.env.PG_DATABASE ?? 'cubancf_test';

function psqlArgs() {
  return ['-h', PG_HOST, '-p', PG_PORT, '-U', PG_USER, '-d', PG_DATABASE];
}

/**
 * Ejecuta SQL como usuario anónimo (rol 'anon', sin app.current_user_id).
 * Las políticas RLS de 'anon' se aplican (solo is_published = true).
 */
export function execSqlAnon(sql) {
  const wrapped = `
BEGIN;
SET ROLE anon;
${sql.trim().replace(/;+$/, '')};
COMMIT;
`;
  return execSqlRaw(wrapped);
}

/**
 * Ejecuta SQL sin establecer rol ni usuario (conexión directa como postgres).
 * Las RLS no se aplican a superusuarios.
 */
export function execSqlRaw(sql) {
  return execSync(
    'psql ' + psqlArgs().join(' ') + ' -v ON_ERROR_STOP=1 -t -A',
    {
      input: sql,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    },
  ).trim();
}

/**
 * Ejecuta SQL como un usuario autenticado específico (para pruebas RLS).
 * Envuelve en BEGIN; SET ROLE authenticated; SET app.current_user_id = ...;
 * <sql>; COMMIT;
 */
export function execSqlAsUser(userId, sql) {
  const wrapped = `
BEGIN;
SET ROLE authenticated;
SET app.current_user_id = '${userId}';
${sql.trim().replace(/;+$/, '')};
COMMIT;
`;
  return execSqlRaw(wrapped);
}

/**
 * Ejecuta una sentencia SQL y devuelve filas como array de objetos (anon).
 */
export function queryRowsAnon(sql) {
  const wrapped = `
BEGIN;
SET ROLE anon;
select json_build_object(
  'row', to_jsonb(t)
) from (${sql.trim().replace(/;+$/, '')}) as t;
COMMIT;
`;
  const output = execSqlRaw(wrapped);
  if (!output) return [];
  return output
    .split('\n')
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => {
      const parsed = JSON.parse(line);
      return parsed.row;
    });
}

/**
 * Ejecuta una sentencia SQL y devuelve filas como array de objetos.
 */
export function queryRows(sql) {
  return execSqlRawWrapper(sql, false);
}

/**
 * Ejecuta una consulta SQL como un usuario autenticado y devuelve filas.
 */
export function queryRowsAsUser(userId, sql) {
  const wrapped = `
BEGIN;
SET ROLE authenticated;
SET app.current_user_id = '${userId}';
select json_build_object(
  'row', to_jsonb(t)
) from (${sql.trim().replace(/;+$/, '')}) as t;
COMMIT;
`;
  const output = execSqlRaw(wrapped);
  if (!output) return [];
  return output
    .split('\n')
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => {
      const parsed = JSON.parse(line);
      return parsed.row;
    });
}

/**
 * Helper interno: ejecuta SQL envuelto en un SELECT JSON y devuelve filas.
 */
function execSqlRawWrapper(sql, asUser, userId) {
  const setUser = asUser
    ? `SET ROLE authenticated;\nSET app.current_user_id = '${userId}';\n`
    : '';
  const wrapped = `
BEGIN;
${setUser}select json_build_object(
  'row', to_jsonb(t)
) from (${sql.trim().replace(/;+$/, '')}) as t;
COMMIT;
`;
  const output = execSqlRaw(wrapped);
  if (!output) return [];
  return output
    .split('\n')
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => {
      const parsed = JSON.parse(line);
      return parsed.row;
    });
}

/**
 * Ejecuta una sentencia SQL y devuelve la primera celda de la primera fila.
 */
export function queryScalar(sql) {
  const rows = queryRows(sql);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Ejecuta una sentencia SQL con RETURNING (INSERT/UPDATE/DELETE) y devuelve
 * las filas como array de objetos.
 */
export function execSqlReturning(sql) {
  const output = execSqlRaw(sql);
  if (!output) return [];
  return output.split('\n').map((line) => {
    const parts = line.split('|');
    if (parts.length === 1) return { id: parts[0] };
    return Object.fromEntries(
      parts.map((p, i) => [`col${i}`, p]),
    );
  });
}

/**
 * Ejecuta una sentencia SQL con RETURNING como un usuario autenticado.
 */
export function execSqlReturningAsUser(userId, sql) {
  const cleanSql = sql.trim().replace(/;+$/, '');
  const wrapped = `
BEGIN;
SET ROLE authenticated;
SET app.current_user_id = '${userId}';
WITH dml AS (${cleanSql})
select json_build_object('row', to_jsonb(t)) from dml t;
COMMIT;
`;
  const output = execSqlRaw(wrapped);
  if (!output) return [];
  return output
    .split('\n')
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => {
      const parsed = JSON.parse(line);
      return parsed.row;
    });
}

/**
 * Ejecuta un archivo SQL completo contra la base de datos.
 * No falla si objetos ya existen (tolerante a re-ejecución).
 */
export function runSqlFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`SQL file not found: ${filePath}`);
  }
  try {
    execSync(
      'psql ' + psqlArgs().join(' ') + ' -v ON_ERROR_STOP=1 -f ' + JSON.stringify(filePath),
      { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
    );
  } catch (e) {
    const msg = e.message ?? String(e);
    const expected = /already exists/.test(msg);
    if (!expected) throw e;
  }
}

export { PG_HOST, PG_PORT, PG_USER, PG_DATABASE };