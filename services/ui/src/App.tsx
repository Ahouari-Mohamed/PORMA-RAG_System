/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { COURSE_DATA } from './data/courseData';
import {
  ChatAttachment,
  ChatMessage,
  ChatThread,
  Lecture,
  QuickActionType,
  RagCompletionMeta,
  RagPipelineStepId,
  RagSourceCitation,
  RagStepStatus,
  StudyMode,
} from './types';
import { Sidebar } from './components/Sidebar';
import { HomeCanvas } from './components/HomeCanvas';
import { ChatView } from './components/ChatView';
import { CourseModal } from './components/CourseModal';
import { AuthScreen } from './components/AuthScreen';
import { useAuth } from './context/AuthContext';
import {
  applyRagStepUpdate,
  createInitialRagSteps,
} from './constants/ragPipeline';

const STORAGE_KEY_PREFIX = 'quri_chats_v2';

const LEGACY_SEED_IDS = new Set([
  'chat-1',
  'chat-2',
  'chat-3',
  'chat-qcm-demo',
]);

function getStorageKey(userId?: string | null): string {
  return userId ? `${STORAGE_KEY_PREFIX}_${userId}` : STORAGE_KEY_PREFIX;
}

function loadStoredChats(storageKey: string): ChatThread[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as ChatThread[];
    if (Array.isArray(parsed)) {
      return parsed.filter((c) => c && !LEGACY_SEED_IDS.has(c.id));
    }
    return [];
  } catch {
    return [];
  }
}

export default function App() {
  const {
    student,
    loading: authLoading,
    guestPreview,
    exitGuestPreview,
    signOut,
    getAccessToken,
  } = useAuth();

  const chatStorageKey = getStorageKey(student?.id);
  const [chats, setChats] = useState<ChatThread[]>(() => loadStoredChats(chatStorageKey));
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [selectedLectureId, setSelectedLectureId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [studyMode, setStudyMode] = useState<StudyMode>('standard');

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setChats(loadStoredChats(chatStorageKey));
    setActiveChatId(null);
  }, [chatStorageKey]);

  useEffect(() => {
    try {
      const compactChats = chats.map((chat) => ({
        ...chat,
        messages: chat.messages.map((msg) => ({
          ...msg,
          attachments: msg.attachments?.map((att) => ({
            id: att.id,
            name: att.name,
            mimeType: att.mimeType,
            size: att.size,
            kind: att.kind,
            metaLines: att.metaLines,
            textContent:
              att.textContent && att.textContent.length > 4000
                ? att.textContent.slice(0, 4000)
                : att.textContent,
          })),
        })),
      }));
      localStorage.setItem(chatStorageKey, JSON.stringify(compactChats));
    } catch {
      // Ignore storage quota errors
    }
  }, [chats, chatStorageKey]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (active) {
          setServerReady(Boolean(data?.ok && data?.configured));
        }
      })
      .catch(() => {
        if (active) setServerReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  const selectedLecture =
    COURSE_DATA.lectures.find((l) => l.id === selectedLectureId) || null;

  const activeChatLecture = activeChat?.lectureId
    ? COURSE_DATA.lectures.find((l) => l.id === activeChat.lectureId) || null
    : null;

  const streamAssistantReply = useCallback(
    async (
      chatId: string,
      historyMessages: ChatMessage[],
      assistantMsgId: string,
      lecture: Lecture | null,
      actionType: QuickActionType | 'chat' = 'chat',
      mode: StudyMode = 'standard'
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);

      const updateAssistantMessage = (updater: (msg: ChatMessage) => ChatMessage) => {
        setChats((prev) =>
          prev.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  updatedAt: Date.now(),
                  messages: chat.messages.map((m) =>
                    m.id === assistantMsgId ? updater(m) : m
                  ),
                }
              : chat
          )
        );
      };

      try {
        const accessToken = getAccessToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }

        const response = await fetch('/api/chat', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            courseTitle: COURSE_DATA.title,
            actionType,
            studyMode: mode,
            lecture: lecture
              ? {
                  code: lecture.code,
                  title: lecture.title,
                  overview: lecture.overview,
                  topics: lecture.topics,
                  keyTerms: lecture.keyTerms,
                }
              : null,
            messages: historyMessages.map((m) => ({
              role: m.role,
              content: m.content,
              attachments: m.attachments?.map((att) => ({
                name: att.name,
                mimeType: att.mimeType,
                kind: att.kind,
                data: att.data,
                textContent: att.textContent,
              })),
            })),
          }),
        });

        if (!response.ok) {
          let errorText = `Request failed with status ${response.status}`;
          try {
            const errJson = await response.json();
            if (errJson?.error) errorText = errJson.error;
          } catch {
            // Keep HTTP status message
          }
          updateAssistantMessage((m) => ({
            ...m,
            pipelineSteps: applyRagStepUpdate(
              m.pipelineSteps,
              'preparing_request',
              'error',
              errorText
            ),
            error: errorText,
          }));
          setIsStreaming(false);
          return;
        }

        const reader = response.body?.getReader();
        if (!reader) {
          updateAssistantMessage((m) => ({
            ...m,
            pipelineSteps: applyRagStepUpdate(
              m.pipelineSteps,
              'streaming_response',
              'error',
              'No response stream received from server.'
            ),
            error: 'No response stream received from server.',
          }));
          setIsStreaming(false);
          return;
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n\n');
          buffer = lines.pop() ?? '';

          for (const block of lines) {
            const trimmed = block.trim();
            if (!trimmed.startsWith('data:')) continue;
            const jsonStr = trimmed.slice(5).trim();
            if (!jsonStr) continue;

            try {
              const evt = JSON.parse(jsonStr) as
                | {
                    type: 'step';
                    step: RagPipelineStepId;
                    status: RagStepStatus;
                    detail?: string;
                  }
                | { type: 'sources'; sources: RagSourceCitation[] }
                | { type: 'meta'; meta: RagCompletionMeta }
                | { type: 'delta'; text?: string }
                | { type: 'error'; error?: string }
                | { type: 'done' };

              if (evt.type === 'step') {
                updateAssistantMessage((m) => ({
                  ...m,
                  pipelineSteps: applyRagStepUpdate(
                    m.pipelineSteps,
                    evt.step,
                    evt.status,
                    evt.detail
                  ),
                }));
              } else if (evt.type === 'sources') {
                updateAssistantMessage((m) => ({
                  ...m,
                  sources: evt.sources,
                }));
              } else if (evt.type === 'meta') {
                updateAssistantMessage((m) => ({
                  ...m,
                  completionMeta: evt.meta,
                }));
              } else if (evt.type === 'delta' && evt.text) {
                updateAssistantMessage((m) => ({
                  ...m,
                  content: m.content + evt.text,
                }));
              } else if (evt.type === 'error' && evt.error) {
                updateAssistantMessage((m) => ({
                  ...m,
                  error: evt.error,
                }));
              }
            } catch {
              // Ignore malformed partial SSE chunk
            }
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to reach PORMA tutor service.';
        updateAssistantMessage((m) => {
          const active = m.pipelineSteps?.find((s) => s.status === 'active')?.id || 'preparing_request';
          return {
            ...m,
            pipelineSteps: applyRagStepUpdate(m.pipelineSteps, active, 'error', message),
            error: message,
          };
        });
      } finally {
        setIsStreaming(false);
      }
    },
    [getAccessToken]
  );

  const handleStartChat = useCallback(
    (
      prompt: string,
      actionType?: QuickActionType,
      overrideLecture?: Lecture | null,
      attachments: ChatAttachment[] = [],
      mode: StudyMode = studyMode
    ) => {
      const effectiveLecture =
        overrideLecture !== undefined
          ? overrideLecture
          : actionType
          ? selectedLecture ?? COURSE_DATA.lectures[0] ?? null
          : selectedLecture;

      const initialSteps = applyRagStepUpdate(
        applyRagStepUpdate(
          createInitialRagSteps(),
          'receiving_question',
          'completed',
          attachments.length > 0
            ? `Captured question + ${attachments.length} file${attachments.length === 1 ? '' : 's'}`
            : 'Captured user prompt'
        ),
        'preparing_request',
        'active',
        `${effectiveLecture ? `${effectiveLecture.code} ${effectiveLecture.title}` : 'All modules'} · Google Gemini`
      );

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        content: prompt,
        attachments: attachments.length > 0 ? attachments : undefined,
        studyMode: mode,
        createdAt: Date.now(),
      };
      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: '',
        pipelineSteps: initialSteps,
        createdAt: Date.now() + 1,
      };

      const newChat: ChatThread = {
        id: `chat-${Date.now()}`,
        title: prompt,
        courseId: COURSE_DATA.id,
        lectureId: effectiveLecture?.id ?? null,
        messages: [userMsg, assistantMsg],
        updatedAt: Date.now(),
      };

      setChats((prev) => [newChat, ...prev]);
      setActiveChatId(newChat.id);
      if (effectiveLecture) {
        setSelectedLectureId(effectiveLecture.id);
      }

      void streamAssistantReply(
        newChat.id,
        [userMsg],
        assistantMsg.id,
        effectiveLecture,
        actionType ?? 'chat',
        mode
      );
    },
    [selectedLecture, studyMode, streamAssistantReply]
  );

  const handleSendMessageInActiveChat = useCallback(
    (content: string, attachments: ChatAttachment[] = [], mode: StudyMode = studyMode) => {
      if (!activeChat || isStreaming) return;

      const validHistory = activeChat.messages.filter((m) => !m.error);
      const initialSteps = applyRagStepUpdate(
        applyRagStepUpdate(
          createInitialRagSteps(),
          'receiving_question',
          'completed',
          attachments.length > 0
            ? `Captured question + ${attachments.length} file${attachments.length === 1 ? '' : 's'}`
            : 'Captured user prompt'
        ),
        'preparing_request',
        'active',
        `${activeChatLecture ? `${activeChatLecture.code} ${activeChatLecture.title}` : 'All modules'} · ${validHistory.length + 1} msgs`
      );

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        content,
        attachments: attachments.length > 0 ? attachments : undefined,
        studyMode: mode,
        createdAt: Date.now(),
      };
      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: '',
        pipelineSteps: initialSteps,
        createdAt: Date.now() + 1,
      };

      const nextHistory = [...validHistory, userMsg];

      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChat.id
            ? {
                ...c,
                messages: [...c.messages, userMsg, assistantMsg],
                updatedAt: Date.now(),
              }
            : c
        )
      );

      void streamAssistantReply(
        activeChat.id,
        nextHistory,
        assistantMsg.id,
        activeChatLecture,
        'chat',
        mode
      );
    },
    [activeChat, activeChatLecture, isStreaming, studyMode, streamAssistantReply]
  );

  const handleRetryLast = useCallback(() => {
    if (!activeChat || isStreaming) return;
    const msgs = activeChat.messages;
    if (msgs.length < 2) return;
    const lastMsg = msgs[msgs.length - 1];
    if (lastMsg.role !== 'assistant') return;

    const historyWithoutLast = msgs.slice(0, -1).filter((m) => !m.error);
    if (historyWithoutLast.length === 0) return;

    const initialSteps = applyRagStepUpdate(
      applyRagStepUpdate(
        createInitialRagSteps(),
        'receiving_question',
        'completed',
        'Captured user prompt'
      ),
      'preparing_request',
      'active',
      `${activeChatLecture ? `${activeChatLecture.code} ${activeChatLecture.title}` : 'All modules'} · Retry`
    );

    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChat.id
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === lastMsg.id
                  ? {
                      ...m,
                      content: '',
                      error: undefined,
                      sources: undefined,
                      completionMeta: undefined,
                      pipelineSteps: initialSteps,
                    }
                  : m
              ),
            }
          : c
      )
    );

    void streamAssistantReply(
      activeChat.id,
      historyWithoutLast,
      lastMsg.id,
      activeChatLecture,
      'chat',
      studyMode
    );
  }, [activeChat, activeChatLecture, isStreaming, studyMode, streamAssistantReply]);

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const handleNewChat = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setActiveChatId(null);
  };

  const handleSelectLecture = (lecture: Lecture) => {
    setSelectedLectureId((prev) => (prev === lecture.id ? null : lecture.id));
    setActiveChatId(null);
  };

  const handleSelectChat = (chatId: string) => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setActiveChatId(chatId);
    const target = chats.find((c) => c.id === chatId);
    if (target) {
      setSelectedLectureId(target.lectureId);
    }
  };

  const handleDeleteChat = (chatId: string) => {
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    if (activeChatId === chatId) {
      setActiveChatId(null);
    }
  };

  const handleChangeChatLecture = (lectureId: string | null) => {
    if (!activeChat) return;
    setSelectedLectureId(lectureId);
    setChats((prev) =>
      prev.map((c) => (c.id === activeChat.id ? { ...c, lectureId } : c))
    );
  };

  const handleResetChats = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setChats([]);
    setActiveChatId(null);
    setSelectedLectureId(null);
  };

  if (authLoading) {
    return (
      <div className="h-full w-full bg-dot-matrix text-[#F4F4F5] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-[13.5px] text-zinc-400">
          <span className="w-2 h-2 rounded-full bg-[#2589FF] animate-pulse" />
          <span>Loading PORMA...</span>
        </div>
      </div>
    );
  }

  if (!student && !guestPreview) {
    return <AuthScreen />;
  }

  return (
    <div className="h-full w-full overflow-hidden flex bg-dot-matrix text-[#F4F4F5]">
      <Sidebar
        course={COURSE_DATA}
        selectedLectureId={selectedLectureId}
        activeChatId={activeChatId}
        chats={chats}
        isOpen={sidebarOpen}
        serverReady={serverReady}
        userEmail={student?.email ?? null}
        userName={student?.fullName ?? null}
        isAuthenticated={Boolean(student)}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        onNewChat={handleNewChat}
        onSelectLecture={handleSelectLecture}
        onSelectChat={handleSelectChat}
        onDeleteChat={handleDeleteChat}
        onOpenCourseModal={() => setCourseModalOpen(true)}
        onResetChats={handleResetChats}
        onGoHome={() => {
          setActiveChatId(null);
          setSelectedLectureId(null);
        }}
        onSignOut={() => {
          abortControllerRef.current?.abort();
          setIsStreaming(false);
          void signOut();
        }}
        onOpenSignIn={() => {
          abortControllerRef.current?.abort();
          setIsStreaming(false);
          exitGuestPreview();
        }}
      />

      <main className="flex-1 flex flex-col min-w-0 min-h-0">
        {activeChat ? (
          <ChatView
            chat={activeChat}
            course={COURSE_DATA}
            lecture={activeChatLecture}
            studyMode={studyMode}
            isStreaming={isStreaming}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onSendMessage={handleSendMessageInActiveChat}
            onStopStreaming={handleStopStreaming}
            onRetryLast={handleRetryLast}
            onChangeLecture={handleChangeChatLecture}
            onChangeStudyMode={setStudyMode}
            onNewChat={handleNewChat}
          />
        ) : (
          <HomeCanvas
            lectures={COURSE_DATA.lectures}
            selectedLecture={selectedLecture}
            studyMode={studyMode}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onSubmitPrompt={(prompt, actionType, attachments, mode) =>
              handleStartChat(prompt, actionType, undefined, attachments, mode)
            }
            onChangeLecture={(lectureId) => setSelectedLectureId(lectureId)}
            onChangeStudyMode={setStudyMode}
            onClearLecture={() => setSelectedLectureId(null)}
            onOpenCourseModal={() => setCourseModalOpen(true)}
          />
        )}
      </main>

      {courseModalOpen && (
        <CourseModal
          course={COURSE_DATA}
          selectedLectureId={selectedLectureId}
          onClose={() => setCourseModalOpen(false)}
          onSelectLecture={(lecture) => {
            setSelectedLectureId(lecture.id);
            setActiveChatId(null);
          }}
          onStartPromptForLecture={(lecture, prompt) =>
            handleStartChat(prompt, 'summarize', lecture)
          }
        />
      )}
    </div>
  );
}
