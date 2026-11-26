import { execSync } from 'node:child_process';
import { createServer } from 'node:http';

/**
 * supabase-mock.mjs — Mock de la API REST de Supabase para desarrollo local.
 *
 * Sirve los endpoints /rest/v1/{table} traduciendo consultas a SQL contra
 * PostgreSQL local. Permite ejecutar `astro dev` sin Docker ni Supabase remoto.
 *
 * Endpoints soportados (solo lectura, como usa createPublicSupabaseClient):
 *   GET /rest/v1/{table}?select=...&eq=col=val&order=col.asc&limit=N
 *
 * Variables de entorno:
 *   PG_HOST     — socket directory (default: /tmp/opencode/pg_socket)
 *   PG_PORT     — puerto PostgreSQL (default: 5433)
 *   PG_USER     — usuario (default: postgres)
 *   PG_DATABASE — base de datos (default: cubancf_test)
 *   MOCK_PORT   — puerto del servidor mock (default: 54321)
 *   MOCK_USER_ID — app.current_user_id para pruebas RLS (default: lector/anón)
 */

const PG_HOST = process.env.PG_HOST ?? '/tmp/opencode/pg_socket';
const PG_PORT = process.env.PG_PORT ?? '5433';
const PG_USER = process.env.PG_USER ?? 'postgres';
const PG_DATABASE = process.env.PG_DATABASE ?? 'cubancf_test';
const MOCK_PORT = parseInt(process.env.MOCK_PORT ?? '54321', 10);
const MOCK_USER_ID = process.env.MOCK_USER_ID ?? '';

// Tablas permitidas (prevención de inyección SQL por nombre de tabla)
const ALLOWED_TABLES = [
  'authors',
  'works',
  'genres',
  'editorials',
  'roles',
  'users',
  'author_works',
  'editorial_work',
];

/**
 * Escapa un valor para usarlo como literal SQL entre comillas simples.
 */
function sqlLiteral(value) {
  const s = String(value).replace(/'/g, "''");
  return `'${s}'`;
}

/**
 * Ejecuta una consulta SQL contra PostgreSQL local y devuelve filas como array.
 * Usa psql vía stdin (no requiere paquete `pg`).
 */
function querySql(sql) {
  const wrapped = `
select json_agg(to_jsonb(t)) as rows
from (${sql.trim().replace(/;+$/, '')}) as t;
`;
  const output = execSync(
    `psql -h ${PG_HOST} -p ${PG_PORT} -U ${PG_USER} -d ${PG_DATABASE} -v ON_ERROR_STOP=1 -t -A`,
    { input: wrapped, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  ).trim();

  if (!output || output === 'null') return [];
  return JSON.parse(output);
}

/**
 * Ejecuta SQL como un usuario específico (para RLS).
 */
function querySqlAsUser(userId, sql) {
  const wrapped = `
BEGIN;
SET ROLE authenticated;
SET app.current_user_id = '${userId}';
select json_agg(to_jsonb(t)) as rows
from (${sql.trim().replace(/;+$/, '')}) as t;
COMMIT;
`;
  const output = execSync(
    `psql -h ${PG_HOST} -p ${PG_PORT} -U ${PG_USER} -d ${PG_DATABASE} -v ON_ERROR_STOP=1 -t -A`,
    { input: wrapped, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  ).trim();

  if (!output || output === 'null') return [];
  return JSON.parse(output);
}

/**
 * Parsea la query string de una URL en un objeto con arrays para valores repetidos.
 */
function parseQuery(url) {
  const [, queryString = ''] = url.split('?');
  const params = {};
  for (const pair of queryString.split('&')) {
    if (!pair) continue;
    const idx = pair.indexOf('=');
    const key = idx >= 0 ? pair.slice(0, idx) : pair;
    const value = idx >= 0 ? decodeURIComponent(pair.slice(idx + 1)) : '';
    if (!params[key]) params[key] = [];
    params[key].push(value);
  }
  return params;
}

/**
 * Construye una cláusula WHERE a partir de parámetros eq repetidos.
 * Ejemplo: eq=is_published=true&eq=slug=xxx → WHERE is_published = true AND slug = 'xxx'
 */
function buildWhere(eqParams) {
  if (!eqParams || eqParams.length === 0) return '';
  const conditions = eqParams.map((eq) => {
    const idx = eq.indexOf('=');
    const col = eq.slice(0, idx);
    const val = eq.slice(idx + 1);
    if (val === 'true' || val === 'false') return `${col} = ${val}`;
    return `${col} = ${sqlLiteral(val)}`;
  });
  return 'WHERE ' + conditions.join(' AND ');
}

/**
 * Construye una cláusula ORDER BY a partir de parámetros order repetidos.
 * Ejemplo: order=year.asc&order=title.desc → ORDER BY year ASC, title DESC
 */
function buildOrder(orderParams) {
  if (!orderParams || orderParams.length === 0) return '';
  const orders = orderParams.map((o) => {
    const [col, dir = 'asc'] = o.split('.');
    return `${col} ${dir.toUpperCase()}`;
  });
  return 'ORDER BY ' + orders.join(', ');
}

/**
 * Manejador de peticiones HTTP.
 */
const server = createServer((req, res) => {
  const url = req.url || '/';

  // Solo soportar /rest/v1/{table}
  const match = url.match(/^\/rest\/v1\/([a-z_]+)(\?.*)?$/);
  if (!match) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Not found', status: 404 } }));
    return;
  }

  const table = match[1];
  const params = parseQuery(url);

  // Validar tabla permitida (prevención de inyección SQL por nombre de tabla)
  if (!ALLOWED_TABLES.includes(table)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Invalid table', status: 400 } }));
    return;
  }

  // Construir SELECT
  const select = params.select && params.select[0] ? params.select[0] : '*';
  const limit = params.limit && params.limit[0] ? parseInt(params.limit[0], 10) : null;
  const eq = params.eq || [];
  const order = params.order || [];

  // Determinar usuario para RLS (header X-User-Id o variable de entorno)
  const userId = req.headers['x-user-id'] || MOCK_USER_ID || '';

  try {
    let sql = `SELECT ${select} FROM public.${table}`;
    const where = buildWhere(eq);
    const orderBy = buildOrder(order);
    if (where) sql += ` ${where}`;
    if (orderBy) sql += ` ${orderBy}`;
    if (limit) sql += ` LIMIT ${limit}`;
    sql += ';';

    const rows = userId ? querySqlAsUser(userId, sql) : querySql(sql);

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Content-Range': `*/${rows.length}`,
    });
    // PostgREST devuelve las filas como array JSON plano (el cliente supabase-js
    // lo envuelve en {data, error}). No envolver aquí.
    res.end(JSON.stringify(rows));
  } catch (err) {
    console.error(`[supabase-mock] Error querying ${table}:`, err.message);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({ error: { message: err.message, status: 500 } }),
    );
  }
});

server.listen(MOCK_PORT, () => {
  console.log(`[supabase-mock] Listening on http://localhost:${MOCK_PORT}`);
  console.log(`[supabase-mock] PostgreSQL: ${PG_HOST}:${PG_PORT}/${PG_DATABASE}`);
  console.log(`[supabase-mock] Tables: ${ALLOWED_TABLES.join(', ')}`);
});

export { server, MOCK_PORT };