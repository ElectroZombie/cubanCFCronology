import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const PG_HOST = '/tmp/opencode/pg_socket';
const PG_PORT = '5433';
const PG_USER = 'postgres';
const PG_DATABASE = 'cubancf_test';

function psqlArgs(database = 'postgres') {
  return ['-h', PG_HOST, '-p', PG_PORT, '-U', PG_USER, '-d', database];
}

function psql(sql, database = 'postgres') {
  return execSync(
    `psql ${psqlArgs(database).join(' ')} -v ON_ERROR_STOP=1 -c ${JSON.stringify(sql)}`,
    { encoding: 'utf8', stdio: 'pipe' },
  );
}

console.log('Resetting local test database...');

// Drop and recreate database
try {
  psql(`DROP DATABASE IF EXISTS ${PG_DATABASE};`);
  console.log(`Dropped database ${PG_DATABASE}`);
} catch (e) {
  console.warn('Could not drop database (may have active connections):', e.message);
}

psql(`CREATE DATABASE ${PG_DATABASE};`);
console.log(`Created database ${PG_DATABASE}`);

// Apply local migration
console.log('Applying migration 20261025000000_init.local.sql...');
execSync(
  `psql ${psqlArgs(PG_DATABASE).join(' ')} -v ON_ERROR_STOP=1 -f supabase/migrations/20261025000000_init.local.sql`,
  { encoding: 'utf8', stdio: 'inherit' },
);

// Apply author detail migration (birthplace/deathdate)
console.log('Applying migration 20261126000000_author_details.sql...');
execSync(
  `psql ${psqlArgs(PG_DATABASE).join(' ')} -v ON_ERROR_STOP=1 -f supabase/migrations/20261126000000_author_details.sql`,
  { encoding: 'utf8', stdio: 'inherit' },
);

// Apply deploy hook migration (pg_net is a Supabase extension, not available
// in local PostgreSQL — skipped locally, applied remotely via supabase db push)
console.log('Applying migration 20261115000000_deploy_hook.sql (pg_net skipped locally)...');
try {
  execSync(
    `psql ${psqlArgs(PG_DATABASE).join(' ')} -v ON_ERROR_STOP=1 -f supabase/migrations/20261115000000_deploy_hook.sql`,
    { encoding: 'utf8', stdio: 'inherit' },
  );
} catch (e) {
  console.warn('  pg_net extension not available locally — deploy hook schema skipped.');
  console.warn('  This is expected for local PostgreSQL; applied remotely via supabase db push.');
}

// Seed data using seed-local.mjs (reads korad-chronology.json and inserts via psql)
console.log('Seeding local database with test data...');
execSync('node scripts/seed-local.mjs', { encoding: 'utf8', stdio: 'inherit' });

console.log('Database reset complete.');