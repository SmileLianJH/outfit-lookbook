import { getDatabase } from "@netlify/database";
import type { SQLParamType } from "waddler";
import { retryDatabaseOperation } from "../../src/server/database-retry";

export const db = getDatabase();

// 数据库连接偶发中断时自动重试；SQL 或业务校验错误会直接抛给调用方。
export function retrySql<T = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: SQLParamType[]
) {
  return retryDatabaseOperation<T[]>(() =>
    Promise.resolve(db.sql<T>(strings, ...values)),
  );
}

export const retryDb = { sql: retrySql };
