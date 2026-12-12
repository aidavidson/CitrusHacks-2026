import { createClient } from "@libsql/client";
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const hash = (value) => createHash("sha256").update(value).digest("hex");

function localKey(dataDir) {
  const keyPath = path.join(dataDir, "token.key");
  try {
    writeFileSync(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  chmodSync(keyPath, 0o600);
  return readFileSync(keyPath);
}

// Remote (Turso) when databaseUrl is set, otherwise a private file in dataDir.
export function createStore({ dataDir, databaseUrl, databaseAuthToken, tokenKey }) {
  let client;
  let key = tokenKey;
  if (databaseUrl) {
    client = createClient({ url: databaseUrl, authToken: databaseAuthToken });
  } else {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    chmodSync(dataDir, 0o700);
    key ??= localKey(dataDir);
    const dbPath = path.join(dataDir, "sortify.sqlite");
    client = createClient({ url: pathToFileURL(dbPath).href });
  }
  if (key?.length !== 32) throw new Error("Invalid token encryption key.");
  const ready = (async () => {
    if (!databaseUrl) {
      await client.execute("PRAGMA journal_mode = WAL");
      chmodSync(path.join(dataDir, "sortify.sqlite"), 0o600);
    }
    await client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS listens (
        user_id TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
        timestamp TEXT NOT NULL, PRIMARY KEY (user_id, id)
      );
      CREATE INDEX IF NOT EXISTS listens_by_user ON listens(user_id, timestamp);
    `);
  })();
  async function run(sql, ...args) {
    await ready;
    return client.execute({ sql, args });
  }
  function encrypt(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([
      cipher.update(JSON.stringify(value)),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  }
  function decrypt(value) {
    const bytes = Buffer.from(value, "base64");
    const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]),
    );
  }
  return {
    async getSession(id) {
      const { rows } = await run(
        "SELECT payload, expires FROM sessions WHERE id = ?",
        hash(id),
      );
      const row = rows[0];
      if (!row || Number(row.expires) <= Date.now()) return null;
      return decrypt(row.payload);
    },
    async putSession(id, session) {
      await run(
        "INSERT OR REPLACE INTO sessions VALUES (?, ?, ?)",
        hash(id),
        encrypt(session),
        session.expires,
      );
    },
    async deleteSession(id) {
      await run("DELETE FROM sessions WHERE id = ?", hash(id));
    },
    async prune() {
      await run("DELETE FROM sessions WHERE expires <= ?", Date.now());
    },
    async addListen(userId, listen) {
      await run(
        "INSERT OR IGNORE INTO listens VALUES (?, ?, ?, ?)",
        userId,
        listen.id,
        JSON.stringify(listen),
        listen.timestamp,
      );
      const { rows } = await run(
        "SELECT payload FROM listens WHERE user_id = ? AND id = ?",
        userId,
        listen.id,
      );
      return JSON.parse(rows[0].payload);
    },
    async getListens(userId) {
      const { rows } = await run(
        "SELECT payload FROM listens WHERE user_id = ? ORDER BY timestamp, id",
        userId,
      );
      return rows.map((row) => JSON.parse(row.payload));
    },
    async close() {
      await ready.catch(() => {});
      client.close();
    },
  };
}
