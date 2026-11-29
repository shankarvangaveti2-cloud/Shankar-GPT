export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', help = null, provider = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.help = help;
    this.provider = provider;
  }
}

async function parseErrorResponse(response) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const message =
    payload?.error ||
    `Request failed with status ${response.status}.`;
  return new ApiError(message, {
    status: response.status,
    code: payload?.code || 'API_ERROR',
    help: payload?.help || null,
    provider: payload?.provider || null,
  });
}

async function safeFetch(url, options) {
  try {
    return await fetch(url, options);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(
      'Unable to connect to the SHANKARGPT server. Please check your connection and try again.',
      { status: 0, code: 'NETWORK_ERROR' }
    );
  }
}

async function jsonRequest(url, options = {}) {
  const response = await safeFetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response.json();
}

export async function fetchSession() {
  const response = await safeFetch('/api/auth/session', {
    method: 'GET',
    credentials: 'include',
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response.json();
}

export async function fetchHealth() {
  const response = await safeFetch('/api/health', {
    method: 'GET',
    credentials: 'include',
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response.json();
}

export function loginUser(payload) {
  return jsonRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function registerUser(payload) {
  return jsonRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutUser() {
  return jsonRequest('/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function sendChatRequest({
  provider = 'openai',
  messages,
  systemPrompt = '',
  stream = true,
  signal,
  onMeta,
  onDelta,
  onDone,
}) {
  const response = await safeFetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      provider,
      messages,
      systemPrompt,
      stream,
    }),
    signal,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!stream || contentType.includes('application/json')) {
    const data = await response.json();
    onMeta?.({ provider: data.provider, model: data.model });
    const fullText = data?.message?.content || '';
    if (fullText) {
      onDelta?.(fullText);
    }
    onDone?.(data.usage || null);
    return {
      provider: data.provider,
      model: data.model,
      content: fullText,
      usage: data.usage || null,
    };
  }

  if (!response.body) {
    throw new ApiError('Server returned an empty response stream.', {
      status: 502,
      code: 'EMPTY_STREAM',
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';
  let metaInfo = { provider, model: '' };
  let finalUsage = null;
  let doneEmitted = false;

  const processEventBlock = (block) => {
    const lines = block.split(/\r?\n/);
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;

    const raw = dataLines.join('\n').trim();
    if (!raw || raw === '[DONE]') return;

    let evt;
    try {
      evt = JSON.parse(raw);
    } catch {
      return;
    }

    if (evt.type === 'meta') {
      metaInfo = { provider: evt.provider || provider, model: evt.model || '' };
      onMeta?.(metaInfo);
    } else if (evt.type === 'delta' && typeof evt.content === 'string') {
      fullContent += evt.content;
      onDelta?.(evt.content);
    } else if (evt.type === 'done') {
      finalUsage = evt.usage || null;
      if (!doneEmitted) {
        doneEmitted = true;
        onDone?.(finalUsage);
      }
    } else if (evt.type === 'error') {
      throw new ApiError(evt.error || 'Streaming response error.', {
        status: 502,
        code: 'STREAM_ERROR',
      });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx;
    while ((sepIdx = buffer.search(/\r?\n\r?\n/)) !== -1) {
      const match = buffer.match(/\r?\n\r?\n/);
      const sepLen = match ? match[0].length : 2;
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + sepLen);
      processEventBlock(block);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  if (!doneEmitted) {
    doneEmitted = true;
    onDone?.(finalUsage);
  }

  return {
    provider: metaInfo.provider,
    model: metaInfo.model,
    content: fullContent,
    usage: finalUsage,
  };
}
