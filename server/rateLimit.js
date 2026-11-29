const defaultBuckets = new Map();

function pruneExpired(store, now) {
  if (store.size < 2000) return;
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(key);
    }
  }
}

async function checkUpstashLimit({ key, maxRequests, windowMs, upstashUrl, upstashToken }) {
  const endpoint = `${upstashUrl.replace(/\/$/, '')}/pipeline`;
  const pipeline = [
    ['INCR', key],
    ['PTTL', key],
  ];

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${upstashToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(pipeline),
  });

  if (!response.ok) {
    throw new Error(`Upstash responded with ${response.status}`);
  }

  const results = await response.json();
  const count = Number(results?.[0]?.result ?? 1);
  let ttlMs = Number(results?.[1]?.result ?? -1);

  if (count === 1 || ttlMs < 0) {
    await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([['PEXPIRE', key, windowMs]]),
    });
    ttlMs = windowMs;
  }

  const allowed = count <= maxRequests;
  const remaining = Math.max(0, maxRequests - count);
  const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000));

  return {
    allowed,
    limit: maxRequests,
    remaining,
    resetAt: Date.now() + Math.max(0, ttlMs),
    retryAfterSec,
  };
}

export async function consumeRateLimit({
  key,
  maxRequests = 25,
  windowMs = 60_000,
  store = defaultBuckets,
  upstashUrl = null,
  upstashToken = null,
}) {
  if (upstashUrl && upstashToken) {
    try {
      return await checkUpstashLimit({
        key: `shankargpt:rl:${key}`,
        maxRequests,
        windowMs,
        upstashUrl,
        upstashToken,
      });
    } catch {
      // Fall back safely to in-memory limiter if Upstash is temporarily unreachable
    }
  }

  const now = Date.now();
  pruneExpired(store, now);

  let entry = store.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = {
      count: 0,
      resetAt: now + windowMs,
    };
  }

  entry.count += 1;
  store.set(key, entry);

  const allowed = entry.count <= maxRequests;
  const remaining = Math.max(0, maxRequests - entry.count);
  const msLeft = Math.max(0, entry.resetAt - now);
  const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil(msLeft / 1000));

  return {
    allowed,
    limit: maxRequests,
    remaining,
    resetAt: entry.resetAt,
    retryAfterSec,
  };
}

export function buildRateLimitHeaders(result) {
  const headers = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
  };
  if (!result.allowed && result.retryAfterSec > 0) {
    headers['Retry-After'] = String(result.retryAfterSec);
  }
  return headers;
}
