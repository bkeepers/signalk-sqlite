import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Delta, hasValues } from '@signalk/server-api';

export default function createStore(prefix: string, filename = 'history.sqlite') {
  const database = createDatabase(join(prefix, filename));
  const ensureContext = database.prepare(`INSERT OR IGNORE INTO contexts (name) VALUES (?);`);
  const getContextId = database.prepare(`SELECT id FROM contexts WHERE name = ? LIMIT 1;`);
  const ensurePath = database.prepare(`INSERT OR IGNORE INTO paths (name) VALUES (?);`);
  const getPathId = database.prepare(`SELECT id FROM paths WHERE name = ? LIMIT 1;`);
  const ensureSource = database.prepare(`INSERT OR IGNORE INTO sources (name) VALUES (?);`);
  const getSourceId = database.prepare(`SELECT id FROM sources WHERE name = ? LIMIT 1;`);

  return {
    onDelta(delta: Delta) {
      const insert = database.prepare(`
        INSERT INTO updates ("timestamp", "context", "path", "value", "source")
        VALUES(:timestamp, :context, :path, :value, :source)
      `);

      // Batch writes for this delta in a single transaction for performance and atomicity
      database.exec('BEGIN IMMEDIATE;');
      try {
        let contextId: number | null = null;

        if (delta.context) {
          ensureContext.run(delta.context);
          contextId = getContextId.get(delta.context)?.id as number ?? null;
        }

        delta.updates.forEach(update => {
          if (hasValues(update)) {
            const timestamp = update.timestamp ? new Date(update.timestamp).valueOf() : Date.now();
            let sourceId: number | null = null;

            if (update.$source) {
              ensureSource.run(update.$source);
              sourceId = getSourceId.get(update.$source)?.id as number ?? null;
            }

            update.values.forEach(({ path, value }) => {
              ensurePath.run(path);
              const pathId = getPathId.get(path)!.id as number;

              insert.run({
                timestamp,
                context: contextId,
                path: pathId,
                value: JSON.stringify(value),
                source: sourceId
              });
            });
          }
        });
        database.exec('COMMIT;');
      } catch (err) {
        database.exec('ROLLBACK;');
        throw err;
      }
    }
  }
}

export function createDatabase(filename: string) {
  const database = new DatabaseSync(filename);

  database.exec(`
    -- PRAGMAs for improved concurrency and foreign-key enforcement
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    -- Lookup table for contexts (vessels)
    CREATE TABLE IF NOT EXISTS contexts (
      "id" INTEGER PRIMARY KEY,
      "name" TEXT UNIQUE NOT NULL
    ) STRICT;

    -- Lookup table for paths
    CREATE TABLE IF NOT EXISTS paths (
      "id" INTEGER PRIMARY KEY,
      "name" TEXT UNIQUE NOT NULL
    ) STRICT;

    -- Lookup table for sources
    CREATE TABLE IF NOT EXISTS sources (
      "id" INTEGER PRIMARY KEY,
      "name" TEXT UNIQUE NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS updates (
      "id" INTEGER PRIMARY KEY,
      "timestamp" INTEGER NOT NULL,
      "context" INTEGER,
      "path" TEXT NOT NULL,
      "value" TEXT,
      "source" INTEGER,
      FOREIGN KEY("context") REFERENCES contexts(id),
      FOREIGN KEY("path") REFERENCES paths(id),
      FOREIGN KEY("source") REFERENCES sources(id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS updates_timestamp_idx ON updates (timestamp);
  `);

  return database;
}
