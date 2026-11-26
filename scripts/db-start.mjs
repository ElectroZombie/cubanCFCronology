import { execSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';

const PGDATA = '/tmp/opencode/cubancf-pgdata';
const PGLOG = '/tmp/opencode/cubancf-pg.log';
const SOCKET_DIR = '/tmp/opencode/pg_socket';
const PG_PORT = '5433';

function isRunning() {
  try {
    execSync(`pg_isready -p ${PG_PORT} -h ${SOCKET_DIR}`, {
      stdio: 'pipe',
    });
    return true;
  } catch {
    return false;
  }
}

if (isRunning()) {
  console.log(`PostgreSQL already running on port ${PG_PORT} (${SOCKET_DIR})`);
  process.exit(0);
}

// Ensure socket directory exists
if (!existsSync(SOCKET_DIR)) {
  mkdirSync(SOCKET_DIR, { recursive: true });
}

// Initialize data directory if needed
if (!existsSync(`${PGDATA}/PG_VERSION`)) {
  console.log('Initializing PostgreSQL data directory...');
  execSync(`initdb -D ${PGDATA} -U postgres -E UTF8 --auth=trust`, {
    stdio: 'inherit',
  });
}

// Start PostgreSQL
console.log(`Starting PostgreSQL on port ${PG_PORT}...`);
execSync(
  `pg_ctl -D ${PGDATA} -l ${PGLOG} -o "-p ${PG_PORT} -c unix_socket_directories='${SOCKET_DIR}'" start`,
  { stdio: 'inherit' },
);

// Wait for readiness
for (let i = 0; i < 30; i++) {
  try {
    execSync(`pg_isready -p ${PG_PORT} -h ${SOCKET_DIR}`, { stdio: 'pipe' });
    console.log(`PostgreSQL ready on port ${PG_PORT}`);
    process.exit(0);
  } catch {
    // wait
  }
  // small sleep
  const start = Date.now();
  while (Date.now() - start < 500) {}
}

console.error('PostgreSQL failed to start. Check log:', PGLOG);
process.exit(1);