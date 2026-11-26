// Type declarations for scripts/db-local.mjs (local PostgreSQL test helpers).
// This module is plain ESM JavaScript used by the integration tests.

export type DbRow = Record<string, unknown>;

export declare const PG_HOST: string;
export declare const PG_PORT: string;
export declare const PG_USER: string;
export declare const PG_DATABASE: string;

export declare function execSqlAnon(sql: string): string;
export declare function execSqlRaw(sql: string): string;
export declare function execSqlAsUser(userId: string, sql: string): string;
export declare function queryRows(sql: string): DbRow[];
export declare function queryRowsAnon(sql: string): DbRow[];
export declare function queryRowsAsUser(userId: string, sql: string): DbRow[];
export declare function queryScalar(sql: string): DbRow | null;
export declare function execSqlReturning(sql: string): DbRow[];
export declare function execSqlReturningAsUser(userId: string, sql: string): DbRow[];
export declare function setCurrentUser(userId: string): void;
export declare function clearCurrentUser(): void;
export declare function runSqlFile(filePath: string): void;