import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowUp,
  ChevronDown,
  GraduationCap,
  LayoutGrid,
  Mic,
  MicOff,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { ChatAttachment, Lecture, StudyMode } from '../types';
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

const STUDY_MODE_OPTIONS: { id: StudyMode; label: string; hint: string }[] = [
  { id: 'standard', label: 'Standard', hint: 'Balanced explanation' },
  { id: 'concise', label: 'Concise', hint: 'Short bullet points' },
  { id: 'deep_dive', label: 'Deep Dive', hint: 'Detailed walkthrough & examples' },
  { id: 'exam_prep', label: 'Exam Prep', hint: 'Key formulas, traps & practice' },
];

interface PromptComposerProps {
  placeholder: string;
  lectures: Lecture[];
  selectedLecture: Lecture | null;
  studyMode: StudyMode;
  isStreaming?: boolean;
  showModulePicker?: boolean;
  formClassName?: string;
  onChangeLecture?: (lectureId: string | null) => void;
  onChangeStudyMode: (mode: StudyMode) => void;
  onSubmit: (prompt: string, attachments: ChatAttachment[], studyMode: StudyMode) => void;
  onStopStreaming?: () => void;
}

export const PromptComposer: React.FC<PromptComposerProps> = ({
  placeholder,
  lectures,
  selectedLecture,
  studyMode,
  isStreaming = false,
  showModulePicker = true,
  formClassName = 'mt-4 w-full',
  onChangeLecture,
  onChangeStudyMode,
  onSubmit,
  onStopStreaming,
}) => {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const moduleMenuRef = useRef<HTMLDivElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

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
      if (modeMenuRef.current && !modeMenuRef.current.contains(target)) {
        setModeMenuOpen(false);
      }
    }
    if (moduleMenuOpen || modeMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [moduleMenuOpen, modeMenuOpen]);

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
    recognition.lang = 'en-US';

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
      `Analyze ${attachments.map((a) => a.name).join(', ')} and summarize the key concepts.`;
    const outgoingAttachments = [...attachments];
    setText('');
    setAttachments([]);
    setUploadError(null);
    onSubmit(finalPrompt, outgoingAttachments, studyMode);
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

  const activeModeMeta =
    STUDY_MODE_OPTIONS.find((m) => m.id === studyMode) || STUDY_MODE_OPTIONS[0];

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
              Drop PDF, Word, image, code, or notes to attach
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
            aria-label="Type your question"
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
              title="Attach PDF, Word doc, image, code, or notes"
              aria-label="Attach file"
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
                    setModeMenuOpen(false);
                  }}
                  title="Scope question to a specific module"
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] ${
                    selectedLecture
                      ? 'text-blue-300 hover:text-blue-200 hover:bg-white/[0.07]'
                      : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0 opacity-85" />
                  <span className="max-w-[140px] truncate">
                    {selectedLecture ? `${selectedLecture.code} ${selectedLecture.title}` : 'All modules'}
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
                      All modules (Bachelor of Excellence)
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
            {/* Study mode selector (right toolbar cluster) */}
            <div ref={modeMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setModeMenuOpen((prev) => !prev);
                  setModuleMenuOpen(false);
                }}
                title="Adjust explanation depth and format"
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-zinc-300 hover:text-white hover:bg-white/[0.07] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
              >
                <GraduationCap className="w-3.5 h-3.5 text-[#2589FF]" />
                <span>{activeModeMeta.label}</span>
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>

              {modeMenuOpen && (
                <div className="absolute right-0 bottom-full mb-2 w-[220px] rounded-xl bg-[#13141A] border border-white/12 p-1.5 shadow-2xl z-40">
                  {STUDY_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onChangeStudyMode(opt.id);
                        setModeMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors ${
                        studyMode === opt.id
                          ? 'bg-white/10 text-white'
                          : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <div className="text-[12.5px] font-medium">{opt.label}</div>
                      <div className="text-[11px] text-zinc-400">{opt.hint}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Voice dictation button */}
            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={isListening ? 'Stop voice dictation' : 'Dictate question'}
                aria-label={isListening ? 'Stop voice dictation' : 'Dictate question'}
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
                aria-label="Stop response"
                title="Stop generating"
                className="w-8 h-8 rounded-full flex items-center justify-center bg-zinc-200 text-zinc-950 hover:bg-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                aria-label="Send question"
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
            aria-label="Dismiss upload error"
            className="text-red-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </form>
  );
};
