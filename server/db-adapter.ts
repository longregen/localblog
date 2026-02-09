import type { Database, BindValue } from "jsr:@db/sqlite@0.11";
import type { DB } from '../shared/types.ts';

export function createSyncDbAdapter(db: Database): DB {
  return {
    prepare(sql: string) {
      return {
        async get<R>(params: BindValue[] = []): Promise<R | undefined> {
          const stmt = db.prepare(sql);
          const rows = stmt.all(...(params as BindValue[])) as R[];
          stmt.finalize();
          return rows[0];
        },
        async all<R>(params: BindValue[] = []): Promise<R[]> {
          const stmt = db.prepare(sql);
          const rows = stmt.all(...(params as BindValue[])) as R[];
          stmt.finalize();
          return rows;
        },
      };
    },
  };
}
