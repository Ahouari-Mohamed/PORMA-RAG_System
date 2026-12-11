/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  COURSE_DATA,
  LiveCourseOverview,
  mergeLiveCoursesWithReferences,
} from './data/courseData';
import {
  ChatAttachment,
  ChatMessage,
  ChatThread,
  Course,
  CourseDocumentInfo,
  CourseExcerptInfo,
  Lecture,
  ProviderId,
  QuickActionType,
  RagCompletionMeta,
  RagPipelineStepId,
  RagSourceCitation,
  RagStepStatus,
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

function createChatUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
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
  const [course, setCourse] = useState<Course>(COURSE_DATA);
  const [loadingModuleKey, setLoadingModuleKey] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatThread[]>(() => loadStoredChats(chatStorageKey));
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [selectedLectureId, setSelectedLectureId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [provider, setProvider] = useState<ProviderId>('ollama');
  const [providersRefreshKey, setProvidersRefreshKey] = useState(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const loadedCourseDetailsRef = useRef<Set<string>>(new Set());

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

    fetch('/api/courses')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { courses?: LiveCourseOverview[] } | null) => {
        if (!active || !data || !Array.isArray(data.courses)) return;
        setCourse((prev) => ({
          ...prev,
          lectures: mergeLiveCoursesWithReferences(prev.lectures, data.courses!),
        }));
      })
      .catch(() => {
        // Keep course key references when retrieval is temporarily unreachable
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedLecture =
    course.lectures.find((l) => l.id === selectedLectureId) || null;

  const activeChat = chats.find((c) => c.id === activeChatId) || null;

  const activeChatLecture = activeChat?.lectureId
    ? course.lectures.find((l) => l.id === activeChat.lectureId) || null
    : null;

  useEffect(() => {
    if (!selectedLecture) return;
    const courseKey = selectedLecture.qdrantCourse;
    if (!courseKey || loadedCourseDetailsRef.current.has(courseKey)) return;

    let active = true;
    loadedCourseDetailsRef.current.add(courseKey);
    setLoadingModuleKey(courseKey);

    fetch(`/api/courses/${encodeURIComponent(courseKey)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            course?: string;
            total_chunks?: number;
            document_count?: number;
            documents?: Array<{ file: string; chunk_count: number; pages: number[] }>;
            excerpts?: Array<{ file: string; page: number | null; chunk_index: number; text: string }>;
          } | null
        ) => {
          if (!active || !data) {
            if (active && !data) loadedCourseDetailsRef.current.delete(courseKey);
            return;
          }
          const docs: CourseDocumentInfo[] = Array.isArray(data.documents)
            ? data.documents.map((d) => ({
                file: d.file,
                chunkCount: d.chunk_count,
                pages: Array.isArray(d.pages) ? d.pages : [],
              }))
            : [];
          const excerpts: CourseExcerptInfo[] = Array.isArray(data.excerpts)
            ? data.excerpts.map((ex) => ({
                file: ex.file,
                page: ex.page ?? null,
                chunkIndex: ex.chunk_index ?? 0,
                text: ex.text,
              }))
            : [];

          setCourse((prev) => ({
            ...prev,
            lectures: prev.lectures.map((lec) =>
              lec.qdrantCourse === courseKey
                ? {
                    ...lec,
                    totalChunks: data.total_chunks ?? lec.totalChunks,
                    documentCount: data.document_count ?? docs.length,
                    documents: docs,
                    retrievedExcerpts: excerpts,
                    retrievedPreview: excerpts[0]?.text || lec.retrievedPreview,
                    detailsLoaded: true,
                  }
                : lec
            ),
          }));
        }
      )
      .catch(() => {
        loadedCourseDetailsRef.current.delete(courseKey);
      })
      .finally(() => {
        if (active) setLoadingModuleKey((prev) => (prev === courseKey ? null : prev));
      });

    return () => {
      active = false;
    };
  }, [selectedLecture]);

  const streamAssistantReply = useCallback(
    async (
      chatId: string,
      historyMessages: ChatMessage[],
      assistantMsgId: string,
      lecture: Lecture | null,
      actionType: QuickActionType | 'chat' = 'chat',
      selectedProvider: ProviderId = 'ollama'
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

        const latestUserMessage = [...historyMessages].reverse().find((m) => m.role === 'user');
        if (!latestUserMessage) {
          setIsStreaming(false);
          return;
        }
        const latestUserIdx = historyMessages.lastIndexOf(latestUserMessage);
        const priorHistory = historyMessages
          .slice(0, latestUserIdx)
          .filter((m) => !m.error && m.content.trim().length > 0)
          .map((m) => ({
            role: m.role,
            content: m.content,
          }));

        let accumulatedAnswer = '';
        let latestSources: RagSourceCitation[] = [];

        const response = await fetch('/api/chat', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            question: latestUserMessage.content,
            course: lecture?.qdrantCourse ?? null,
            top_k: 3,
            provider: selectedProvider,
            actionType,
            history: priorHistory,
            attachments: (latestUserMessage.attachments ?? []).map((att) => ({
              name: att.name,
              mimeType: att.mimeType,
              kind: att.kind,
              ...(att.textContent !== undefined ? { textContent: att.textContent } : {}),
              ...(att.data !== undefined ? { data: att.data } : {}),
            })),
            chat_id: chatId,
            student_id: student?.id ?? null,
          }),
        });

        if (!response.ok) {
          let errorText = `La requête a échoué (statut ${response.status})`;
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
              'Aucun flux de réponse reçu du serveur.'
            ),
            error: 'Aucun flux de réponse reçu du serveur.',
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
                    durationMs?: number;
                  }
                | { type: 'sources'; sources: RagSourceCitation[] }
                | { type: 'meta'; meta: RagCompletionMeta }
                | { type: 'delta' | 'token'; text?: string }
                | { type: 'error'; error?: string; message?: string }
                | { type: 'done' };

              if (evt.type === 'step') {
                updateAssistantMessage((m) => ({
                  ...m,
                  pipelineSteps: applyRagStepUpdate(
                    m.pipelineSteps,
                    evt.step,
                    evt.status,
                    evt.detail,
                    evt.durationMs
                  ),
                }));
              } else if (evt.type === 'sources') {
                latestSources = Array.isArray(evt.sources) ? evt.sources : [];
                updateAssistantMessage((m) => ({
                  ...m,
                  sources: latestSources,
                }));
              } else if (evt.type === 'meta') {
                updateAssistantMessage((m) => ({
                  ...m,
                  completionMeta: evt.meta,
                }));
              } else if ((evt.type === 'delta' || evt.type === 'token') && evt.text) {
                accumulatedAnswer += evt.text;
                updateAssistantMessage((m) => ({
                  ...m,
                  content: m.content + evt.text,
                }));
              } else if (evt.type === 'error') {
                const errMsg = evt.error || evt.message || 'Échec de la génération.';
                updateAssistantMessage((m) => ({
                  ...m,
                  error: errMsg,
                }));
              } else if (evt.type === 'done' && lecture && accumulatedAnswer.trim()) {
                setCourse((prev) => ({
                  ...prev,
                  lectures: prev.lectures.map((lec) =>
                    lec.qdrantCourse === lecture.qdrantCourse
                      ? {
                          ...lec,
                          lastRetrievalAnswer: {
                            question: latestUserMessage.content,
                            answer: accumulatedAnswer.trim(),
                            sources: latestSources,
                            updatedAt: Date.now(),
                          },
                        }
                      : lec
                  ),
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
          err instanceof Error ? err.message : 'Impossible de joindre le service tuteur PORMA.';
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
        setProvidersRefreshKey((prev) => prev + 1);
      }
    },
    [getAccessToken, student?.id]
  );

  const handleStartChat = useCallback(
    (
      prompt: string,
      actionType?: QuickActionType,
      overrideLecture?: Lecture | null,
      attachments: ChatAttachment[] = [],
      selectedProvider: ProviderId = provider
    ) => {
      const effectiveLecture =
        overrideLecture !== undefined
          ? overrideLecture
          : actionType
          ? selectedLecture ?? course.lectures[0] ?? null
          : selectedLecture;

      const initialSteps = applyRagStepUpdate(
        createInitialRagSteps(),
        'receiving_question',
        'active',
        'Envoi vers la passerelle PORMA...'
      );

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        content: prompt,
        attachments: attachments.length > 0 ? attachments : undefined,
        provider: selectedProvider,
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
        id: createChatUuid(),
        title: prompt,
        courseId: course.id,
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
        selectedProvider
      );
    },
    [course.id, course.lectures, selectedLecture, provider, streamAssistantReply]
  );

  const handleSendMessageInActiveChat = useCallback(
    (content: string, attachments: ChatAttachment[] = [], selectedProvider: ProviderId = provider) => {
      if (!activeChat || isStreaming) return;

      const validHistory = activeChat.messages.filter((m) => !m.error);
      const initialSteps = applyRagStepUpdate(
        createInitialRagSteps(),
        'receiving_question',
        'active',
        'Envoi vers la passerelle PORMA...'
      );

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        content,
        attachments: attachments.length > 0 ? attachments : undefined,
        provider: selectedProvider,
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
        selectedProvider
      );
    },
    [activeChat, activeChatLecture, isStreaming, provider, streamAssistantReply]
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
      createInitialRagSteps(),
      'receiving_question',
      'active',
      'Nouvelle tentative vers la passerelle PORMA...'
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
      provider
    );
  }, [activeChat, activeChatLecture, isStreaming, provider, streamAssistantReply]);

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
          <span>Chargement de PORMA...</span>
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
        course={course}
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
            course={course}
            lecture={activeChatLecture}
            studentName={student?.fullName ?? null}
            provider={provider}
            providersRefreshKey={providersRefreshKey}
            isStreaming={isStreaming}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onSendMessage={handleSendMessageInActiveChat}
            onStopStreaming={handleStopStreaming}
            onRetryLast={handleRetryLast}
            onChangeLecture={handleChangeChatLecture}
            onChangeProvider={setProvider}
            onNewChat={handleNewChat}
          />
        ) : (
          <HomeCanvas
            lectures={course.lectures}
            selectedLecture={selectedLecture}
            loadingModuleKey={loadingModuleKey}
            provider={provider}
            providersRefreshKey={providersRefreshKey}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onSubmitPrompt={(prompt, actionType, attachments, selectedProvider) =>
              handleStartChat(prompt, actionType, undefined, attachments, selectedProvider)
            }
            onChangeLecture={(lectureId) => setSelectedLectureId(lectureId)}
            onChangeProvider={setProvider}
            onClearLecture={() => setSelectedLectureId(null)}
            onOpenCourseModal={() => setCourseModalOpen(true)}
          />
        )}
      </main>

      {courseModalOpen && (
        <CourseModal
          course={course}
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
