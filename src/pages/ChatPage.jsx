import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Menu, PanelLeftOpen, Plus, Settings } from 'lucide-react';
import { ChatInput } from '../components/ChatInput.jsx';
import { ChatMessage } from '../components/ChatMessage.jsx';
import { SettingsModal } from '../components/SettingsModal.jsx';
import { Sidebar } from '../components/Sidebar.jsx';
import { WelcomeScreen } from '../components/WelcomeScreen.jsx';
import { ApiError, fetchHealth, sendChatRequest } from '../services/apiClient.js';
import {
  clearUserConversations,
  createEmptyConversation,
  createId,
  deriveChatTitle,
  loadUserConversations,
  loadUserSettings,
  saveUserConversations,
  saveUserSettings,
} from '../services/storage.js';

export function ChatPage({
  user,
  serverStatus,
  onServerStatusChange,
  onLogout,
  onSessionExpired,
}) {
  const [conversations, setConversations] = useState(() => loadUserConversations(user.id));
  const [activeChatId, setActiveChatId] = useState(() => {
    const initial = loadUserConversations(user.id);
    return initial[0]?.id || null;
  });
  const [settings, setSettings] = useState(() => loadUserSettings(user.id));
  const [inputText, setInputText] = useState('');
  const [streamingInfo, setStreamingInfo] = useState(null); // { chatId, messageId }
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const abortControllerRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const shouldAutoScrollRef = useRef(true);

  // Sync when authenticated user changes
  useEffect(() => {
    const loadedChats = loadUserConversations(user.id);
    setConversations(loadedChats);
    setActiveChatId(loadedChats[0]?.id || null);
    setSettings(loadUserSettings(user.id));
    setInputText('');
    setStreamingInfo(null);
  }, [user.id]);

  // Persist user-scoped non-empty conversations
  useEffect(() => {
    saveUserConversations(
      user.id,
      conversations.filter((c) => c.messages.length > 0)
    );
  }, [user.id, conversations]);

  // Persist user-scoped settings
  useEffect(() => {
    saveUserSettings(user.id, settings);
  }, [user.id, settings]);

  const activeChat = useMemo(
    () => conversations.find((c) => c.id === activeChatId) || null,
    [conversations, activeChatId]
  );

  const isStreaming = Boolean(streamingInfo);

  const handleScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 120;
    setShowScrollBottom(distanceFromBottom > 180);
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    shouldAutoScrollRef.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setShowScrollBottom(false);
  }, []);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el || !shouldAutoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [activeChat?.messages]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const refreshServerStatus = useCallback(async () => {
    try {
      const status = await fetchHealth();
      onServerStatusChange?.(status);
    } catch {
      // Ignore transient network failures during status refresh
    }
  }, [onServerStatusChange]);

  const handleNewChat = useCallback(() => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setStreamingInfo(null);
    }
    const existingEmpty = conversations.find((c) => c.messages.length === 0);
    if (existingEmpty) {
      setActiveChatId(existingEmpty.id);
      return;
    }
    const fresh = createEmptyConversation(settings.provider);
    setConversations((prev) => [fresh, ...prev]);
    setActiveChatId(fresh.id);
    setShowScrollBottom(false);
  }, [conversations, isStreaming, settings.provider]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleNewChat();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewChat]);

  const handleSelectChat = useCallback(
    (chatId) => {
      if (isStreaming && streamingInfo?.chatId !== chatId) {
        abortControllerRef.current?.abort();
        setStreamingInfo(null);
      }
      setActiveChatId(chatId);
      shouldAutoScrollRef.current = true;
    },
    [isStreaming, streamingInfo?.chatId]
  );

  const handleRenameChat = useCallback((chatId, newTitle) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === chatId ? { ...c, title: newTitle, updatedAt: Date.now() } : c
      )
    );
  }, []);

  const handleDeleteChat = useCallback(
    (chatId) => {
      if (streamingInfo?.chatId === chatId) {
        abortControllerRef.current?.abort();
        setStreamingInfo(null);
      }
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== chatId);
        if (activeChatId === chatId) {
          setActiveChatId(next[0]?.id || null);
        }
        return next;
      });
    },
    [activeChatId, streamingInfo?.chatId]
  );

  const runAssistantTurn = useCallback(
    async ({ chatId, historyForApi, assistantMsgId, provider }) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setStreamingInfo({ chatId, messageId: assistantMsgId });
      shouldAutoScrollRef.current = true;

      let receivedContent = '';

      try {
        await sendChatRequest({
          provider,
          messages: historyForApi,
          systemPrompt: settings.systemPrompt,
          stream: settings.stream,
          signal: controller.signal,
          onMeta: (meta) => {
            setConversations((prev) =>
              prev.map((c) => {
                if (c.id !== chatId) return c;
                return {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          provider: meta.provider || provider,
                          model: meta.model || m.model,
                        }
                      : m
                  ),
                };
              })
            );
          },
          onDelta: (chunk) => {
            receivedContent += chunk;
            setConversations((prev) =>
              prev.map((c) => {
                if (c.id !== chatId) return c;
                return {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, content: `${m.content || ''}${chunk}` }
                      : m
                  ),
                };
              })
            );
          },
        });
      } catch (err) {
        if (err?.name === 'AbortError') {
          if (!receivedContent) {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === chatId
                  ? {
                      ...c,
                      messages: c.messages.filter((m) => m.id !== assistantMsgId),
                    }
                  : c
              )
            );
          }
          return;
        }

        if (err instanceof ApiError && err.status === 401) {
          onSessionExpired?.();
          return;
        }

        const errorMessage = err?.message || 'Failed to get response from AI service.';
        const errorHelp = err instanceof ApiError ? err.help : null;

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== chatId) return c;
            return {
              ...c,
              updatedAt: Date.now(),
              messages: c.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      error: errorMessage,
                      errorHelp,
                    }
                  : m
              ),
            };
          })
        );
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setStreamingInfo((prev) =>
          prev?.messageId === assistantMsgId ? null : prev
        );
      }
    },
    [onSessionExpired, settings.stream, settings.systemPrompt]
  );

  const handleSendMessage = useCallback(
    async (overrideText = null) => {
      const prompt = (overrideText !== null ? overrideText : inputText).trim();
      if (!prompt || isStreaming) return;

      if (overrideText === null) {
        setInputText('');
      }

      const now = Date.now();
      const userMsg = {
        id: createId('msg'),
        role: 'user',
        content: prompt,
        createdAt: now,
      };
      const assistantMsgId = createId('msg');
      const assistantPlaceholder = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        provider: settings.provider,
        model: serverStatus?.providers?.[settings.provider]?.model || '',
        createdAt: now + 1,
      };

      let targetChatId = activeChat?.id;
      let baseMessages = activeChat?.messages || [];

      if (!targetChatId) {
        const created = createEmptyConversation(settings.provider);
        created.title = deriveChatTitle(prompt);
        created.messages = [userMsg, assistantPlaceholder];
        targetChatId = created.id;
        baseMessages = [];
        setConversations((prev) => [created, ...prev]);
        setActiveChatId(targetChatId);
      } else {
        setConversations((prev) =>
          prev
            .map((c) => {
              if (c.id !== targetChatId) return c;
              const isFirstTurn = c.messages.length === 0;
              return {
                ...c,
                title: isFirstTurn ? deriveChatTitle(prompt) : c.title,
                provider: settings.provider,
                updatedAt: now,
                messages: [...c.messages, userMsg, assistantPlaceholder],
              };
            })
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        );
      }

      const historyForApi = [
        ...baseMessages
          .filter((m) => !m.error && typeof m.content === 'string' && m.content.trim())
          .map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: prompt },
      ];

      await runAssistantTurn({
        chatId: targetChatId,
        historyForApi,
        assistantMsgId,
        provider: settings.provider,
      });
    },
    [
      activeChat,
      inputText,
      isStreaming,
      runAssistantTurn,
      serverStatus?.providers,
      settings.provider,
    ]
  );

  const handleRegenerateOrRetry = useCallback(
    async (assistantMessageId) => {
      if (!activeChat || isStreaming) return;
      const idx = activeChat.messages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;

      const priorMessages = activeChat.messages.slice(0, idx);
      const historyForApi = priorMessages
        .filter((m) => !m.error && typeof m.content === 'string' && m.content.trim())
        .map((m) => ({ role: m.role, content: m.content }));

      if (
        historyForApi.length === 0 ||
        historyForApi[historyForApi.length - 1].role !== 'user'
      ) {
        return;
      }

      const newAssistantId = createId('msg');
      const freshPlaceholder = {
        id: newAssistantId,
        role: 'assistant',
        content: '',
        provider: settings.provider,
        model: serverStatus?.providers?.[settings.provider]?.model || '',
        createdAt: Date.now(),
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeChat.id
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: [...priorMessages, freshPlaceholder],
              }
            : c
        )
      );

      await runAssistantTurn({
        chatId: activeChat.id,
        historyForApi,
        assistantMsgId: newAssistantId,
        provider: settings.provider,
      });
    },
    [activeChat, isStreaming, runAssistantTurn, serverStatus?.providers, settings.provider]
  );

  const handleStopGenerating = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleExportConversations = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'SHANKARGPT',
      user: { name: user.name, email: user.email },
      conversations,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shankargpt-history-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }, [conversations, user.email, user.name]);

  const handleClearAllConversations = useCallback(() => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setStreamingInfo(null);
    }
    clearUserConversations(user.id);
    setConversations([]);
    setActiveChatId(null);
  }, [isStreaming, user.id]);

  const activeMessages = activeChat?.messages || [];
  const lastAssistantId = [...activeMessages]
    .reverse()
    .find((m) => m.role === 'assistant' && !m.error)?.id;

  const currentModelName = serverStatus?.providers?.[settings.provider]?.model || '';

  return (
    <div className="app-shell">
      <Sidebar
        conversations={conversations}
        activeChatId={activeChatId}
        user={user}
        provider={settings.provider}
        isOpenMobile={isMobileSidebarOpen}
        isCollapsedDesktop={isDesktopSidebarCollapsed}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onToggleCollapseDesktop={() => setIsDesktopSidebarCollapsed((v) => !v)}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onLogout={onLogout}
      />

      <main className="chat-main">
        <header className="chat-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu size={20} />
            </button>

            {isDesktopSidebarCollapsed && (
              <button
                type="button"
                className="icon-btn desktop-only"
                onClick={() => setIsDesktopSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen size={19} />
              </button>
            )}

            <div className="topbar-title-group">
              <span className="topbar-title">
                {activeChat?.messages?.length ? activeChat.title : 'SHANKARGPT'}
              </span>
              <span className="topbar-provider-badge">
                {settings.provider === 'gemini' ? 'Gemini' : 'OpenAI'}
              </span>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn"
              onClick={handleNewChat}
              title="New Chat"
              aria-label="New Chat"
            >
              <Plus size={19} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setIsSettingsOpen(true)}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </header>

        <div
          ref={messagesContainerRef}
          className="chat-scroll-area"
          onScroll={handleScroll}
        >
          {activeMessages.length === 0 ? (
            <WelcomeScreen
              provider={settings.provider}
              serverStatus={serverStatus}
              onSelectPrompt={(prompt) => handleSendMessage(prompt)}
              onOpenSettings={() => setIsSettingsOpen(true)}
            />
          ) : (
            <div className="messages-column">
              {activeMessages.map((msg) => {
                const isMsgStreaming =
                  streamingInfo?.chatId === activeChat?.id &&
                  streamingInfo?.messageId === msg.id;
                return (
                  <ChatMessage
                    key={msg.id}
                    message={msg}
                    isStreaming={isMsgStreaming}
                    canRegenerate={msg.id === lastAssistantId}
                    onRegenerate={handleRegenerateOrRetry}
                    onRetry={handleRegenerateOrRetry}
                  />
                );
              })}
            </div>
          )}
        </div>

        {showScrollBottom && activeMessages.length > 0 && (
          <button
            type="button"
            className="scroll-bottom-btn"
            onClick={scrollToBottom}
            title="Scroll to bottom"
            aria-label="Scroll to bottom"
          >
            <ArrowDown size={17} />
          </button>
        )}

        <ChatInput
          value={inputText}
          onChange={setInputText}
          onSend={() => handleSendMessage(null)}
          onStop={handleStopGenerating}
          isLoading={isStreaming}
          provider={settings.provider}
          modelName={currentModelName}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        settings={settings}
        serverStatus={serverStatus}
        conversationsCount={conversations.filter((c) => c.messages.length > 0).length}
        onUpdateSettings={setSettings}
        onRefreshStatus={refreshServerStatus}
        onExportConversations={handleExportConversations}
        onClearAllConversations={handleClearAllConversations}
        onClose={() => setIsSettingsOpen(false)}
      />
    </div>
  );
}
