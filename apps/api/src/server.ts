import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { SupabaseRepository } from './repositories/supabaseRepository.js';

const config = loadConfig();
const missingEnvVars: string[] = [];

if (!config.supabaseUrl) missingEnvVars.push('SUPABASE_URL');
if (!config.supabaseServiceRoleKey) missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');
if (config.nodeEnv === 'production' && !config.sessionHmacSecret) {
  missingEnvVars.push('SESSION_HMAC_SECRET');
}

const repository =
  config.supabaseUrl && config.supabaseServiceRoleKey && !(config.nodeEnv === 'production' && !config.sessionHmacSecret)
    ? new SupabaseRepository(config.supabaseUrl, config.supabaseServiceRoleKey)
    : null;

const app = createApp({ config, repository, missingEnvVars });

export default app;
