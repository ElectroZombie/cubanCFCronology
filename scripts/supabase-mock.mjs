import { execSync } from 'node:child_process';
import { createServer } from 'node:http';

/**
 * supabase-mock.mjs — Mock de la API REST de Supabase para desarrollo local.
 *
 * Sirve los endpoints /rest/v1/{table} traduciendo consultas PostgREST a SQL
 * contra PostgreSQL local. Permite ejecutar `astro dev` sin Docker ni Supabase
 * remoto.
 *
 * Formato de consulta soportado (el que genera supabase-js):
 *   GET /rest/v1/works?select=*&is_published=eq.true&order=year.asc&limit=10
 *   GET /rest/v1/works?id=in.(uuid1,uuid2)
 *
 * Operadores: eq, neq, gt, gte, lt, lte, is, in, like, ilike.
 * Solo lectura: no hay POST/PATCH/DELETE ni selects embebidos.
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

// Parámetros que no son filtros de columna
const RESERVED_PARAMS = new Set(['select', 'order', 'limit', 'offset']);

const COLUMN_RE = /^[a-z_][a-z0-9_]*$/;

/**
 * Convierte un valor PostgREST en un literal SQL.
 */
function sqlValue(raw) {
  const value = raw.trim();
  if (value === 'null') return 'NULL';
  if (value === 'true' || value === 'false') return value.toUpperCase();
  if (/^-?\d+(\.\d+)?$/.test(value)) return value;
  // PostgREST entrecomilla los valores con caracteres reservados: "a,b"
  const unquoted =
    value.startsWith('"') && value.endsWith('"')
      ? value.slice(1, -1).replace(/\\"/g, '"')
      : value;
  return `'${unquoted.replace(/'/g, "''")}'`;
}

/**
 * Divide una lista `in.(a,b,c)` respetando comillas dobles anidadas.
 */
function splitList(body) {
  const items = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (char === '"' && body[i - 1] !== '\\') {
      quoted = !quoted;
      current += char;
    } else if (char === ',' && !quoted) {
      items.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current !== '') items.push(current);
  return items;
}

/**
 * Traduce un filtro PostgREST (`op.valor`) a una condición SQL.
 */
function toCondition(column, operator, raw) {
  if (!COLUMN_RE.test(column)) {
    throw new Error(`Invalid column: ${column}`);
  }

  switch (operator) {
    case 'eq':
      return `${column} = ${sqlValue(raw)}`;
    case 'neq':
      return `${column} <> ${sqlValue(raw)}`;
    case 'gt':
      return `${column} > ${sqlValue(raw)}`;
    case 'gte':
      return `${column} >= ${sqlValue(raw)}`;
    case 'lt':
      return `${column} < ${sqlValue(raw)}`;
    case 'lte':
      return `${column} <= ${sqlValue(raw)}`;
    case 'is': {
      const value = raw.toLowerCase();
      if (value === 'null') return `${column} IS NULL`;
      if (value === 'true') return `${column} IS TRUE`;
      if (value === 'false') return `${column} IS FALSE`;
      throw new Error(`Unsupported is filter: ${raw}`);
    }
    case 'in': {
      const body = raw.replace(/^\(/, '').replace(/\)$/, '');
      if (body.trim() === '') return 'FALSE';
      const items = splitList(body).map(sqlValue);
      return `${column} IN (${items.join(', ')})`;
    }
    case 'like':
      return `${column} LIKE ${sqlValue(raw.replaceAll('*', '%'))}`;
    case 'ilike':
      return `${column} ILIKE ${sqlValue(raw.replaceAll('*', '%'))}`;
    default:
      throw new Error(`Unsupported operator: ${operator}`);
  }
}

/**
 * Parsea la query string en un objeto con arrays para valores repetidos.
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
 * Construye la lista de columnas del SELECT y rechaza embeds.
 */
function buildSelect(rawSelect) {
  if (!rawSelect || rawSelect === '*') return '*';
  if (/[()]/.test(rawSelect)) {
    throw new Error('Embedded selects are not supported by the mock');
  }
  const columns = rawSelect.split(',').map((column) => column.trim());
  for (const column of columns) {
    const name = column.includes(':') ? column.split(':').pop() : column;
    if (!COLUMN_RE.test(name)) {
      throw new Error(`Invalid select column: ${column}`);
    }
  }
  return columns.join(', ');
}

/**
 * Construye la cláusula WHERE a partir de los filtros PostgREST.
 * Ejemplo: is_published=eq.true&id=in.(a,b) → WHERE is_published = TRUE AND id IN ('a','b')
 */
function buildWhere(params) {
  const conditions = [];
  for (const [key, values] of Object.entries(params)) {
    if (RESERVED_PARAMS.has(key)) continue;
    for (const raw of values) {
      const idx = raw.indexOf('.');
      if (idx <= 0) {
        throw new Error(`Unsupported filter: ${key}=${raw}`);
      }
      conditions.push(toCondition(key, raw.slice(0, idx), raw.slice(idx + 1)));
    }
  }
  return conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
}

/**
 * Construye la cláusula ORDER BY. Acepta parámetros repetidos y listas por comas.
 * Ejemplo: order=year.asc&order=title.desc → ORDER BY year ASC, title DESC
 */
function buildOrder(orderParams) {
  const orders = [];
  for (const raw of orderParams) {
    for (const item of raw.split(',')) {
      const [column, direction = 'asc'] = item.split('.');
      if (!COLUMN_RE.test(column)) {
        throw new Error(`Invalid order column: ${column}`);
      }
      orders.push(
        `${column} ${direction.toLowerCase() === 'desc' ? 'DESC' : 'ASC'}`,
      );
    }
  }
  return orders.length > 0 ? `ORDER BY ${orders.join(', ')}` : '';
}

/**
 * Ejecuta una consulta SQL contra PostgreSQL local y devuelve las filas.
 * Usa psql vía stdin (no requiere el paquete `pg`).
 */
function querySql(sql, userId = '') {
  const statements = [`select json_agg(to_jsonb(t)) as rows from (${sql}) as t;`];
  let wrapped = statements.join('\n');

  if (userId) {
    const safeUser = userId.replace(/'/g, "''");
    wrapped = `BEGIN;\nSET ROLE authenticated;\nSET app.current_user_id = '${safeUser}';\n${wrapped}\nCOMMIT;`;
  }

  const output = execSync(
    `psql -h ${PG_HOST} -p ${PG_PORT} -U ${PG_USER} -d ${PG_DATABASE} -v ON_ERROR_STOP=1 -t -A`,
    { input: wrapped, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  ).trim();

  if (!output || output === 'null') return [];
  return JSON.parse(output);
}

/**
 * Manejador de peticiones HTTP (solo lectura).
 */
const server = createServer((req, res) => {
  const url = req.url || '/';

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({ error: { message: 'Read-only mock', status: 405 } }),
    );
    return;
  }

  const match = url.match(/^\/rest\/v1\/([a-z_]+)(\?.*)?$/);
  if (!match) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Not found', status: 404 } }));
    return;
  }

  const table = match[1];
  const params = parseQuery(url);

  if (!ALLOWED_TABLES.includes(table)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Invalid table', status: 400 } }));
    return;
  }

  const userId = req.headers['x-user-id'] || MOCK_USER_ID || '';

  try {
    const select = buildSelect(params.select?.[0]);
    const where = buildWhere(params);
    const orderBy = buildOrder(params.order ?? []);
    const limit = params.limit?.[0] ? parseInt(params.limit[0], 10) : null;
    const offset = params.offset?.[0] ? parseInt(params.offset[0], 10) : null;

    let sql = `select ${select} from public.${table}`;
    if (where) sql += ` ${where}`;
    if (orderBy) sql += ` ${orderBy}`;
    if (limit !== null && Number.isFinite(limit)) sql += ` limit ${limit}`;
    if (offset !== null && Number.isFinite(offset)) {
      sql += ` offset ${offset}`;
    }

    const rows = querySql(sql, String(userId));

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Content-Range': `*/${rows.length}`,
    });
    // PostgREST devuelve las filas como array JSON plano (supabase-js lo
    // envuelve en {data, error}). No envolver aquí.
    res.end(JSON.stringify(rows));
  } catch (err) {
    console.error(`[supabase-mock] Error querying ${table}:`, err.message);
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: err.message, status: 400 } }));
  }
});

server.listen(MOCK_PORT, () => {
  console.log(`[supabase-mock] Listening on http://localhost:${MOCK_PORT}`);
  console.log(`[supabase-mock] PostgreSQL: ${PG_HOST}:${PG_PORT}/${PG_DATABASE}`);
  console.log(`[supabase-mock] Tables: ${ALLOWED_TABLES.join(', ')}`);
});

export { server, MOCK_PORT };
