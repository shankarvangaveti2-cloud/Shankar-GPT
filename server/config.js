import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

let envLoaded = false;

export function loadEnvOnce() {
  if (!envLoaded) {
    dotenv.config();
    envLoaded = true;
  }
}

const PLACEHOLDER_VALUES = new Set([
  'your_own_openai_api_key',
  'your_own_gemini_api_key',
  'your_supported_openai_model',
  'replace_with_64_char_random_hex_secret',
  'replace_with_your_workspace_access_code',
  'sk-your-key-here',
  'changeme',
]);

export function isConfiguredSecret(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) return false;
  if (/^(your_|replace_with_|example_|placeholder)/i.test(trimmed)) return false;
  return true;
}

function getOrCreateLocalDevSecret() {
  const dataDir = path.resolve(process.cwd(), '.data');
  const secretPath = path.join(dataDir, '.dev-secret');

  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, `${generated}\n`, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

function parseAuthUsersEnv(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') return [];
  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((u) => u && typeof u.email === 'string' && typeof u.passwordHash === 'string')
      .map((u) => ({
        id: u.id || `env_${crypto.createHash('sha256').update(u.email.trim().toLowerCase()).digest('hex').slice(0, 16)}`,
        email: u.email.trim().toLowerCase(),
        name: typeof u.name === 'string' && u.name.trim() ? u.name.trim() : u.email.split('@')[0],
        passwordHash: u.passwordHash,
      }));
  } catch {
    return [];
  }
}

export function getServerConfig(envOverrides = null) {
  if (!envOverrides) {
    loadEnvOnce();
  }
  const env = envOverrides || process.env;

  const isVercel = env.VERCEL === '1' || env.VERCEL === 'true';
  const isProduction = isVercel || env.NODE_ENV === 'production';
  const allowLocalFileUsers = !isVercel && env.DISABLE_LOCAL_ACCOUNTS !== 'true';

  const openaiApiKey = isConfiguredSecret(env.OPENAI_API_KEY) ? env.OPENAI_API_KEY.trim() : null;
  const openaiModel = isConfiguredSecret(env.OPENAI_MODEL) ? env.OPENAI_MODEL.trim() : 'gpt-4o-mini';

  const geminiApiKey = isConfiguredSecret(env.GEMINI_API_KEY) ? env.GEMINI_API_KEY.trim() : null;
  const geminiModel = isConfiguredSecret(env.GEMINI_MODEL) ? env.GEMINI_MODEL.trim() : 'gemini-2.5-flash';

  let authSecret = null;
  let authSecretSource = 'missing';
  if (isConfiguredSecret(env.AUTH_SECRET) && env.AUTH_SECRET.trim().length >= 16) {
    authSecret = env.AUTH_SECRET.trim();
    authSecretSource = 'env';
  } else if (!isProduction) {
    authSecret = getOrCreateLocalDevSecret();
    authSecretSource = 'local-dev-file';
  }

  const accessCode = isConfiguredSecret(env.APP_ACCESS_CODE) ? env.APP_ACCESS_CODE.trim() : null;
  const envUsers = parseAuthUsersEnv(env.AUTH_USERS);

  const missingAuthEnv = [];
  if (!authSecret) missingAuthEnv.push('AUTH_SECRET');
  if (isVercel && !accessCode && envUsers.length === 0) {
    missingAuthEnv.push('APP_ACCESS_CODE');
  }

  const authConfigured = Boolean(
    authSecret && (accessCode || envUsers.length > 0 || allowLocalFileUsers)
  );

  const rateLimitMax = Number.parseInt(env.RATE_LIMIT_MAX_REQUESTS || '25', 10);
  const rateLimitWindowMs = Number.parseInt(env.RATE_LIMIT_WINDOW_MS || '60000', 10);

  return {
    isVercel,
    isProduction,
    openai: {
      configured: Boolean(openaiApiKey),
      apiKey: openaiApiKey,
      model: openaiModel,
      baseURL: env.OPENAI_BASE_URL || undefined,
    },
    gemini: {
      configured: Boolean(geminiApiKey),
      apiKey: geminiApiKey,
      model: geminiModel,
      baseURL: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
    },
    auth: {
      configured: authConfigured,
      secret: authSecret,
      secretSource: authSecretSource,
      accessCode,
      envUsers,
      allowLocalFileUsers,
      missingEnvVars: missingAuthEnv,
      cookieName: 'shankargpt_session',
      sessionTtlSeconds: 7 * 24 * 60 * 60,
    },
    rateLimit: {
      maxRequests: Number.isFinite(rateLimitMax) && rateLimitMax > 0 ? rateLimitMax : 25,
      windowMs: Number.isFinite(rateLimitWindowMs) && rateLimitWindowMs >= 1000 ? rateLimitWindowMs : 60_000,
      upstashUrl: isConfiguredSecret(env.UPSTASH_REDIS_REST_URL) ? env.UPSTASH_REDIS_REST_URL.trim() : null,
      upstashToken: isConfiguredSecret(env.UPSTASH_REDIS_REST_TOKEN) ? env.UPSTASH_REDIS_REST_TOKEN.trim() : null,
    },
  };
}

export function getPublicStatus(config = getServerConfig()) {
  return {
    status: 'ok',
    app: 'SHANKARGPT',
    tagline: 'Think clearly. Build anything.',
    providers: {
      openai: {
        configured: config.openai.configured,
        model: config.openai.model,
      },
      gemini: {
        configured: config.gemini.configured,
        model: config.gemini.model,
      },
    },
    auth: {
      configured: config.auth.configured,
      supportsAccessCode: Boolean(config.auth.accessCode),
      supportsLocalAccounts: config.auth.allowLocalFileUsers,
      supportsEnvUsers: config.auth.envUsers.length > 0,
      missingEnvVars: config.auth.missingEnvVars,
    },
  };
}
