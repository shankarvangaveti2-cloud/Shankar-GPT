import { HttpError } from './http.js';

export const MAX_CHAT_BODY_BYTES = 100 * 1024; // 100 KB
export const MAX_AUTH_BODY_BYTES = 16 * 1024;  // 16 KB
export const MAX_MESSAGES_PER_REQUEST = 50;
export const MAX_MESSAGE_CHARS = 16_000;
export const MAX_TOTAL_CHARS = 60_000;
export const MAX_SYSTEM_PROMPT_CHARS = 2_000;

const SUPPORTED_PROVIDERS = new Set(['openai', 'gemini']);
const ALLOWED_ROLES = new Set(['user', 'assistant']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeDisplayName(rawName, fallbackEmail = '') {
  const cleaned = typeof rawName === 'string'
    ? rawName.replace(/[\u0000-\u001F\u007F]/g, '').trim()
    : '';
  if (cleaned) {
    return cleaned.slice(0, 60);
  }
  if (fallbackEmail && fallbackEmail.includes('@')) {
    return fallbackEmail.split('@')[0].slice(0, 60);
  }
  return 'User';
}

export function validateEmail(rawEmail) {
  if (typeof rawEmail !== 'string') {
    throw new HttpError(400, 'Please provide a valid email address.', 'INVALID_EMAIL');
  }
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 160 || !EMAIL_REGEX.test(email)) {
    throw new HttpError(400, 'Please provide a valid email address.', 'INVALID_EMAIL');
  }
  return email;
}

export function validatePassword(rawPassword) {
  if (typeof rawPassword !== 'string' || rawPassword.length < 8) {
    throw new HttpError(
      400,
      'Password must be at least 8 characters long.',
      'INVALID_PASSWORD'
    );
  }
  if (rawPassword.length > 128) {
    throw new HttpError(
      400,
      'Password cannot exceed 128 characters.',
      'INVALID_PASSWORD'
    );
  }
  return rawPassword;
}

export function validateChatPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object.', 'INVALID_PAYLOAD');
  }

  const provider = body.provider === undefined ? 'openai' : String(body.provider).trim().toLowerCase();
  if (!SUPPORTED_PROVIDERS.has(provider)) {
    throw new HttpError(
      400,
      `Unsupported AI provider "${provider}". Choose "openai" or "gemini".`,
      'UNSUPPORTED_PROVIDER'
    );
  }

  let stream = true;
  if (body.stream !== undefined) {
    if (typeof body.stream !== 'boolean') {
      throw new HttpError(400, '"stream" must be a boolean.', 'INVALID_STREAM_FLAG');
    }
    stream = body.stream;
  }

  let systemPrompt = '';
  if (body.systemPrompt !== undefined && body.systemPrompt !== null) {
    if (typeof body.systemPrompt !== 'string') {
      throw new HttpError(400, '"systemPrompt" must be a string.', 'INVALID_SYSTEM_PROMPT');
    }
    systemPrompt = body.systemPrompt.trim();
    if (systemPrompt.length > MAX_SYSTEM_PROMPT_CHARS) {
      throw new HttpError(
        400,
        `System prompt cannot exceed ${MAX_SYSTEM_PROMPT_CHARS} characters.`,
        'SYSTEM_PROMPT_TOO_LONG'
      );
    }
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new HttpError(400, '"messages" must be a non-empty array.', 'MISSING_MESSAGES');
  }

  if (body.messages.length > MAX_MESSAGES_PER_REQUEST) {
    throw new HttpError(
      400,
      `Conversation context is limited to ${MAX_MESSAGES_PER_REQUEST} messages per request.`,
      'TOO_MANY_MESSAGES'
    );
  }

  let totalChars = systemPrompt.length;
  const sanitizedMessages = [];

  for (let i = 0; i < body.messages.length; i += 1) {
    const item = body.messages[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpError(400, `Message at index ${i} must be an object.`, 'INVALID_MESSAGE');
    }

    const role = typeof item.role === 'string' ? item.role.trim().toLowerCase() : '';
    if (!ALLOWED_ROLES.has(role)) {
      throw new HttpError(
        400,
        `Message at index ${i} has invalid role "${role}". Only "user" and "assistant" are allowed.`,
        'INVALID_ROLE'
      );
    }

    if (typeof item.content !== 'string') {
      throw new HttpError(400, `Message at index ${i} content must be a string.`, 'INVALID_CONTENT');
    }

    const content = item.content.trim();
    if (!content) {
      throw new HttpError(400, `Message at index ${i} cannot be empty.`, 'EMPTY_MESSAGE');
    }

    if (content.length > MAX_MESSAGE_CHARS) {
      throw new HttpError(
        400,
        `Message at index ${i} exceeds the ${MAX_MESSAGE_CHARS} character limit.`,
        'MESSAGE_TOO_LONG'
      );
    }

    totalChars += content.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new HttpError(
        400,
        `Combined conversation text exceeds ${MAX_TOTAL_CHARS} characters. Please start a new chat.`,
        'CONTEXT_TOO_LARGE'
      );
    }

    sanitizedMessages.push({ role, content });
  }

  const lastMessage = sanitizedMessages[sanitizedMessages.length - 1];
  if (lastMessage.role !== 'user') {
    throw new HttpError(
      400,
      'The final message in the conversation must have role "user".',
      'INVALID_LAST_MESSAGE'
    );
  }

  return {
    provider,
    stream,
    systemPrompt,
    messages: sanitizedMessages,
  };
}
