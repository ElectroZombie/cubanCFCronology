import { execSync } from 'node:child_process';

const PGDATA = '/tmp/opencode/cubancf-pgdata';
const PG_PORT = '5433';
const SOCKET_DIR = '/tmp/opencode/pg_socket';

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

if (!isRunning()) {
  console.log('PostgreSQL is not running.');
  process.exit(0);
}

console.log('Stopping PostgreSQL...');
execSync(`pg_ctl -D ${PGDATA} stop -m fast`, { stdio: 'inherit' });
console.log('PostgreSQL stopped.');