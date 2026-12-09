import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type NodeSqliteD1Handle = {
  db: D1Database;
  close: () => void;
};

export function createNodeSqliteD1(
  dbPath: string,
  migrationsDir: string,
): NodeSqliteD1Handle {
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec("PRAGMA busy_timeout = 5000;");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const applied = sqlite
      .prepare("SELECT name FROM _schema_migrations WHERE name = ?")
      .get(file);
    if (applied) continue;
    const sql = readFileSync(join(migrationsDir, file), "utf8");
    sqlite.exec(sql);
    sqlite
      .prepare("INSERT INTO _schema_migrations (name) VALUES (?)")
      .run(file);
  }

  const normalize = (bound: unknown[]) =>
    bound.map((value) =>
      value === undefined ? null : (value as string | number | Uint8Array | null),
    );

  const makeStatement = (sql: string, bound: unknown[] = []) => {
    const normalized = normalize(bound);
    const statement = {
      __sql: sql,
      __bound: normalized,
      bind: (...params: unknown[]) => makeStatement(sql, params),
      first: async <T = Record<string, unknown>>(col?: string): Promise<T | null> => {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...(normalized as never[])) as
          | Record<string, unknown>
          | undefined;
        if (!row) return null;
        if (col) return (row[col] as T) ?? null;
        return row as T;
      },
      all: async <T = Record<string, unknown>>(): Promise<D1Result<T>> => {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...(normalized as never[])) as T[];
        return {
          results,
          success: true,
          meta: {} as D1Result<T>["meta"],
        };
      },
      run: async (): Promise<D1Result<unknown>> => {
        const stmt = sqlite.prepare(sql);
        stmt.run(...(normalized as never[]));
        return {
          results: [],
          success: true,
          meta: {} as D1Result<unknown>["meta"],
        };
      },
      raw: async () => [],
    };
    return statement;
  };

  const d1 = {
    prepare: (sql: string) => makeStatement(sql) as unknown as D1PreparedStatement,
    batch: async <T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> => {
      const results: D1Result<T>[] = [];
      sqlite.exec("BEGIN;");
      try {
        for (const stmt of statements) {
          const inner = stmt as unknown as {
            __sql: string;
            __bound: unknown[];
          };
          const prepared = sqlite.prepare(inner.__sql);
          if (/^\s*select\b/i.test(inner.__sql)) {
            const rows = prepared.all(...(inner.__bound as never[])) as T[];
            results.push({ results: rows, success: true, meta: {} as D1Result<T>["meta"] });
          } else {
            prepared.run(...(inner.__bound as never[]));
            results.push({ results: [], success: true, meta: {} as D1Result<T>["meta"] });
          }
        }
        sqlite.exec("COMMIT;");
      } catch (error) {
        sqlite.exec("ROLLBACK;");
        throw error;
      }
      return results;
    },
    exec: async (sql: string) => {
      sqlite.exec(sql);
      return { count: 0, duration: 0 };
    },
    dump: async () => new ArrayBuffer(0),
    withSession: () => {
      throw new Error("D1 sessions are not supported on Node SQLite adapter");
    },
  } as unknown as D1Database;

  return {
    db: d1,
    close: () => sqlite.close(),
  };
}
