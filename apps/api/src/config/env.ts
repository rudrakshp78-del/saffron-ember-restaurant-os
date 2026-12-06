import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env.local') });

export interface AppConfig {
  port: number;
  nodeEnv: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  sessionHmacSecret: string;
  corsAllowedOrigins: string[];
  defaultRestaurantSlug: string;
  aiGatewayApiKey: string;
  aiGatewayModel: string;
  vercelOidcToken: string;
  geminiApiKey: string;
  openaiApiKey: string;
}

export function loadConfig(): AppConfig {
  const allowedRaw = process.env.CORS_ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173';
  return {
    port: Number(process.env.PORT || 4000),
    nodeEnv: process.env.NODE_ENV || 'development',
    supabaseUrl:
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      '',
    supabaseAnonKey:
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      '',
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    sessionHmacSecret: process.env.SESSION_HMAC_SECRET || '',
    corsAllowedOrigins: allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    defaultRestaurantSlug: process.env.DEFAULT_RESTAURANT_SLUG || 'saffron-ember',
    aiGatewayApiKey: process.env.AI_GATEWAY_API_KEY || '',
    aiGatewayModel: process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash',
    vercelOidcToken: process.env.VERCEL_OIDC_TOKEN || '',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
  };
}
