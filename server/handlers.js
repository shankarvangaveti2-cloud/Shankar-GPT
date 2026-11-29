import {
  authenticateAccessCodeUser,
  authenticatePasswordUser,
  clearSessionCookie,
  createLocalUser,
  getAuthenticatedUser,
  setSessionCookie,
} from './auth.js';
import { getPublicStatus, getServerConfig } from './config.js';
import {
  HttpError,
  checkOriginAllowed,
  getClientIp,
  readJsonBody,
  sendError,
  sendJson,
} from './http.js';
import {
  assertProviderConfigured,
  runGemini,
  runOpenAI,
  sanitizeSecretStrings,
} from './providers.js';
import { buildRateLimitHeaders, consumeRateLimit } from './rateLimit.js';
import {
  MAX_AUTH_BODY_BYTES,
  MAX_CHAT_BODY_BYTES,
  sanitizeDisplayName,
  validateChatPayload,
  validateEmail,
  validatePassword,
} from './validation.js';

function resolveConfig(deps) {
  return typeof deps?.getConfig === 'function' ? deps.getConfig() : getServerConfig();
}

function handleCaughtError(res, err, extraHeaders = {}) {
  if (err instanceof HttpError) {
    sendError(res, err.statusCode, err.message, err.code, err.details, extraHeaders);
    return;
  }
  const safeMessage = sanitizeSecretStrings(err?.message || 'Internal server error.');
  sendError(res, 500, safeMessage, 'INTERNAL_ERROR', null, extraHeaders);
}

export function createHealthHandler(deps = {}) {
  return async function healthHandler(req, res) {
    if (req.method !== 'GET') {
      sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', null, { Allow: 'GET' });
      return;
    }
    const config = resolveConfig(deps);
    sendJson(res, 200, getPublicStatus(config));
  };
}

export function createSessionHandler(deps = {}) {
  return async function sessionHandler(req, res) {
    if (req.method !== 'GET') {
      sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', null, { Allow: 'GET' });
      return;
    }
    const config = resolveConfig(deps);
    const user = getAuthenticatedUser(req, config);
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user,
      status: getPublicStatus(config),
    });
  };
}

export function createLoginHandler(deps = {}) {
  return async function loginHandler(req, res) {
    if (req.method !== 'POST') {
      sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', null, { Allow: 'POST' });
      return;
    }
    if (!checkOriginAllowed(req)) {
      sendError(res, 403, 'Cross-origin request rejected.', 'FORBIDDEN_ORIGIN');
      return;
    }

    const config = resolveConfig(deps);
    if (!config.auth.secret) {
      sendError(
        res,
        503,
        'Server authentication secret is not configured. Set AUTH_SECRET in your environment variables.',
        'AUTH_NOT_CONFIGURED',
        { missingEnvVars: config.auth.missingEnvVars }
      );
      return;
    }

    const ip = getClientIp(req);
    const rateResult = await consumeRateLimit({
      key: `auth_login:ip:${ip}`,
      maxRequests: deps.authMaxRequests ?? 15,
      windowMs: deps.authWindowMs ?? 5 * 60_000,
      store: deps.rateLimitStore,
      upstashUrl: config.rateLimit.upstashUrl,
      upstashToken: config.rateLimit.upstashToken,
    });
    const rlHeaders = buildRateLimitHeaders(rateResult);
    if (!rateResult.allowed) {
      sendError(
        res,
        429,
        `Too many sign-in attempts. Please wait ${rateResult.retryAfterSec} seconds before trying again.`,
        'RATE_LIMITED',
        null,
        rlHeaders
      );
      return;
    }

    try {
      const body = await readJsonBody(req, MAX_AUTH_BODY_BYTES);
      const mode = body?.mode || (body?.accessCode !== undefined ? 'access_code' : 'password');
      const email = validateEmail(body?.email);

      let user;
      if (mode === 'access_code') {
        const accessCode = typeof body?.accessCode === 'string' ? body.accessCode.trim() : '';
        if (!accessCode) {
          throw new HttpError(400, 'Please enter the workspace access code.', 'MISSING_ACCESS_CODE');
        }
        const name = sanitizeDisplayName(body?.name, email);
        user = authenticateAccessCodeUser({ email, name, accessCode }, config);
      } else if (mode === 'password') {
        if (typeof body?.password !== 'string' || !body.password) {
          throw new HttpError(400, 'Please enter your password.', 'MISSING_PASSWORD');
        }
        user = await authenticatePasswordUser(
          { email, password: body.password },
          config,
          deps.usersFilePath
        );
      } else {
        throw new HttpError(400, 'Invalid authentication mode.', 'INVALID_AUTH_MODE');
      }

      setSessionCookie(req, res, user, config);
      sendJson(res, 200, { user }, rlHeaders);
    } catch (err) {
      handleCaughtError(res, err, rlHeaders);
    }
  };
}

export function createRegisterHandler(deps = {}) {
  return async function registerHandler(req, res) {
    if (req.method !== 'POST') {
      sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', null, { Allow: 'POST' });
      return;
    }
    if (!checkOriginAllowed(req)) {
      sendError(res, 403, 'Cross-origin request rejected.', 'FORBIDDEN_ORIGIN');
      return;
    }

    const config = resolveConfig(deps);
    if (!config.auth.secret) {
      sendError(
        res,
        503,
        'Server authentication secret is not configured. Set AUTH_SECRET in your environment variables.',
        'AUTH_NOT_CONFIGURED',
        { missingEnvVars: config.auth.missingEnvVars }
      );
      return;
    }
    if (!config.auth.allowLocalFileUsers) {
      sendError(
        res,
        400,
        'Account registration is disabled in stateless serverless mode. Use the Workspace Access Code to sign in.',
        'REGISTRATION_DISABLED'
      );
      return;
    }

    const ip = getClientIp(req);
    const rateResult = await consumeRateLimit({
      key: `auth_register:ip:${ip}`,
      maxRequests: deps.authMaxRequests ?? 10,
      windowMs: deps.authWindowMs ?? 10 * 60_000,
      store: deps.rateLimitStore,
      upstashUrl: config.rateLimit.upstashUrl,
      upstashToken: config.rateLimit.upstashToken,
    });
    const rlHeaders = buildRateLimitHeaders(rateResult);
    if (!rateResult.allowed) {
      sendError(
        res,
        429,
        `Too many registration attempts. Please wait ${rateResult.retryAfterSec} seconds.`,
        'RATE_LIMITED',
        null,
        rlHeaders
      );
      return;
    }

    try {
      const body = await readJsonBody(req, MAX_AUTH_BODY_BYTES);
      const email = validateEmail(body?.email);
      const password = validatePassword(body?.password);
      const name = sanitizeDisplayName(body?.name, email);

      const user = await createLocalUser({ email, name, password }, deps.usersFilePath);
      setSessionCookie(req, res, user, config);
      sendJson(res, 201, { user }, rlHeaders);
    } catch (err) {
      handleCaughtError(res, err, rlHeaders);
    }
  };
}

export function createLogoutHandler(deps = {}) {
  return async function logoutHandler(req, res) {
    if (req.method !== 'POST') {
      sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', null, { Allow: 'POST' });
      return;
    }
    if (!checkOriginAllowed(req)) {
      sendError(res, 403, 'Cross-origin request rejected.', 'FORBIDDEN_ORIGIN');
      return;
    }
    const config = resolveConfig(deps);
    clearSessionCookie(req, res, config);
    sendJson(res, 200, { ok: true });
  };
}

export function createChatHandler(deps = {}) {
  return async function chatHandler(req, res) {
    if (req.method !== 'POST') {
      sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', null, { Allow: 'POST' });
      return;
    }
    if (!checkOriginAllowed(req)) {
      sendError(res, 403, 'Cross-origin request rejected.', 'FORBIDDEN_ORIGIN');
      return;
    }

    const config = resolveConfig(deps);
    const user = getAuthenticatedUser(req, config);
    if (!user) {
      sendError(
        res,
        401,
        'Authentication required. Please sign in to use SHANKARGPT.',
        'UNAUTHORIZED'
      );
      return;
    }

    const ip = getClientIp(req);
    const userRate = await consumeRateLimit({
      key: `chat:user:${user.id}`,
      maxRequests: config.rateLimit.maxRequests,
      windowMs: config.rateLimit.windowMs,
      store: deps.rateLimitStore,
      upstashUrl: config.rateLimit.upstashUrl,
      upstashToken: config.rateLimit.upstashToken,
    });
    const ipRate = await consumeRateLimit({
      key: `chat:ip:${ip}`,
      maxRequests: config.rateLimit.maxRequests * 2,
      windowMs: config.rateLimit.windowMs,
      store: deps.rateLimitStore,
      upstashUrl: config.rateLimit.upstashUrl,
      upstashToken: config.rateLimit.upstashToken,
    });

    const effectiveRate = !userRate.allowed ? userRate : ipRate;
    const rlHeaders = buildRateLimitHeaders(effectiveRate);

    if (!effectiveRate.allowed) {
      sendError(
        res,
        429,
        `Rate limit exceeded. Please wait ${effectiveRate.retryAfterSec} seconds before sending another message.`,
        'RATE_LIMITED',
        null,
        rlHeaders
      );
      return;
    }

    let validated;
    let providerConfig;
    try {
      const body = await readJsonBody(req, MAX_CHAT_BODY_BYTES);
      validated = validateChatPayload(body);
      providerConfig = assertProviderConfigured(validated.provider, config);
    } catch (err) {
      handleCaughtError(res, err, rlHeaders);
      return;
    }

    const abortController = new AbortController();
    const onRequestAborted = () => {
      abortController.abort();
    };
    req.on?.('close', onRequestAborted);
    req.on?.('aborted', onRequestAborted);

    let streamStarted = false;

    const writeSseEvent = (payload) => {
      if (res.writableEnded || abortController.signal.aborted) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const startSseStream = (meta) => {
      if (streamStarted || res.writableEnded) return;
      streamStarted = true;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
        ...rlHeaders,
      });
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }
      writeSseEvent({ type: 'meta', ...meta });
    };

    try {
      const runner = validated.provider === 'gemini' ? runGemini : runOpenAI;
      const result = await runner({
        providerConfig,
        messages: validated.messages,
        systemPrompt: validated.systemPrompt,
        stream: validated.stream,
        signal: abortController.signal,
        fetchImpl: deps.fetchImpl,
        onMeta: (meta) => {
          if (validated.stream) {
            startSseStream(meta);
          }
        },
        onDelta: (content) => {
          if (validated.stream) {
            writeSseEvent({ type: 'delta', content });
          }
        },
        onDone: (usage) => {
          if (validated.stream && !res.writableEnded) {
            writeSseEvent({ type: 'done', usage: usage || null });
            res.write('data: [DONE]\n\n');
            res.end();
          }
        },
      });

      if (!validated.stream && result && !res.writableEnded) {
        sendJson(res, 200, result, rlHeaders);
      } else if (validated.stream && !res.writableEnded) {
        if (!streamStarted) {
          startSseStream({
            provider: validated.provider,
            model: providerConfig.model,
          });
        }
        if (!res.writableEnded) {
          res.write('data: [DONE]\n\n');
          res.end();
        }
      }
    } catch (err) {
      if (!streamStarted && !res.headersSent) {
        handleCaughtError(res, err, rlHeaders);
      } else if (!res.writableEnded) {
        const safeMsg =
          err instanceof HttpError
            ? err.message
            : sanitizeSecretStrings(err?.message || 'Streaming error occurred.');
        writeSseEvent({ type: 'error', error: safeMsg });
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } finally {
      req.off?.('close', onRequestAborted);
      req.off?.('aborted', onRequestAborted);
    }
  };
}
