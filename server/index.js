"use strict";

const config = require("./config");
const { openDatabase, ADMIN_EMAIL, ADMIN_PASSWORD_HASH } = require("./db");
const { createApp, createHttpServer } = require("./app");
const {
  assertSupportedDbDriver,
  createPostgresPool,
  initPostgresSchema,
} = require("./repos");

async function startServer() {
  const driver = assertSupportedDbDriver(config.DB_DRIVER);

  if (driver === "sqlite") {
    const db = openDatabase(config.DB_PATH);
    const server = createHttpServer({ db, config });

    server.listen(config.PORT, config.HOST, () => {
      console.log(
        `AtoZ TukGo server running at http://${config.HOST}:${config.PORT} (DB_DRIVER=sqlite, LOCATION_MAX_AGE_SECONDS=${config.LOCATION_MAX_AGE_SECONDS})`
      );
    });

    process.on("SIGINT", () => {
      server.close(() => {
        db.close();
        process.exit(0);
      });
    });
    return;
  }

  const pgPool = createPostgresPool(config);
  await initPostgresSchema(pgPool, {
    adminEmail: ADMIN_EMAIL,
    adminPasswordHash: ADMIN_PASSWORD_HASH,
  });

  const handler = createApp({ pgPool, config });
  const server = require("node:http").createServer(handler);

  server.listen(config.PORT, config.HOST, () => {
    console.log(
      `AtoZ TukGo server running at http://${config.HOST}:${config.PORT} (DB_DRIVER=postgres, LOCATION_MAX_AGE_SECONDS=${config.LOCATION_MAX_AGE_SECONDS})`
    );
  });

  process.on("SIGINT", () => {
    server.close(async () => {
      await pgPool.end().catch(() => {});
      process.exit(0);
    });
  });
}

startServer().catch((err) => {
  console.error("Failed to start AtoZ TukGo server:", err.message);
  process.exit(1);
});
