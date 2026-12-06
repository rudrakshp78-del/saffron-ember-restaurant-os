import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const REQUIRED_TABLES = [
  'restaurants',
  'restaurant_settings',
  'users',
  'user_roles',
  'restaurant_tables',
  'table_sessions',
  'categories',
  'menu_items',
  'menu_customizations',
  'ingredients',
  'recipes',
  'inventory_transactions',
  'orders',
  'order_items',
  'kitchen_stations',
  'kitchen_tasks',
  'order_status_history',
  'invoices',
  'invoice_items',
  'payments',
  'notifications',
  'audit_logs',
];

const FORBIDDEN_GATEWAY_TERMS = ['razorpay', 'stripe', 'paypal', 'cashfree', 'paytm_gateway'];

const schemaSql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/001_schema.sql'), 'utf8');
const rpcSql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/002_rpc_functions.sql'), 'utf8');
const rlsSql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/003_rls_and_storage.sql'), 'utf8');
const pureVegSql = fs.readFileSync(path.join(rootDir, 'supabase/migrations/004_pure_veg_menu.sql'), 'utf8');
const seedSql = fs.readFileSync(path.join(rootDir, 'supabase/seed.sql'), 'utf8');

const errors = [];

for (const tbl of REQUIRED_TABLES) {
  const createRe = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`, 'i');
  if (!createRe.test(schemaSql)) {
    errors.push(`Missing table definition in 001_schema.sql: public.${tbl}`);
  }
  const rlsRe = new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`, 'i');
  if (!rlsRe.test(rlsSql)) {
    errors.push(`RLS not enabled in 003_rls_and_storage.sql for: public.${tbl}`);
  }
}

const combinedSql = `${schemaSql}\n${rpcSql}\n${rlsSql}\n${pureVegSql}\n${seedSql}`.toLowerCase();
for (const term of FORBIDDEN_GATEWAY_TERMS) {
  if (combinedSql.includes(term)) {
    errors.push(`Forbidden payment gateway term found in SQL: ${term}`);
  }
}

if (seedSql.includes("'non_veg'") || seedSql.includes("'egg'")) {
  errors.push("Seed SQL must remain 100% pure veg ('veg' only)");
}

if (!rpcSql.includes('send_order_to_kitchen_atomic')) {
  errors.push('Missing RPC send_order_to_kitchen_atomic');
}
if (!rpcSql.includes('record_payment_atomic')) {
  errors.push('Missing RPC record_payment_atomic');
}

if (errors.length > 0) {
  console.error('SQL Verification Failed:\n' + errors.map((e) => ` - ${e}`).join('\n'));
  process.exit(1);
}

console.log(`SQL Verification Passed: ${REQUIRED_TABLES.length} tables, RLS policies, atomic RPCs, and zero gateway tables.`);
