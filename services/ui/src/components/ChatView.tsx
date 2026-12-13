import React, { useState, useRef, useEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Copy,
  PanelLeftOpen,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import {
  ChatAttachment,
  ChatThread,
  Course,
  Lecture,
  PormaArtifact,
  ProviderId,
  QcmSavedProgress,
} from '../types';
import { PromptComposer } from './PromptComposer';
import { FileCard } from './FileCard';
import { ArtifactCard, ArtifactLoadingCard } from './ArtifactCard';
import { ArtifactPanel } from './ArtifactPanel';
import { RagPipelineTracker, RagSourcesFooter } from './RagRetrievalProcess';
import {
  extractArtifactsFromMessages,
  parseMessageSegments,
} from '../utils/artifactParser';

const QCM_PROGRESS_KEY = 'porma_qcm_progress_v1';

function loadQcmProgress(): Record<string, QcmSavedProgress> {
  try {
    const raw = localStorage.getItem(QCM_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, QcmSavedProgress>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

interface ChatViewProps {
  chat: ChatThread;
  course: Course;
  lecture: Lecture | null;
  studentName?: string | null;
  provider: ProviderId;
  providersRefreshKey?: number;
  isStreaming: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSendMessage: (content: string, attachments?: ChatAttachment[], provider?: ProviderId) => void;
  onStopStreaming: () => void;
  onRetryLast: () => void;
  onChangeLecture: (lectureId: string | null) => void;
  onChangeProvider: (provider: ProviderId) => void;
  onNewChat: () => void;
}

const CodeBlock: React.FC<{ children?: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => {
  const [copied, setCopied] = useState(false);
  const text = String(children ?? '').replace(/\n$/, '');
  const isBlock = Boolean(className) || text.includes('\n');

  if (!isBlock) {
    return <code className={className}>{children}</code>;
  }

  const lang = className?.replace('language-', '') || 'code';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-white/[0.09] bg-[#0C0D11]">
      <div className="flex items-center justify-between px-3.5 py-1.5 border-b border-white/[0.07] bg-white/[0.02]">
        <span className="text-[11px] font-mono text-zinc-400">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Copié</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copier</span>
            </>
          )}
        </button>
      </div>
      <pre className="!m-0 !border-0 !rounded-none !bg-transparent p-3.5 overflow-x-auto text-[13px]">
        <code className={className}>{text}</code>
      </pre>
    </div>
  );
};

const USER_AVATAR_SRC = '/assets/Cute_White_Cartoon_Avatar_Icon_31972c97.png';
const ASSISTANT_AVATAR_SRC = '/assets/Friendly_Professor_Portrait_Icon_f81ebe8a.png';

interface PersonaAvatarProps {
  src: string;
  alt: string;
  fallback: string;
}

const PersonaAvatar: React.FC<PersonaAvatarProps> = ({ src, alt, fallback }) => {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      title={alt}
      aria-label={alt}
      className="w-11 h-11 bg-transparent flex items-center justify-center shrink-0 mt-0.5"
    >
      {imgError ? (
        <span className="text-[12px] font-semibold tracking-tight text-zinc-200 select-none">
          {fallback}
        </span>
      ) : (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-contain mix-blend-screen"
        />
      )}
    </div>
  );
};

export const ChatView: React.FC<ChatViewProps> = ({
  chat,
  course,
  lecture,
  studentName = null,
  provider,
  providersRefreshKey = 0,
  isStreaming,
  sidebarOpen,
  onToggleSidebar,
  onSendMessage,
  onStopStreaming,
  onRetryLast,
  onChangeProvider,
}) => {
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [qcmProgressMap, setQcmProgressMap] = useState<Record<string, QcmSavedProgress>>(
    loadQcmProgress
  );

  const allArtifacts = useMemo(
    () => extractArtifactsFromMessages(chat.messages),
    [chat.messages]
  );

  const prevChatIdRef = useRef<string>(chat.id);
  const prevArtifactIdsRef = useRef<string[]>(allArtifacts.map((a) => a.id));

  // Persist QCM answers locally
  useEffect(() => {
    try {
      localStorage.setItem(QCM_PROGRESS_KEY, JSON.stringify(qcmProgressMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [qcmProgressMap]);

  // Auto-open the latest artifact when switching chats or when a new artifact completes streaming
  useEffect(() => {
    const currentIds = allArtifacts.map((a) => a.id);

    if (prevChatIdRef.current !== chat.id) {
      prevChatIdRef.current = chat.id;
      prevArtifactIdsRef.current = currentIds;
      setActiveArtifactId(currentIds.length > 0 ? currentIds[currentIds.length - 1] : null);
      return;
    }

    const newlyAdded = currentIds.filter((id) => !prevArtifactIdsRef.current.includes(id));
    if (newlyAdded.length > 0) {
      setActiveArtifactId(newlyAdded[newlyAdded.length - 1]);
    } else if (activeArtifactId && !currentIds.includes(activeArtifactId)) {
      setActiveArtifactId(currentIds.length > 0 ? currentIds[currentIds.length - 1] : null);
    }
    prevArtifactIdsRef.current = currentIds;
  }, [chat.id, allArtifacts, activeArtifactId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.messages.length, chat.messages[chat.messages.length - 1]?.content]);

  const activeArtifact: PormaArtifact | null =
    allArtifacts.find((a) => a.id === activeArtifactId) ?? null;

  const lastMessage = chat.messages[chat.messages.length - 1];
  const showFollowUps =
    !isStreaming && lastMessage?.role === 'assistant' && !lastMessage.error;

  const handleUpdateQcmProgress = (artifactId: string, next: QcmSavedProgress) => {
    setQcmProgressMap((prev) => ({
      ...prev,
      [artifactId]: next,
    }));
  };

  return (
    <div className="relative flex-1 flex min-w-0 min-h-0">
      {/* Main conversation column */}
      <div className="relative flex-1 flex flex-col min-w-0 min-h-0">
        {/* Background glow: blue, top right */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            background:
              'radial-gradient(ellipse 65% 60% at 100% 0%, rgba(37,137,255,0.20), transparent 70%)',
          }}
        />
        {/* Background glow: warm red, bottom left */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            background:
              'radial-gradient(ellipse 60% 55% at 0% 100%, rgba(225,80,60,0.16), transparent 70%)',
          }}
        />
        {!sidebarOpen && (
          <div className="absolute top-3.5 left-4 z-20">
            <button
              type="button"
              onClick={onToggleSidebar}
              title="Ouvrir le panneau latéral"
              aria-label="Ouvrir le panneau latéral"
              className="p-1.5 rounded-lg bg-[#121318]/90 border border-white/10 text-zinc-300 hover:text-white transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Scrollable conversation thread */}
        <div className="relative z-10 flex-1 min-h-0 overflow-y-auto quri-scrollbar px-4 sm:px-6 py-6">
          <div className="max-w-[740px] mx-auto space-y-6">
            {chat.messages.map((msg, index) => {
              const isUser = msg.role === 'user';
              const isLast = index === chat.messages.length - 1;

              if (isUser) {
                return (
                  <div key={msg.id} className="flex items-start justify-end gap-3.5">
                    <div className="flex flex-col items-end gap-2 max-w-[85%] min-w-0">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap justify-end items-center gap-2 pt-1 pb-1">
                          {msg.attachments.map((att, idx) => (
                            <FileCard key={att.id} attachment={att} index={idx} />
                          ))}
                        </div>
                      )}
                      <div className="rounded-2xl bg-[#181A20] border border-white/[0.1] px-4 py-3 text-[14.5px] leading-relaxed text-zinc-100 whitespace-pre-wrap">
                        {msg.content}
                      </div>
                    </div>
                    <PersonaAvatar
                      src={USER_AVATAR_SRC}
                      alt={studentName || 'Étudiant'}
                      fallback={
                        studentName
                          ? studentName
                              .split(/\s+/)
                              .filter(Boolean)
                              .slice(0, 2)
                              .map((p) => p[0]?.toUpperCase() || '')
                              .join('')
                          : 'ET'
                      }
                    />
                  </div>
                );
              }

              const segments = msg.content ? parseMessageSegments(msg.id, msg.content) : [];

              return (
                <div key={msg.id} className="flex items-start gap-3">
                  <PersonaAvatar src={ASSISTANT_AVATAR_SRC} alt="Professeur PORMA" fallback="PR" />

                  <div className="flex-1 min-w-0">
                    {msg.pipelineSteps && msg.pipelineSteps.length > 0 && (
                      <RagPipelineTracker
                        steps={msg.pipelineSteps}
                        completionMeta={msg.completionMeta}
                        isStreaming={isLast && isStreaming}
                      />
                    )}

                    {msg.error ? (
                      <div className="rounded-xl bg-red-950/35 border border-red-500/30 px-4 py-3 text-[13.5px] text-red-200 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <span>{msg.error}</span>
                        </div>
                        <button
                          type="button"
                          onClick={onRetryLast}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/30 text-[12px] font-medium text-red-100 transition-colors shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Réessayer</span>
                        </button>
                      </div>
                    ) : segments.length > 0 ? (
                      <div>
                        {segments
                          .filter((seg) => seg.kind === 'text')
                          .map((seg, sIdx) => (
                            <div key={`text-${sIdx}`} className="quri-markdown">
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  code: ({ className, children }) => (
                                    <CodeBlock className={className}>{children}</CodeBlock>
                                  ),
                                  pre: ({ children }) => <>{children}</>,
                                }}
                              >
                                {seg.content}
                              </ReactMarkdown>
                            </div>
                          ))}

                        {segments
                          .filter((seg) => seg.kind !== 'text')
                          .map((seg, sIdx) => {
                            if (seg.kind === 'artifact') {
                              return (
                                <ArtifactCard
                                  key={seg.artifact.id}
                                  artifact={seg.artifact}
                                  isActive={activeArtifact?.id === seg.artifact.id}
                                  onOpen={(art) => setActiveArtifactId(art.id)}
                                />
                              );
                            }
                            return (
                              <ArtifactLoadingCard
                                key={`loading-${sIdx}`}
                                artifactType={seg.artifactType}
                                title={seg.title}
                              />
                            );
                          })}

                        <RagSourcesFooter
                          sources={msg.sources}
                          completionMeta={msg.completionMeta}
                        />
                      </div>
                    ) : (
                      isLast &&
                      isStreaming &&
                      (!msg.pipelineSteps || msg.pipelineSteps.length === 0) && (
                        <div className="py-1.5 flex items-center gap-2 text-[13px] text-zinc-400">
                          <span>Analyse des notes de cours...</span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              );
            })}

            {/* Contextual follow-up prompts */}
            {showFollowUps && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onSendMessage(
                      'Génère un artefact QCM interactif de 20 questions en français sur ce sujet.'
                    )
                  }
                  className="px-3 py-1 rounded-full bg-[#121318] border border-white/[0.09] text-[12px] text-zinc-300 hover:text-white hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
                >
                  Générer un QCM
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendMessage(
                      'Crée un artefact Flashcards interactif de 10 cartes en français sur ces notions clés.'
                    )
                  }
                  className="px-3 py-1 rounded-full bg-[#121318] border border-white/[0.09] text-[12px] text-zinc-300 hover:text-white hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
                >
                  Flashcards
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendMessage(
                      'Crée une fiche de révision concise en français résumant les formules, règles et pièges.'
                    )
                  }
                  className="px-3 py-1 rounded-full bg-[#121318] border border-white/[0.09] text-[12px] text-zinc-300 hover:text-white hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
                >
                  Fiche de révision
                </button>
                <button
                  type="button"
                  onClick={() => onSendMessage('Donne-moi un exemple concret en Python ou SQL en français.')}
                  className="px-3 py-1 rounded-full bg-[#121318] border border-white/[0.09] text-[12px] text-zinc-300 hover:text-white hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
                >
                  Exemple de code
                </button>
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Bottom docked composer */}
        <div className="relative z-10 px-4 sm:px-6 pb-5 pt-2 shrink-0">
          <div className="max-w-[740px] mx-auto">
            <PromptComposer
              placeholder={
                lecture
                  ? `Approfondir ${lecture.code} ${lecture.title}, demander un QCM ou déposer un fichier...`
                  : 'Poser une question de suivi, demander un QCM ou joindre un fichier...'
              }
              lectures={course.lectures}
              selectedLecture={lecture}
              provider={provider}
              providersRefreshKey={providersRefreshKey}
              isStreaming={isStreaming}
              showModulePicker={false}
              formClassName="w-full"
              onChangeProvider={onChangeProvider}
              onSubmit={(content, attachments, selectedProvider) =>
                onSendMessage(content, attachments, selectedProvider)
              }
              onStopStreaming={onStopStreaming}
            />
          </div>
        </div>
      </div>

      {/* Right-hand interactive artifact panel */}
      {activeArtifact && (
        <ArtifactPanel
          artifact={activeArtifact}
          allArtifacts={allArtifacts}
          qcmProgress={qcmProgressMap[activeArtifact.id]}
          onUpdateQcmProgress={handleUpdateQcmProgress}
          onSelectArtifact={(id) => setActiveArtifactId(id)}
          onAskFollowUp={(prompt) => onSendMessage(prompt)}
          onClose={() => setActiveArtifactId(null)}
        />
      )}
    </div>
  );
};
