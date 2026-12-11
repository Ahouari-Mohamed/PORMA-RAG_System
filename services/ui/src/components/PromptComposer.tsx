import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowUp,
  ChevronDown,
  Cpu,
  LayoutGrid,
  Mic,
  MicOff,
  Plus,
  Square,
  X,
} from 'lucide-react';
import {
  ChatAttachment,
  Lecture,
  ProviderId,
  ProviderInfo,
} from '../types';
import { processUploadedFiles } from '../utils/fileUtils';
import { FileCard } from './FileCard';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const PROVIDER_OPTIONS: { id: ProviderId; label: string; hint: string }[] = [
  { id: 'ollama', label: 'Ollama', hint: 'qwen2.5:3b (Local)' },
  { id: 'groq', label: 'Groq', hint: 'openai/gpt-oss-20b' },
  { id: 'gemini', label: 'Gemini', hint: 'gemini-3.5-flash' },
  { id: 'openrouter', label: 'OpenRouter', hint: 'openrouter/free' },
];

interface PromptComposerProps {
  placeholder: string;
  lectures: Lecture[];
  selectedLecture: Lecture | null;
  provider: ProviderId;
  providersRefreshKey?: number;
  isStreaming?: boolean;
  showModulePicker?: boolean;
  formClassName?: string;
  onChangeLecture?: (lectureId: string | null) => void;
  onChangeProvider: (provider: ProviderId) => void;
  onSubmit: (prompt: string, attachments: ChatAttachment[], provider: ProviderId) => void;
  onStopStreaming?: () => void;
}

function getProviderBadge(info?: ProviderInfo): {
  label: string;
  dotClass: string;
  badgeClass: string;
} {
  if (!info) {
    return {
      label: 'Disponible',
      dotClass: 'bg-zinc-400',
      badgeClass: 'bg-white/[0.06] text-zinc-400 border-white/10',
    };
  }
  if (info.needs_key && !info.configured) {
    return {
      label: 'Clé API absente',
      dotClass: 'bg-zinc-500',
      badgeClass: 'bg-zinc-800/80 text-zinc-400 border-white/10',
    };
  }
  if (info.status === 'open') {
    return {
      label: `Pause · ${info.retry_after_s}s`,
      dotClass: 'bg-red-400',
      badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30',
    };
  }
  if (info.status === 'degraded') {
    const details: string[] = [];
    if (info.failures > 0) details.push(`${info.failures} err`);
    if (info.in_flight >= 2) details.push(`${info.in_flight} actifs`);
    return {
      label: details.length > 0 ? `Sous tension · ${details.join(', ')}` : 'Sous tension',
      dotClass: 'bg-amber-400 animate-pulse',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  return {
    label: 'Prêt',
    dotClass: 'bg-emerald-400',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  };
}

export const PromptComposer: React.FC<PromptComposerProps> = ({
  placeholder,
  lectures,
  selectedLecture,
  provider,
  providersRefreshKey = 0,
  isStreaming = false,
  showModulePicker = true,
  formClassName = 'mt-4 w-full',
  onChangeLecture,
  onChangeProvider,
  onSubmit,
  onStopStreaming,
}) => {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [providerStatuses, setProviderStatuses] = useState<Record<string, ProviderInfo>>({});
  const [isListening, setIsListening] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const moduleMenuRef = useRef<HTMLDivElement>(null);
  const providerMenuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const fetchProviders = async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/providers', { signal });
      if (!res.ok) return;
      const data = (await res.json()) as { providers?: ProviderInfo[] };
      if (!Array.isArray(data.providers)) return;
      const next: Record<string, ProviderInfo> = {};
      for (const item of data.providers) {
        if (item?.id) next[item.id] = item;
      }
      setProviderStatuses(next);
    } catch {
      // Keep last known or static provider options if gateway status is temporarily unreachable
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchProviders(controller.signal);
    return () => controller.abort();
  }, [providersRefreshKey]);

  useEffect(() => {
    if (!providerMenuOpen) return;
    const controller = new AbortController();
    void fetchProviders(controller.signal);
    return () => controller.abort();
  }, [providerMenuOpen]);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  // Auto-resize textarea height
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (moduleMenuRef.current && !moduleMenuRef.current.contains(target)) {
        setModuleMenuOpen(false);
      }
      if (providerMenuRef.current && !providerMenuRef.current.contains(target)) {
        setProviderMenuOpen(false);
      }
    }
    if (moduleMenuOpen || providerMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [moduleMenuOpen, providerMenuOpen]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const handleFilesAdded = async (files: FileList | File[]) => {
    setUploadError(null);
    const { attachments: nextFiles, errors } = await processUploadedFiles(
      files,
      attachments.length
    );
    if (nextFiles.length > 0) {
      setAttachments((prev) => [...prev, ...nextFiles]);
    }
    if (errors.length > 0) {
      setUploadError(errors[0]);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await handleFilesAdded(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleFilesAdded(e.dataTransfer.files);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items || []);
    const pastedFiles = items
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);

    if (pastedFiles.length > 0) {
      e.preventDefault();
      await handleFilesAdded(pastedFiles);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    setUploadError(null);
  };

  const toggleVoiceInput = () => {
    if (!speechSupported) return;
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as Record<string, new () => SpeechRecognitionInstance>;
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const recognition = new SpeechRec();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'fr-FR';

    recognition.onresult = (event) => {
      const transcriptParts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        transcriptParts.push(event.results[i][0].transcript);
      }
      const spoken = transcriptParts.join(' ').trim();
      if (spoken) {
        setText((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const canSubmit = !isStreaming && (text.trim().length > 0 || attachments.length > 0);

  const triggerSubmit = () => {
    if (!canSubmit) return;
    const finalPrompt =
      text.trim() ||
      `Analyse ${attachments.map((a) => a.name).join(', ')} et résume les notions clés.`;
    const outgoingAttachments = [...attachments];
    setText('');
    setAttachments([]);
    setUploadError(null);
    onSubmit(finalPrompt, outgoingAttachments, provider);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerSubmit();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      triggerSubmit();
    }
  };

  const activeProviderMeta =
    PROVIDER_OPTIONS.find((p) => p.id === provider) || PROVIDER_OPTIONS[0];
  const activeProviderStatus = providerStatuses[activeProviderMeta.id];
  const activeBadge = getProviderBadge(activeProviderStatus);
  const anyProviderStressed = Object.values(providerStatuses).some(
    (p) => p.status === 'degraded' || p.status === 'open'
  );

  return (
    <form onSubmit={handleFormSubmit} className={formClassName}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`relative flex flex-col rounded-[20px] bg-[#16171B]/95 border transition-colors shadow-[0_8px_32px_rgba(0,0,0,0.35)] ${
          isDragging
            ? 'border-[#2589FF] bg-[#141926]/95'
            : 'border-white/[0.09] focus-within:border-white/22'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileInputChange}
          accept=".pdf,.doc,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.py,.java,.kt,.kts,.sql,.html,.htm,.css,.js,.jsx,.ts,.tsx,.xml,.yaml,.yml,.log,image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          aria-hidden="true"
        />

        {/* Drag-and-drop overlay prompt */}
        {isDragging && (
          <div className="absolute inset-0 z-10 rounded-[20px] bg-[#0F172A]/85 backdrop-blur-xs flex items-center justify-center pointer-events-none">
            <span className="text-[13.5px] font-medium text-blue-200">
              Déposez un PDF, Word, image, code ou des notes pour les joindre
            </span>
          </div>
        )}

        {/* Multi-line textarea */}
        <div className="px-4 pt-3.5 pb-2.5">
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder}
            aria-label="Saisissez votre question"
            className="w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-white placeholder:text-zinc-500 focus:outline-none min-h-[44px] max-h-[160px] quri-scrollbar"
          />
        </div>

        {/* Bottom action toolbar inside composer */}
        <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Compact + Upload file button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Joindre un PDF, document Word, image, code ou des notes"
              aria-label="Joindre un fichier"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.07] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
            >
              <Plus className="w-4 h-4" />
            </button>

            {/* Module scope selector */}
            {showModulePicker && onChangeLecture && (
              <div ref={moduleMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setModuleMenuOpen((prev) => !prev);
                    setProviderMenuOpen(false);
                  }}
                  title="Cibler la question sur un module spécifique"
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] ${
                    selectedLecture
                      ? 'text-blue-300 hover:text-blue-200 hover:bg-white/[0.07]'
                      : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0 opacity-85" />
                  <span className="max-w-[140px] truncate">
                    {selectedLecture ? `${selectedLecture.code} ${selectedLecture.title}` : 'Tous les modules'}
                  </span>
                  <ChevronDown className="w-3 h-3 opacity-70" />
                </button>

                {moduleMenuOpen && (
                  <div className="absolute left-0 bottom-full mb-2 w-[260px] max-h-[280px] overflow-y-auto quri-scrollbar rounded-xl bg-[#13141A] border border-white/12 p-1.5 shadow-2xl z-40">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeLecture(null);
                        setModuleMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] transition-colors ${
                        !selectedLecture
                          ? 'bg-white/10 text-white font-medium'
                          : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      Tous les modules (Bachelor of Excellence)
                    </button>
                    <div className="my-1 border-t border-white/[0.07]" />
                    {lectures.map((lec) => (
                      <button
                        key={lec.id}
                        type="button"
                        onClick={() => {
                          onChangeLecture(lec.id);
                          setModuleMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] truncate transition-colors ${
                          selectedLecture?.id === lec.id
                            ? 'bg-white/10 text-white font-medium'
                            : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        {lec.code} {lec.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* LLM Provider selector (right toolbar cluster) */}
            <div ref={providerMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProviderMenuOpen((prev) => !prev);
                  setModuleMenuOpen(false);
                }}
                title={`Choisir le fournisseur LLM (${activeProviderMeta.label} · ${activeBadge.label})`}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-zinc-300 hover:text-white hover:bg-white/[0.07] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
              >
                <Cpu className="w-3.5 h-3.5 text-[#2589FF]" />
                <span>{activeProviderMeta.label}</span>
                {activeProviderStatus && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${activeBadge.dotClass}`}
                    aria-hidden="true"
                  />
                )}
                {(activeProviderStatus?.status === 'degraded' ||
                  activeProviderStatus?.status === 'open') && (
                  <span
                    className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${activeBadge.badgeClass}`}
                  >
                    {activeProviderStatus.status === 'open' ? 'Pause' : 'Tension'}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>

              {providerMenuOpen && (
                <div className="absolute right-0 bottom-full mb-2 w-[280px] rounded-xl bg-[#13141A] border border-white/12 p-1.5 shadow-2xl z-40">
                  {PROVIDER_OPTIONS.map((opt) => {
                    const liveInfo = providerStatuses[opt.id];
                    const badge = getProviderBadge(liveInfo);
                    const modelHint = liveInfo?.default_model || opt.hint;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onChangeProvider(opt.id);
                          setProviderMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors ${
                          provider === opt.id
                            ? 'bg-white/10 text-white'
                            : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${badge.dotClass}`} />
                            <span>{opt.label}</span>
                          </span>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border whitespace-nowrap ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <div className="mt-0.5 pl-3.5 text-[11px] text-zinc-400 truncate">
                          {modelHint}
                        </div>
                      </button>
                    );
                  })}
                  {anyProviderStressed && (
                    <div className="mt-1 pt-1.5 px-2.5 pb-1 border-t border-white/[0.07] text-[10.5px] text-zinc-400 leading-snug">
                      Basculement automatique (Groq → Gemini → OpenRouter → Ollama) en cas de panne ou de délai dépassé.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Voice dictation button */}
            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={isListening ? 'Arrêter la dictée vocale' : 'Dicter la question'}
                aria-label={isListening ? 'Arrêter la dictée vocale' : 'Dicter la question'}
                className={`inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] ${
                  isListening
                    ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}

            {/* Submit / Stop CTA */}
            {isStreaming && onStopStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Arrêter la réponse"
                title="Arrêter la génération"
                className="w-8 h-8 rounded-full flex items-center justify-center bg-zinc-200 text-zinc-950 hover:bg-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                aria-label="Envoyer la question"
                disabled={!canSubmit}
                className="w-8 h-8 rounded-full flex items-center justify-center bg-[#2589FF] text-white hover:bg-[#1D78EB] disabled:bg-[#2589FF]/45 disabled:text-white/70 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
              >
                <ArrowUp className="w-[17px] h-[17px] stroke-[2.2]" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Horizontal white fanned card tray below the composer */}
      {attachments.length > 0 && (
        <div className="mt-2 pt-3 pb-3 px-2 flex items-center -space-x-1.5 overflow-x-auto quri-scrollbar">
          {attachments.map((att, index) => (
            <FileCard
              key={att.id}
              attachment={att}
              index={index}
              onRemove={removeAttachment}
            />
          ))}
        </div>
      )}

      {/* Inline upload validation error */}
      {uploadError && (
        <div className="mt-2 px-3 py-1.5 rounded-lg bg-red-950/40 border border-red-500/30 flex items-center justify-between gap-2 text-[12px] text-red-200">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            aria-label="Fermer l'erreur d'importation"
            className="text-red-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </form>
  );
};
