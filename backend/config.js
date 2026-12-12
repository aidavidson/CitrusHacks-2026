import path from "node:path";

export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  const origin = new URL(env.APP_ORIGIN || `http://127.0.0.1:${port}`);
  const deployed = origin.protocol === "https:";
  if (
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    (!deployed &&
      (origin.protocol !== "http:" ||
        origin.hostname !== "127.0.0.1" ||
        Number(origin.port || 80) !== port))
  ) {
    throw new Error(
      "APP_ORIGIN must be http://127.0.0.1:PORT locally or an https:// origin when deployed.",
    );
  }
  const clientId = env.SPOTIFY_CLIENT_ID?.trim() || "";
  if (clientId && !/^[a-fA-F0-9]{32}$/.test(clientId)) {
    throw new Error(
      "SPOTIFY_CLIENT_ID must be your 32-character Spotify app ID.",
    );
  }
  const databaseUrl = env.TURSO_DATABASE_URL?.trim() || "";
  if (deployed && !databaseUrl) {
    throw new Error("TURSO_DATABASE_URL is required for an https deployment.");
  }
  let tokenKey;
  if (env.TOKEN_KEY) {
    tokenKey = Buffer.from(env.TOKEN_KEY, "base64");
    if (tokenKey.length !== 32)
      throw new Error("TOKEN_KEY must be 32 random bytes, base64-encoded.");
  } else if (databaseUrl) {
    throw new Error("TOKEN_KEY is required when using TURSO_DATABASE_URL.");
  }
  return {
    port,
    origin: origin.origin,
    deployed,
    clientId,
    redirectUri: `${origin.origin}/auth/callback`,
    dataDir: path.resolve(env.DATA_DIR || ".data"),
    databaseUrl,
    databaseAuthToken: env.TURSO_AUTH_TOKEN?.trim() || undefined,
    tokenKey,
  };
}
