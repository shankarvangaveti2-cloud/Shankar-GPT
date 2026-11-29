import OpenAI from 'openai';
import { HttpError } from './http.js';

export const DEFAULT_SYSTEM_PROMPT =
  'You are SHANKARGPT, an intelligent, concise, and helpful AI assistant. Think clearly and build anything. Format responses cleanly in Markdown and include language identifiers on fenced code blocks.';

export function sanitizeSecretStrings(message) {
  if (typeof message !== 'string') return 'An unexpected AI provider error occurred.';
  return message
    .replace(/sk-[a-zA-Z0-9_-]{8,}/g, 'sk-***')
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, 'AIza***')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***');
}

function isReasoningModel(model) {
  return /^(o1|o3|o4|gpt-5)(?!.*chat)/i.test(model || '');
}

function mapProviderUpstreamError(provider, status, rawMessage) {
  const safeMsg = sanitizeSecretStrings(rawMessage || '');
  const label = provider === 'gemini' ? 'Google Gemini' : 'OpenAI';
  const envVar = provider === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY';
  const modelVar = provider === 'gemini' ? 'GEMINI_MODEL' : 'OPENAI_MODEL';

  if (status === 401 || status === 403 || /api key|unauthorized|permission|invalid.*key/i.test(safeMsg)) {
    return new HttpError(
      502,
      `${label} rejected the configured server API key. Please verify ${envVar} in your environment variables.`,
      'PROVIDER_AUTH_FAILED'
    );
  }
  if (status === 429 || /rate limit|quota|resource_exhausted/i.test(safeMsg)) {
    return new HttpError(
      429,
      `${label} rate limit or quota exceeded. Please wait a moment or check your provider billing/quota.`,
      'PROVIDER_RATE_LIMITED'
    );
  }
  if (status === 404 || /model.*not found|does not exist/i.test(safeMsg)) {
    return new HttpError(
      400,
      `The configured ${label} model was not found. Check ${modelVar} in your server environment variables.`,
      'MODEL_NOT_FOUND'
    );
  }
  if (status >= 400 && status < 500) {
    return new HttpError(
      400,
      `${label} request failed: ${safeMsg || 'Invalid request parameters.'}`,
      'PROVIDER_BAD_REQUEST'
    );
  }
  return new HttpError(
    502,
    `${label} service is temporarily unavailable. Please try again shortly.`,
    'PROVIDER_UNAVAILABLE'
  );
}

export function assertProviderConfigured(provider, config) {
  if (provider === 'openai') {
    if (!config.openai.configured) {
      throw new HttpError(
        503,
        'OpenAI API key is not configured on the server.',
        'MISSING_API_KEY',
        {
          provider: 'openai',
          help: 'Set OPENAI_API_KEY (and optionally OPENAI_MODEL) in .env for local development or in Vercel Project Settings -> Environment Variables.',
        }
      );
    }
    return config.openai;
  }

  if (provider === 'gemini') {
    if (!config.gemini.configured) {
      throw new HttpError(
        503,
        'Google Gemini API key is not configured on the server.',
        'MISSING_API_KEY',
        {
          provider: 'gemini',
          help: 'Set GEMINI_API_KEY (and optionally GEMINI_MODEL) in .env for local development or in Vercel Project Settings -> Environment Variables.',
        }
      );
    }
    return config.gemini;
  }

  throw new HttpError(400, `Unsupported provider: ${provider}`, 'UNSUPPORTED_PROVIDER');
}

function buildOpenAIMessages(messages, customSystemPrompt) {
  const instruction = customSystemPrompt ? `${DEFAULT_SYSTEM_PROMPT}\n\nUser preference: ${customSystemPrompt}` : DEFAULT_SYSTEM_PROMPT;
  return [{ role: 'system', content: instruction }, ...messages];
}

export async function runOpenAI({
  providerConfig,
  messages,
  systemPrompt,
  stream,
  signal,
  onMeta,
  onDelta,
  onDone,
  fetchImpl,
}) {
  const client = new OpenAI({
    apiKey: providerConfig.apiKey,
    baseURL: providerConfig.baseURL,
    fetch: fetchImpl,
    timeout: 55_000,
    maxRetries: 1,
  });

  const model = providerConfig.model || 'gpt-4o-mini';
  const formattedMessages = buildOpenAIMessages(messages, systemPrompt);
  const requestOptions = {
    model,
    messages: formattedMessages,
    max_completion_tokens: 4096,
  };

  if (!isReasoningModel(model)) {
    requestOptions.temperature = 0.7;
  }

  try {
    if (!stream) {
      const completion = await client.chat.completions.create(requestOptions, { signal });
      const content = completion?.choices?.[0]?.message?.content || '';
      const usage = completion?.usage
        ? {
            promptTokens: completion.usage.prompt_tokens ?? null,
            completionTokens: completion.usage.completion_tokens ?? null,
            totalTokens: completion.usage.total_tokens ?? null,
          }
        : null;
      return {
        provider: 'openai',
        model,
        message: { role: 'assistant', content },
        usage,
      };
    }

    const streamResponse = await client.chat.completions.create(
      {
        ...requestOptions,
        stream: true,
        stream_options: { include_usage: true },
      },
      { signal }
    );

    onMeta?.({ provider: 'openai', model });

    let usage = null;
    for await (const chunk of streamResponse) {
      if (signal?.aborted) break;
      const deltaText = chunk?.choices?.[0]?.delta?.content;
      if (typeof deltaText === 'string' && deltaText.length > 0) {
        onDelta?.(deltaText);
      }
      if (chunk?.usage) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens ?? null,
          completionTokens: chunk.usage.completion_tokens ?? null,
          totalTokens: chunk.usage.total_tokens ?? null,
        };
      }
    }

    onDone?.(usage);
    return null;
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'APIUserAbortError') {
      return null;
    }
    const status = err?.status || err?.statusCode || 502;
    throw mapProviderUpstreamError('openai', status, err?.message);
  }
}

function buildGeminiContents(messages) {
  const contents = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts.push({ text: m.content });
    } else {
      contents.push({
        role,
        parts: [{ text: m.content }],
      });
    }
  }
  return contents;
}

export async function runGemini({
  providerConfig,
  messages,
  systemPrompt,
  stream,
  signal,
  onMeta,
  onDelta,
  onDone,
  fetchImpl = globalThis.fetch,
}) {
  const model = providerConfig.model || 'gemini-2.5-flash';
  const base = (providerConfig.baseURL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const url = `${base}/models/${encodeURIComponent(model)}:${action}`;

  const instruction = systemPrompt
    ? `${DEFAULT_SYSTEM_PROMPT}\n\nUser preference: ${systemPrompt}`
    : DEFAULT_SYSTEM_PROMPT;

  const payload = {
    systemInstruction: {
      parts: [{ text: instruction }],
    },
    contents: buildGeminiContents(messages),
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 4096,
    },
  };

  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': providerConfig.apiKey,
      },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') {
      return null;
    }
    throw new HttpError(
      502,
      'Failed to reach Google Gemini API. Please try again shortly.',
      'PROVIDER_NETWORK_ERROR'
    );
  }

  if (!response.ok) {
    let errorMsg = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      errorMsg = errJson?.error?.message || errorMsg;
    } catch {
      // ignore body parse failure
    }
    throw mapProviderUpstreamError('gemini', response.status, errorMsg);
  }

  if (!stream) {
    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts;
    const content = Array.isArray(parts)
      ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('')
      : '';
    const meta = data?.usageMetadata;
    const usage = meta
      ? {
          promptTokens: meta.promptTokenCount ?? null,
          completionTokens: meta.candidatesTokenCount ?? null,
          totalTokens: meta.totalTokenCount ?? null,
        }
      : null;
    return {
      provider: 'gemini',
      model,
      message: { role: 'assistant', content },
      usage,
    };
  }

  onMeta?.({ provider: 'gemini', model });

  if (!response.body) {
    throw new HttpError(502, 'Gemini returned an empty response stream.', 'EMPTY_STREAM');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let usage = null;

  const processEventBlock = (block) => {
    const lines = block.split(/\r?\n/);
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;

    const rawData = dataLines.join('\n').trim();
    if (!rawData || rawData === '[DONE]') return;

    let parsed;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }

    const parts = parsed?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (typeof part?.text === 'string' && part.text.length > 0) {
          onDelta?.(part.text);
        }
      }
    }

    if (parsed?.usageMetadata) {
      usage = {
        promptTokens: parsed.usageMetadata.promptTokenCount ?? null,
        completionTokens: parsed.usageMetadata.candidatesTokenCount ?? null,
        totalTokens: parsed.usageMetadata.totalTokenCount ?? null,
      };
    }
  };

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIndex;
      while ((sepIndex = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const match = buffer.match(/\r?\n\r?\n/);
        const sepLen = match ? match[0].length : 2;
        const eventBlock = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + sepLen);
        processEventBlock(eventBlock);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processEventBlock(buffer);
    }

    onDone?.(usage);
    return null;
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') {
      return null;
    }
    throw mapProviderUpstreamError('gemini', 502, err?.message);
  }
}
