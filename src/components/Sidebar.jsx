import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { LogoBrand } from './Logo.jsx';

function groupConversationsByDate(conversations) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const startOfYesterday = startOfToday - oneDayMs;
  const startOfLastWeek = startOfToday - 7 * oneDayMs;

  const groups = {
    Today: [],
    Yesterday: [],
    'Previous 7 Days': [],
    Older: [],
  };

  for (const chat of conversations) {
    const ts = chat.updatedAt || chat.createdAt || 0;
    if (ts >= startOfToday) {
      groups.Today.push(chat);
    } else if (ts >= startOfYesterday) {
      groups.Yesterday.push(chat);
    } else if (ts >= startOfLastWeek) {
      groups['Previous 7 Days'].push(chat);
    } else {
      groups.Older.push(chat);
    }
  }

  return Object.entries(groups).filter(([, list]) => list.length > 0);
}

function getUserInitials(user) {
  const source = (user?.name || user?.email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function Sidebar({
  conversations,
  activeChatId,
  user,
  provider,
  isOpenMobile,
  isCollapsedDesktop,
  onCloseMobile,
  onToggleCollapseDesktop,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onOpenSettings,
  onLogout,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  useEffect(() => {
    if (!isOpenMobile) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onCloseMobile?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpenMobile, onCloseMobile]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((chat) => {
      if ((chat.title || '').toLowerCase().includes(q)) return true;
      return chat.messages.some((m) => (m.content || '').toLowerCase().includes(q));
    });
  }, [conversations, searchQuery]);

  const grouped = useMemo(
    () => groupConversationsByDate(filteredConversations),
    [filteredConversations]
  );

  const startRename = (e, chat) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(chat.id);
    setEditingTitle(chat.title || 'New Chat');
  };

  const commitRename = (chatId) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameChat(chatId, trimmed.slice(0, 80));
    }
    setEditingId(null);
    setEditingTitle('');
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingTitle('');
  };

  const startDelete = (e, chatId) => {
    e.stopPropagation();
    setEditingId(null);
    setConfirmDeleteId(chatId);
  };

  const confirmDelete = (e, chatId) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    onDeleteChat(chatId);
  };

  const cancelDelete = (e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
  };

  const providerLabel = provider === 'gemini' ? 'Gemini' : 'OpenAI';

  return (
    <>
      {isOpenMobile && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`sidebar ${isOpenMobile ? 'sidebar-mobile-open' : ''} ${
          isCollapsedDesktop ? 'sidebar-collapsed' : ''
        }`}
        aria-label="Conversation navigation"
      >
        <div className="sidebar-header">
          <LogoBrand size={30} />

          <div className="sidebar-header-actions">
            <button
              type="button"
              className="icon-btn desktop-only"
              onClick={onToggleCollapseDesktop}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose size={18} />
            </button>

            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={onCloseMobile}
              title="Close sidebar"
              aria-label="Close sidebar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="sidebar-top-controls">
          <button
            type="button"
            className="new-chat-btn"
            onClick={() => {
              onNewChat();
              onCloseMobile?.();
            }}
          >
            <Plus size={17} />
            <span>New Chat</span>
          </button>

          {conversations.length > 0 && (
            <div className="sidebar-search">
              <Search size={14} className="sidebar-search-icon" />
              <input
                type="search"
                className="sidebar-search-input"
                placeholder="Search chats..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search conversations"
              />
            </div>
          )}
        </div>

        <nav className="sidebar-history" aria-label="Conversation history">
          {grouped.length === 0 ? (
            <div className="sidebar-empty">
              {searchQuery ? 'No matching conversations.' : 'Your conversations will appear here.'}
            </div>
          ) : (
            grouped.map(([groupLabel, items]) => (
              <div key={groupLabel} className="history-group">
                <div className="history-group-label">{groupLabel}</div>
                <ul className="history-list">
                  {items.map((chat) => {
                    const isActive = chat.id === activeChatId;
                    const isEditing = editingId === chat.id;
                    const isConfirmingDelete = confirmDeleteId === chat.id;

                    return (
                      <li key={chat.id} className="history-item-wrapper">
                        <div className={`history-item ${isActive ? 'active' : ''}`}>
                          {isEditing ? (
                            <div className="history-rename-wrap">
                              <MessageSquare size={15} className="history-item-icon" />
                              <input
                                type="text"
                                className="history-rename-input"
                                value={editingTitle}
                                autoFocus
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onBlur={() => commitRename(chat.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitRename(chat.id);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelRename();
                                  }
                                }}
                                aria-label="Rename conversation"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="history-item-select"
                              onClick={() => {
                                onSelectChat(chat.id);
                                onCloseMobile?.();
                              }}
                              aria-current={isActive ? 'page' : undefined}
                            >
                              <MessageSquare size={15} className="history-item-icon" />
                              <span className="history-item-title" title={chat.title}>
                                {chat.title || 'New Chat'}
                              </span>
                            </button>
                          )}

                          {!isEditing && (
                            <div
                              className={`history-item-actions ${
                                isConfirmingDelete ? 'visible' : ''
                              }`}
                            >
                              {isConfirmingDelete ? (
                                <>
                                  <button
                                    type="button"
                                    className="history-action-btn danger"
                                    onClick={(e) => confirmDelete(e, chat.id)}
                                    title="Confirm delete"
                                    aria-label="Confirm delete conversation"
                                  >
                                    <Check size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="history-action-btn"
                                    onClick={cancelDelete}
                                    title="Cancel"
                                    aria-label="Cancel delete"
                                  >
                                    <X size={14} />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="history-action-btn"
                                    onClick={(e) => startRename(e, chat)}
                                    title="Rename chat"
                                    aria-label="Rename conversation"
                                  >
                                    <Pencil size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="history-action-btn danger"
                                    onClick={(e) => startDelete(e, chat.id)}
                                    title="Delete chat"
                                    aria-label="Delete conversation"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-footer-btn"
            onClick={() => {
              onOpenSettings();
              onCloseMobile?.();
            }}
          >
            <Settings size={16} />
            <span>Settings</span>
            <span className="sidebar-provider-chip">{providerLabel}</span>
          </button>

          <div className="user-profile-card">
            <div className="user-avatar" aria-hidden="true">
              {getUserInitials(user)}
            </div>
            <div className="user-profile-meta">
              <div className="user-profile-name" title={user?.name}>
                {user?.name || 'User'}
              </div>
              <div className="user-profile-email" title={user?.email}>
                {user?.email || 'Authenticated session'}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
