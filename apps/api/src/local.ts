import app from './server.js';
import { loadConfig } from './config/env.js';

const config = loadConfig();
app.listen(config.port, () => {
  console.log(`[restaurant-api] listening on http://localhost:${config.port}`);
});
