export class HttpError extends Error {
  constructor(statusCode, message, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [key, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) {
      res.setHeader(key, value);
    }
  }
  res.end(JSON.stringify(payload));
}

export function sendError(res, statusCode, message, code = 'ERROR', details = null, extraHeaders = {}) {
  const body = {
    error: message,
    code,
  };
  if (details && typeof details === 'object') {
    Object.assign(body, details);
  }
  sendJson(res, statusCode, body, extraHeaders);
}

export function parseCookies(req) {
  const header = req.headers?.cookie;
  const cookies = Object.create(null);
  if (!header || typeof header !== 'string') return cookies;

  const pairs = header.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    const rawVal = pair.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function isHttpsRequest(req) {
  const proto = req.headers?.['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  if (req.socket?.encrypted) {
    return true;
  }
  return process.env.VERCEL === '1';
}

export function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || '/'}`);
  if (typeof options.maxAge === 'number') {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }
  if (options.httpOnly !== false) {
    parts.push('HttpOnly');
  }
  parts.push(`SameSite=${options.sameSite || 'Lax'}`);
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function appendSetCookie(res, cookieString) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieString);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieString]);
  } else {
    res.setHeader('Set-Cookie', [existing, cookieString]);
  }
}

export function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function normalizeHostList(headerVal) {
  if (!headerVal || typeof headerVal !== 'string') return [];
  return headerVal
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function checkOriginAllowed(req) {
  const origin = req.headers?.origin;
  const referer = req.headers?.referer;
  const allowedHosts = new Set([
    ...normalizeHostList(req.headers?.['x-forwarded-host']),
    ...normalizeHostList(req.headers?.host),
  ]);

  if (allowedHosts.size === 0) {
    return true;
  }

  if (origin && origin !== 'null') {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return allowedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  return true;
}

export async function readJsonBody(req, maxBytes = 100 * 1024) {
  const contentType = req.headers?.['content-type'] || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
  }

  const contentLengthHeader = req.headers?.['content-length'];
  if (contentLengthHeader !== undefined) {
    const contentLength = Number.parseInt(String(contentLengthHeader), 10);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new HttpError(
        413,
        `Request payload too large. Maximum allowed size is ${Math.floor(maxBytes / 1024)} KB.`,
        'PAYLOAD_TOO_LARGE'
      );
    }
  }

  // Handle pre-parsed body (e.g., Vercel serverless runtime or test mock)
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        throw new HttpError(413, 'Request payload exceeds maximum allowed size.', 'PAYLOAD_TOO_LARGE');
      }
      try {
        return JSON.parse(req.body);
      } catch {
        throw new HttpError(400, 'Malformed JSON request body.', 'INVALID_JSON');
      }
    }
    if (Buffer.isBuffer(req.body)) {
      if (req.body.byteLength > maxBytes) {
        throw new HttpError(413, 'Request payload exceeds maximum allowed size.', 'PAYLOAD_TOO_LARGE');
      }
      try {
        return JSON.parse(req.body.toString('utf8'));
      } catch {
        throw new HttpError(400, 'Malformed JSON request body.', 'INVALID_JSON');
      }
    }
    if (req.body && typeof req.body === 'object') {
      const serializedBytes = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (serializedBytes > maxBytes) {
        throw new HttpError(413, 'Request payload exceeds maximum allowed size.', 'PAYLOAD_TOO_LARGE');
      }
      return req.body;
    }
    throw new HttpError(400, 'Invalid JSON request body.', 'INVALID_JSON');
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        settled = true;
        req.destroy();
        reject(
          new HttpError(
            413,
            `Request payload too large. Maximum allowed size is ${Math.floor(maxBytes / 1024)} KB.`,
            'PAYLOAD_TOO_LARGE'
          )
        );
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        reject(new HttpError(400, 'Request body cannot be empty.', 'EMPTY_BODY'));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Malformed JSON request body.', 'INVALID_JSON'));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(new HttpError(400, `Failed to read request body: ${err.message}`, 'BODY_READ_ERROR'));
    });
  });
}
