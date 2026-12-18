"use strict";

const config = require("./config");
const { openDatabase } = require("./db");
const { createHttpServer } = require("./app");

const db = openDatabase(config.DB_PATH);
const server = createHttpServer({ db, config });

server.listen(config.PORT, config.HOST, () => {
  console.log(
    `AtoZ TukGo server running at http://${config.HOST}:${config.PORT} (LOCATION_MAX_AGE_SECONDS=${config.LOCATION_MAX_AGE_SECONDS})`
  );
});

process.on("SIGINT", () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
});
