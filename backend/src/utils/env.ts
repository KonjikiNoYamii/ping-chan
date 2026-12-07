import 'dotenv/config';

const config = {
  HOST: process.env.HOST || '0.0.0.0',
  PORT: Number(process.env.PORT) || 3000,
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
  CHECK_TIMEOUT_MS: Number(process.env.CHECK_TIMEOUT_MS) || 5000,
  CHECK_MAX_REDIRECTS: Number(process.env.CHECK_MAX_REDIRECTS) || 5 
}

export default config;

