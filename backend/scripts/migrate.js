import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

const isFresh = process.argv.includes("--fresh");

async function main() {
  const connection = await mysql.createConnection({
    ssl: process.env.DB_HOST
  ? { minVersion: "TLSv1.2" }
  : undefined,
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "hemo_db",
    allowPublicKeyRetrieval: true,
    multipleStatements: true,
  });

  try {
    if (isFresh) {
      console.log("Resetting database (--fresh): dropping all existing tables...");
      await connection.query("SET FOREIGN_KEY_CHECKS = 0;");
      const [tables] = await connection.query("SHOW TABLES;");
      const dbName = process.env.DB_NAME || "hemo_db";
      const tableKey = `Tables_in_${dbName}`;
      for (const row of tables) {
        const tableName = row[tableKey] || Object.values(row)[0];
        await connection.query(`DROP TABLE IF EXISTS \`${tableName}\`;`);
      }
      await connection.query("SET FOREIGN_KEY_CHECKS = 1;");
      console.log(`Dropped ${tables.length} table(s).`);
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    const [appliedRows] = await connection.query(
      "SELECT filename FROM schema_migrations;"
    );
    const applied = new Set(appliedRows.map((r) => r.filename));

    const files = (await fs.readdir(MIGRATIONS_DIR))
      .filter((f) => f.endsWith(".sql"))
      .sort();

    let count = 0;
    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Skipping already applied: ${file}`);
        continue;
      }

      const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      console.log(`Applying migration: ${file}`);
      await connection.query(sql);
      await connection.execute(
        "INSERT INTO schema_migrations (filename) VALUES (?)",
        [file]
      );
      count++;
      console.log(`Applied: ${file}`);
    }

    console.log(
      count === 0
        ? "All migrations are already up to date."
        : `Successfully applied ${count} migration(s).`
    );
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
