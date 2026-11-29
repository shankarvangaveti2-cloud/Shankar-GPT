const STORAGE_PREFIX = 'shankargpt:v1:user';

export const DEFAULT_SETTINGS = {
  provider: 'openai',
  stream: true,
  systemPrompt: '',
};

export function createId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function deriveChatTitle(text) {
  if (!text || typeof text !== 'string') return 'New Chat';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Chat';
  if (cleaned.length <= 44) return cleaned;
  return `${cleaned.slice(0, 44).trim()}…`;
}

function getConversationsKey(userId) {
  return `${STORAGE_PREFIX}:${userId}:conversations`;
}

function getSettingsKey(userId) {
  return `${STORAGE_PREFIX}:${userId}:settings`;
}

export function loadUserConversations(userId) {
  if (!userId || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getConversationsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function saveUserConversations(userId, conversations) {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getConversationsKey(userId), JSON.stringify(conversations));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearUserConversations(userId) {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getConversationsKey(userId));
  } catch {
    // Ignore storage errors
  }
}

export function loadUserSettings(userId) {
  if (!userId || typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(getSettingsKey(userId));
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      provider: parsed?.provider === 'gemini' ? 'gemini' : 'openai',
      stream: typeof parsed?.stream === 'boolean' ? parsed.stream : true,
      systemPrompt: typeof parsed?.systemPrompt === 'string' ? parsed.systemPrompt : '',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveUserSettings(userId, settings) {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getSettingsKey(userId), JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function createEmptyConversation(provider = 'openai') {
  const now = Date.now();
  return {
    id: createId('chat'),
    title: 'New Chat',
    provider,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}
