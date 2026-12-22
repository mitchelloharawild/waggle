/**
 * A throwaway migrated database for one test file. Import this before any
 * module that uses @/lib/db. SQLite by default; set TEST_POSTGRES_URL to run
 * the same tests on Postgres, where each file gets its own database.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { Client } from "pg";
import { afterAll } from "vitest";

const migrations = (dir: string) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .map((name) => fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8"));

const base = process.env.TEST_POSTGRES_URL;
const name = `beekeep_test_${randomUUID().replaceAll("-", "")}`;

if (base) {
  const admin = new Client({ connectionString: base });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(base);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  for (const sql of migrations("prisma/migrations")) await client.query(sql);
  await client.end();
} else {
  const file = path.join(os.tmpdir(), `${name}.db`);
  process.env.DATABASE_URL = `file:${file}`;
  const db = new Database(file);
  for (const sql of migrations("prisma/sqlite/migrations")) db.exec(sql);
  db.close();
}
process.env.DATABASE_PROVIDER = "";

export const { prisma } = await import("@/lib/db");

afterAll(async () => {
  await prisma.$disconnect();
  if (base) {
    const admin = new Client({ connectionString: base });
    await admin.connect();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  } else {
    for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(path.join(os.tmpdir(), `${name}.db${suffix}`), { force: true });
  }
});
