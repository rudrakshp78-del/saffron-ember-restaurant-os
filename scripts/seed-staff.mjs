/**
 * Helper script to bootstrap initial Staff Auth users (Owner, Manager, Chef)
 * in your Supabase project using the Admin API.
 *
 * Usage:
 *   node scripts/seed-staff.mjs
 *
 * Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env / .env.local
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env.local') });

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const restaurantId = '11111111-1111-4111-8111-111111111111';

if (!url || !serviceKey) {
  console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env or .env.local');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const defaultStaff = [
  {
    email: process.env.SEED_OWNER_EMAIL || 'owner@saffronember.in',
    password: process.env.SEED_OWNER_PASSWORD || 'OwnerPass#2026!',
    fullName: 'Aarav Mehta (Owner)',
    role: 'owner',
  },
  {
    email: process.env.SEED_MANAGER_EMAIL || 'manager@saffronember.in',
    password: process.env.SEED_MANAGER_PASSWORD || 'ManagerPass#2026!',
    fullName: 'Meera Nair (Manager)',
    role: 'manager',
  },
  {
    email: process.env.SEED_CHEF_EMAIL || 'chef@saffronember.in',
    password: process.env.SEED_CHEF_PASSWORD || 'ChefPass#2026!',
    fullName: 'Vikram Singh (Head Chef)',
    role: 'chef',
  },
];

for (const person of defaultStaff) {
  const { data: list } = await supabase.auth.admin.listUsers();
  let user = list?.users?.find((u) => u.email?.toLowerCase() === person.email.toLowerCase());

  if (!user) {
    const { data: created, error } = await supabase.auth.admin.createUser({
      email: person.email,
      password: person.password,
      email_confirm: true,
      user_metadata: { full_name: person.fullName },
    });
    if (error || !created.user) {
      console.error(`Failed creating ${person.email}:`, error?.message);
      continue;
    }
    user = created.user;
    console.log(`Created auth user: ${person.email} (${person.role})`);
  } else {
    console.log(`Auth user already exists: ${person.email}`);
  }

  await supabase.from('users').upsert({
    id: user.id,
    restaurant_id: restaurantId,
    full_name: person.fullName,
    email: person.email,
    is_active: true,
  });

  await supabase.from('user_roles').upsert(
    {
      user_id: user.id,
      restaurant_id: restaurantId,
      role: person.role,
    },
    { onConflict: 'user_id,restaurant_id,role' }
  );
}

console.log('Staff bootstrap completed.');
