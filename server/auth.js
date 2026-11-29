import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  HttpError,
  appendSetCookie,
  isHttpsRequest,
  parseCookies,
  serializeCookie,
} from './http.js';

const DEFAULT_USERS_PATH = path.resolve(process.cwd(), '.data', 'users.json');
let fileWriteQueue = Promise.resolve();

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLength), 'base64');
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyAccessCode(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

export function signSessionToken(user, secret, ttlSeconds = 7 * 24 * 60 * 60) {
  if (!secret) {
    throw new HttpError(
      503,
      'Authentication secret is not configured on the server. Set AUTH_SECRET in your environment variables.',
      'AUTH_NOT_CONFIGURED'
    );
  }
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    authMethod: user.authMethod || 'password',
    iat: now,
    exp: now + ttlSeconds,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest();
  const sigB64 = toBase64Url(signature);
  return `${payloadB64}.${sigB64}`;
}

export function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0 || dotIndex === token.length - 1) return null;

  const payloadB64 = token.slice(0, dotIndex);
  const sigB64 = token.slice(dotIndex + 1);
  if (!payloadB64 || !sigB64 || sigB64.includes('.')) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest();
    const providedSig = fromBase64Url(sigB64);

    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8'));
    if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number') {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) {
      return null;
    }

    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      name: typeof payload.name === 'string' ? payload.name : 'User',
      authMethod: typeof payload.authMethod === 'string' ? payload.authMethod : 'session',
    };
  } catch {
    return null;
  }
}

export function getAuthenticatedUser(req, config) {
  if (!config?.auth?.secret) return null;
  const cookies = parseCookies(req);
  const token = cookies[config.auth.cookieName];
  return verifySessionToken(token, config.auth.secret);
}

export function setSessionCookie(req, res, user, config) {
  const token = signSessionToken(user, config.auth.secret, config.auth.sessionTtlSeconds);
  const cookie = serializeCookie(config.auth.cookieName, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: config.auth.sessionTtlSeconds,
    secure: isHttpsRequest(req),
  });
  appendSetCookie(res, cookie);
}

export function clearSessionCookie(req, res, config) {
  const cookie = serializeCookie(config.auth.cookieName, '', {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
    secure: isHttpsRequest(req),
  });
  appendSetCookie(res, cookie);
}

async function readUsersFile(usersFilePath = DEFAULT_USERS_PATH) {
  try {
    const raw = await fs.readFile(usersFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

async function writeUsersFile(users, usersFilePath = DEFAULT_USERS_PATH) {
  const dir = path.dirname(usersFilePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.writeFile(usersFilePath, JSON.stringify(users, null, 2), { mode: 0o600 });
}

function enqueueFileTask(task) {
  const next = fileWriteQueue.then(task, task);
  fileWriteQueue = next.catch(() => {});
  return next;
}

export async function createLocalUser({ email, name, password }, usersFilePath = DEFAULT_USERS_PATH) {
  return enqueueFileTask(async () => {
    const users = await readUsersFile(usersFilePath);
    const existing = users.find((u) => u.email === email);
    if (existing) {
      throw new HttpError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
    }

    const userRecord = {
      id: `usr_${crypto.randomBytes(12).toString('hex')}`,
      email,
      name,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    users.push(userRecord);
    await writeUsersFile(users, usersFilePath);

    return {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      authMethod: 'password',
    };
  });
}

export async function authenticatePasswordUser(
  { email, password },
  config,
  usersFilePath = DEFAULT_USERS_PATH
) {
  // Check env-configured users first (works on Vercel serverless too)
  const envUser = config.auth.envUsers.find((u) => u.email === email);
  if (envUser) {
    const ok = verifyPassword(password, envUser.passwordHash);
    if (!ok) {
      throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }
    return {
      id: envUser.id,
      email: envUser.email,
      name: envUser.name,
      authMethod: 'password',
    };
  }

  if (!config.auth.allowLocalFileUsers) {
    throw new HttpError(
      400,
      'Email/password accounts require local storage or AUTH_USERS. Please sign in using the Workspace Access Code.',
      'PASSWORD_AUTH_UNAVAILABLE'
    );
  }

  const users = await readUsersFile(usersFilePath);
  const found = users.find((u) => u.email === email);
  if (!found || !verifyPassword(password, found.passwordHash)) {
    throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  return {
    id: found.id,
    email: found.email,
    name: found.name,
    authMethod: 'password',
  };
}

export function authenticateAccessCodeUser({ email, name, accessCode }, config) {
  if (!config.auth.accessCode) {
    throw new HttpError(
      400,
      'Workspace access code authentication is not enabled on this server.',
      'ACCESS_CODE_DISABLED'
    );
  }
  if (!verifyAccessCode(accessCode, config.auth.accessCode)) {
    throw new HttpError(401, 'Invalid workspace access code.', 'INVALID_ACCESS_CODE');
  }

  const idHash = crypto
    .createHash('sha256')
    .update(`access:${email}`)
    .digest('hex')
    .slice(0, 16);

  return {
    id: `ws_${idHash}`,
    email,
    name,
    authMethod: 'access_code',
  };
}
