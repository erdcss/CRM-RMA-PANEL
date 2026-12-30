import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import * as schema from "@shared/schema";
import { applySessionSafety } from "./db-session";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const LOCAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff',
  app_access TEXT NOT NULL DEFAULT 'business',
  is_active INTEGER NOT NULL DEFAULT 1,
  company_name TEXT,
  phone TEXT,
  first_name TEXT,
  last_name TEXT,
  email TEXT,
  company_category TEXT,
  tax_number TEXT,
  tax_office TEXT,
  tax_verified INTEGER NOT NULL DEFAULT 0,
  application_status TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  b2b_auth_version INTEGER NOT NULL DEFAULT 0,
  approved_at TIMESTAMP,
  credentials_sent_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT DEFAULT 'Bilinmeyen',
  phone TEXT DEFAULT '-',
  email TEXT,
  address TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS tickets (
  id SERIAL PRIMARY KEY,
  receipt_number TEXT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  created_by_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  name TEXT DEFAULT 'Bilinmeyen',
  serial_number TEXT,
  brand TEXT DEFAULT 'Bilinmeyen',
  model TEXT,
  category TEXT DEFAULT 'servis',
  status TEXT NOT NULL DEFAULT 'beklemede',
  description TEXT,
  quantity INTEGER DEFAULT 1,
  image_url TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS status_history (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
`;

const AUTH_FOUNDATION_SQL = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'staff';
ALTER TABLE users ADD COLUMN IF NOT EXISTS app_access TEXT NOT NULL DEFAULT 'business';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_category TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tax_number TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tax_office TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tax_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS application_status TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS b2b_auth_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS credentials_sent_at TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS users_b2b_tax_number_unique
  ON users (tax_number)
  WHERE tax_number IS NOT NULL;
UPDATE users SET role = 'system', app_access = 'none' WHERE username = 'system';
UPDATE users SET role = 'super_admin', app_access = 'business' WHERE username = 'admin';
UPDATE users
SET application_status = CASE WHEN is_active = 1 THEN 'approved' ELSE 'pending' END
WHERE role = 'b2b_customer' AND application_status IS NULL;
`;

const PHASE1_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS warehouses (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  address TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  invoice_number TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  invoice_date TIMESTAMP NOT NULL DEFAULT NOW(),
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS fault_reason TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS warehouse_id INTEGER;
ALTER TABLE products ADD COLUMN IF NOT EXISTS supplier_id INTEGER;
ALTER TABLE products ADD COLUMN IF NOT EXISTS invoice_id INTEGER;
ALTER TABLE products ADD COLUMN IF NOT EXISTS location TEXT DEFAULT 'rma_depo';
CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  from_warehouse_id INTEGER,
  to_warehouse_id INTEGER,
  movement_type TEXT NOT NULL,
  notes TEXT,
  created_by_id INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
INSERT INTO warehouses (name, code)
SELECT 'RMA Deposu', 'rma'
WHERE NOT EXISTS (SELECT 1 FROM warehouses WHERE code = 'rma');
INSERT INTO warehouses (name, code)
SELECT 'Satılabilir Stok', 'satilabilir'
WHERE NOT EXISTS (SELECT 1 FROM warehouses WHERE code = 'satilabilir');
INSERT INTO warehouses (name, code)
SELECT 'Hurda', 'hurda'
WHERE NOT EXISTS (SELECT 1 FROM warehouses WHERE code = 'hurda');
`;

async function createDatabase() {
  if (process.env.DATABASE_URL) {
    const pg = (await import("pg")).default;
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const databaseUrl = process.env.DATABASE_URL;
    const requiresTls = databaseUrl.includes(".render.com") || databaseUrl.includes("sslmode=require");
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      ...(requiresTls ? { ssl: { rejectUnauthorized: false } } : {}),
      // onConnect @types/pg'de henüz tanımlı değil.
      ...({ onConnect: applySessionSafety } as object),
    });
    const db = drizzle({ client: pool, schema });
    return { db, pool };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const dataDir = path.resolve(__dirname, "..", "data", "pglite");
  fs.mkdirSync(dataDir, { recursive: true });
  const client = await PGlite.create(dataDir);
  await client.exec(LOCAL_SCHEMA_SQL);
  await client.exec(`ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;`);
  await client.exec(AUTH_FOUNDATION_SQL);
  await client.exec(PHASE1_SCHEMA_SQL);
  const db = drizzle({ client, schema });
  console.log(`Using local PGlite database at ${dataDir}`);
  return { db, pool: undefined };
}

const { db, pool } = await createDatabase();

if (pool) {
  // Render/Postgres can start as a completely empty database. Bootstrap the
  // base tables before applying ALTER statements and phase migrations.
  await pool.query(LOCAL_SCHEMA_SQL);
  await pool.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT`);
  await pool.query(AUTH_FOUNDATION_SQL);
  await pool.query(PHASE1_SCHEMA_SQL);
}

export { db, pool };
