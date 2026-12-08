import { createDb } from "./client.js";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required");
  }
  const { pool, close } = createDb({ connectionString: url, max: 1 });
  try {
    const exists = await pool.query(
      `select to_regclass('drizzle.__drizzle_migrations') is not null as present`,
    );
    if (!exists.rows[0]?.present) {
      console.log("No migrations table yet (database not migrated)");
      return;
    }
    const rows = await pool.query(
      `select id, hash, created_at from drizzle.__drizzle_migrations order by created_at asc`,
    );
    console.log(`Applied migrations: ${rows.rowCount}`);
    for (const row of rows.rows) {
      console.log(`- ${row.id} ${row.hash} ${row.created_at}`);
    }
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
