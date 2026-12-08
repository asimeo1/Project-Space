import { applyMigrations } from "./migrate.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

applyMigrations(url)
  .then(() => {
    console.log("Migrations applied successfully");
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
