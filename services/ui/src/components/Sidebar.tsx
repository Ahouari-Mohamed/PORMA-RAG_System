import React, { useState, useRef, useEffect } from 'react';
import {
  Plus,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  CircleUser,
  Trash2,
  BookMarked,
  LogIn,
  LogOut,
  Search,
  X,
} from 'lucide-react';
import { ChatThread, Course, Lecture } from '../types';

interface SidebarProps {
  course: Course;
  selectedLectureId: string | null;
  activeChatId: string | null;
  chats: ChatThread[];
  isOpen: boolean;
  serverReady: boolean | null;
  userEmail: string | null;
  userName?: string | null;
  isAuthenticated: boolean;
  onToggleSidebar: () => void;
  onNewChat: () => void;
  onSelectLecture: (lecture: Lecture) => void;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onOpenCourseModal: () => void;
  onResetChats: () => void;
  onGoHome: () => void;
  onSignOut: () => void;
  onOpenSignIn: () => void;
}

const DEFAULT_WIDTH = 252;
const MIN_WIDTH = 220;
const MAX_WIDTH = 520;
const WIDTH_STORAGE_KEY = 'quri_sidebar_width_v1';

function loadSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_WIDTH;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, parsed));
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_WIDTH;
}

export const Sidebar: React.FC<SidebarProps> = ({
  course,
  selectedLectureId,
  activeChatId,
  chats,
  isOpen,
  serverReady,
  userEmail,
  userName,
  isAuthenticated,
  onToggleSidebar,
  onNewChat,
  onSelectLecture,
  onSelectChat,
  onDeleteChat,
  onOpenCourseModal,
  onResetChats,
  onGoHome,
  onSignOut,
  onOpenSignIn,
}) => {
  const [courseExpanded, setCourseExpanded] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadSidebarWidth);
  const [isResizing, setIsResizing] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const deltaX = e.clientX - dragStartRef.current.startX;
      const nextWidth = Math.min(
        MAX_WIDTH,
        Math.max(MIN_WIDTH, dragStartRef.current.startWidth + deltaX)
      );
      setSidebarWidth(nextWidth);
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      dragStartRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isResizing]);

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { startX: e.clientX, startWidth: sidebarWidth };
    setIsResizing(true);
  };

  const handleResizeDoubleClick = () => {
    setSidebarWidth((prev) => (prev > 300 ? DEFAULT_WIDTH : 380));
  };

  const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSidebarWidth((prev) => Math.min(MAX_WIDTH, prev + 20));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSidebarWidth((prev) => Math.max(MIN_WIDTH, prev - 20));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSidebarWidth(DEFAULT_WIDTH);
    }
  };

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    }
    if (accountOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [accountOpen]);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    } else {
      setSearchQuery('');
    }
  }, [searchOpen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredChats = normalizedQuery
    ? chats.filter((c) => c.title.toLowerCase().includes(normalizedQuery))
    : chats;

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={onToggleSidebar}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Navigation des cours et des discussions"
        style={{ '--sidebar-width': `${sidebarWidth}px` } as React.CSSProperties}
        className={`fixed md:relative inset-y-0 left-0 z-40 flex flex-col bg-transparent backdrop-blur-md border-r border-white/[0.08] shrink-0 ${
          isResizing ? 'transition-none' : 'transition-[width,transform] duration-200 ease-out'
        } ${
          isOpen
            ? 'w-[252px] md:w-[var(--sidebar-width)] translate-x-0'
            : 'w-[252px] -translate-x-full md:w-0 md:translate-x-0 md:overflow-hidden md:border-r-0'
        }`}
      >
        {/* Top brand bar */}
        <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2.5 shrink-0">
          <button
            type="button"
            onClick={onGoHome}
            title="PORMA — Assistant pédagogique et recherche documentaire"
            className="flex items-center text-white hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md py-0.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/Porma.png"
              alt="PORMA"
              className="h-15 w-auto object-contain object-left"
            />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen((prev) => !prev)}
              title="Rechercher dans les discussions"
              aria-label="Rechercher dans les discussions"
              aria-pressed={searchOpen}
              className={`p-1.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                searchOpen
                  ? 'text-white bg-white/[0.08]'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Search className="w-[17px] h-[17px] stroke-[1.85]" />
            </button>

            <button
              type="button"
              onClick={onToggleSidebar}
              title="Réduire le panneau latéral"
              aria-label="Réduire le panneau latéral"
              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-[18px] h-[18px]"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="16" rx="4.5" />
                <line x1="9" y1="4.5" x2="9" y2="19.5" />
              </svg>
            </button>
          </div>
        </div>

        {/* Inline chat title search */}
        {searchOpen && (
          <div className="px-3 pb-2 shrink-0">
            <div className="relative flex items-center rounded-lg bg-white/[0.05] border border-white/[0.1] focus-within:border-white/25 transition-colors">
              <Search className="w-3.5 h-3.5 text-zinc-400 ml-2.5 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    if (searchQuery) {
                      setSearchQuery('');
                    } else {
                      setSearchOpen(false);
                    }
                  }
                }}
                placeholder="Rechercher un titre de discussion..."
                aria-label="Rechercher un titre de discussion"
                className="w-full bg-transparent px-2 py-1.5 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (searchQuery) {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  } else {
                    setSearchOpen(false);
                  }
                }}
                title={searchQuery ? 'Effacer la recherche' : 'Fermer la recherche'}
                aria-label={searchQuery ? 'Effacer la recherche' : 'Fermer la recherche'}
                className="p-1.5 text-zinc-400 hover:text-white transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* New chat CTA */}
        <div className="px-2 pt-1 shrink-0">
          <button
            type="button"
            onClick={onNewChat}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] font-medium text-zinc-200 hover:text-white hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-zinc-300 shrink-0" />
            <span>Nouvelle discussion</span>
          </button>
        </div>

        {/* Search results view OR Enrolled courses + scrollable lectures */}
        {searchOpen ? (
          <div className="mt-3 flex flex-col flex-1 min-h-0">
            <div className="px-4 mb-1.5 flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-zinc-500">
                {normalizedQuery ? `Discussions correspondantes (${filteredChats.length})` : 'Toutes les discussions'}
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar px-2 space-y-0.5 pb-2">
              {filteredChats.length === 0 ? (
                <p className="px-2.5 py-3 text-[12.5px] text-zinc-500">
                  Aucune discussion ne correspond à « {searchQuery.trim()} »
                </p>
              ) : (
                filteredChats.map((chat) => {
                  const isActive = activeChatId === chat.id;
                  return (
                    <div
                      key={chat.id}
                      className={`group relative flex items-center rounded-md transition-colors ${
                        isActive
                          ? 'bg-white/[0.1] text-white'
                          : 'text-zinc-300/90 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectChat(chat.id)}
                        title={chat.title}
                        className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span className="truncate">{chat.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteChat(chat.id);
                        }}
                        title="Supprimer la discussion"
                        aria-label={`Supprimer la discussion ${chat.title}`}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 mr-1 rounded text-zinc-500 hover:text-red-400 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-col flex-1 min-h-0">
            <div className="px-4 mb-1.5 flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-zinc-500">Cours inscrits</span>
            </div>

            <div className="px-2 shrink-0">
              <button
                type="button"
                onClick={() => setCourseExpanded((prev) => !prev)}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-left text-[13px] font-medium text-zinc-200 hover:text-white hover:bg-white/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                {courseExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
                <span className="truncate">{course.title}</span>
              </button>
            </div>

            {courseExpanded && (
              <div className="mt-0.5 flex-1 min-h-0 overflow-y-auto quri-scrollbar px-2 space-y-[1px] pb-2">
                {course.lectures.map((lecture) => {
                  const isSelected = selectedLectureId === lecture.id;
                  const label = `${lecture.code} ${lecture.title}`;
                  return (
                    <button
                      key={lecture.id}
                      type="button"
                      onClick={() => onSelectLecture(lecture)}
                      title={label}
                      className={`w-full text-left pl-6 pr-2.5 py-[6.5px] rounded-md text-[13px] leading-snug transition-colors truncate block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        isSelected
                          ? 'bg-white/[0.1] text-white font-medium'
                          : 'text-zinc-300/90 hover:text-white hover:bg-white/[0.05]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Recent chats */}
        {!searchOpen && (
          <div className="pt-2.5 pb-2 border-t border-white/[0.06] shrink-0">
            <div className="px-4 mb-1">
              <span className="text-[11.5px] font-medium text-zinc-500">Discussions récentes</span>
            </div>
            <div className="max-h-[146px] overflow-y-auto quri-scrollbar px-2 space-y-0.5">
              {chats.length === 0 ? (
                <p className="px-2.5 py-2 text-[12px] text-zinc-500">Aucune discussion récente</p>
              ) : (
                chats.map((chat) => {
                  const isActive = activeChatId === chat.id;
                  return (
                    <div
                      key={chat.id}
                      className={`group relative flex items-center rounded-md transition-colors ${
                        isActive ? 'bg-white/[0.1] text-white' : 'text-zinc-300/90 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectChat(chat.id)}
                        title={chat.title}
                        className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span className="truncate">{chat.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteChat(chat.id);
                        }}
                        title="Supprimer la discussion"
                        aria-label={`Supprimer la discussion ${chat.title}`}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 mr-1 rounded text-zinc-500 hover:text-red-400 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Bottom user profile row */}
        <div ref={accountRef} className="relative px-2.5 py-2.5 border-t border-white/[0.06] shrink-0">
          {accountOpen && (
            <div className="absolute bottom-full left-2.5 right-2.5 mb-2 rounded-xl bg-[#131418] border border-white/12 p-2 shadow-2xl z-50">
              <div className="px-2.5 py-2 border-b border-white/[0.07]">
                {userName && (
                  <p className="text-[12.5px] font-semibold text-white truncate">{userName}</p>
                )}
                <p className="text-[12px] font-medium text-zinc-200 truncate">
                  {userEmail || 'Mode aperçu invité'}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate">
                    {isAuthenticated ? `${course.title} · Bachelor 3e année` : course.title}
                  </span>
                  <span className="tabular-nums shrink-0">{course.lectures.length} modules</span>
                </p>
              </div>
              <div className="pt-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    onOpenCourseModal();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
                >
                  <BookMarked className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Parcourir le programme</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    onResetChats();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Effacer l&apos;historique</span>
                </button>
                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      onSignOut();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] text-red-300 hover:text-red-200 hover:bg-red-500/10 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5 text-red-400" />
                    <span>Se déconnecter</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      onOpenSignIn();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] text-blue-300 hover:text-blue-200 hover:bg-[#2589FF]/15 transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5 text-[#2589FF]" />
                    <span>Connexion universitaire</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setAccountOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-white/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CircleUser className="w-[18px] h-[18px] text-zinc-300 shrink-0 stroke-[1.7]" />
              <span className="text-[12.5px] text-zinc-300 truncate">
                {userEmail || 'Connexion académique'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                title={serverReady ? 'Serveur tuteur connecté' : 'Vérification du serveur'}
                className={`w-2 h-2 rounded-full ${
                  serverReady === false ? 'bg-amber-500' : 'bg-[#2589FF]'
                }`}
              />
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
            </div>
          </button>
        </div>

        {/* Desktop right-edge resize handle */}
        {isOpen && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Redimensionner le panneau latéral"
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={MAX_WIDTH}
            aria-valuenow={sidebarWidth}
            title="Glisser pour redimensionner (double-clic pour réinitialiser)"
            onPointerDown={handleResizeStart}
            onDoubleClick={handleResizeDoubleClick}
            onKeyDown={handleResizeKeyDown}
            className="hidden md:flex group/resize absolute top-0 -right-[3px] bottom-0 w-[6px] z-20 cursor-col-resize items-center justify-center focus-visible:outline-none"
          >
            <div
              className={`w-[2px] h-full transition-colors duration-150 ${
                isResizing
                  ? 'bg-[#2589FF]'
                  : 'bg-transparent group-hover/resize:bg-white/25 group-focus-visible/resize:bg-[#2589FF]'
              }`}
            />
            <div
              className={`absolute top-1/2 -translate-y-1/2 w-[4px] h-8 rounded-full transition-opacity duration-150 ${
                isResizing
                  ? 'bg-[#2589FF] opacity-100'
                  : 'bg-zinc-400/80 opacity-0 group-hover/resize:opacity-100 group-focus-visible/resize:opacity-100'
              }`}
            />
          </div>
        )}
      </aside>
    </>
  );
};
