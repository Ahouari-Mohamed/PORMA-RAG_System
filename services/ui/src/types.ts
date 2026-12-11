export interface CourseDocumentInfo {
  file: string;
  chunkCount: number;
  pages: number[];
}

export interface CourseExcerptInfo {
  file: string;
  page: number | null;
  chunkIndex: number;
  text: string;
}

export interface CourseRetrievalAnswer {
  question: string;
  answer: string;
  sources: RagSourceCitation[];
  updatedAt: number;
}

export interface Lecture {
  id: string;
  code: string;
  title: string;
  qdrantCourse: string;
  totalChunks?: number;
  documentCount?: number;
  documents?: Array<string | CourseDocumentInfo>;
  retrievedPreview?: string;
  retrievedExcerpts?: CourseExcerptInfo[];
  lastRetrievalAnswer?: CourseRetrievalAnswer;
  detailsLoaded?: boolean;
  scheduleDate?: string;
  scheduleTime?: string;
}

export interface Course {
  id: string;
  title: string;
  term: string;
  instructor: string;
  lectures: Lecture[];
}

export type ProviderId = 'ollama' | 'groq' | 'gemini' | 'openrouter';

export type ProviderStatusValue = 'healthy' | 'degraded' | 'open';

export interface ProviderInfo {
  id: ProviderId;
  default_model: string;
  needs_key: boolean;
  configured: boolean;
  status: ProviderStatusValue;
  failures: number;
  in_flight: number;
  retry_after_s: number;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'pdf' | 'word' | 'text';
  metaLines?: string[];
  data?: string;
  textContent?: string;
}

export type RagPipelineStepId =
  | 'receiving_question'
  | 'preparing_request'
  | 'searching_documents'
  | 'retrieving_context'
  | 'preparing_prompt'
  | 'generating_answer'
  | 'streaming_response'
  | 'displaying_sources'
  | 'completed';

export type RagStepStatus = 'pending' | 'active' | 'completed' | 'error';

export interface RagPipelineStepState {
  id: RagPipelineStepId;
  label: string;
  description: string;
  status: RagStepStatus;
  detail?: string;
  durationMs?: number;
}

export interface RagSourceCitation {
  id: string;
  documentTitle: string;
  courseName: string;
  courseKey?: string;
  page: string;
  chunkIndex?: number;
  vectorScore?: number;
  rerankScore?: number;
  relevanceScore: number;
  snippet: string;
  sourceType: 'lecture' | 'file' | 'qdrant';
}

export interface RagCompletionMeta {
  provider: string;
  model: string;
  primaryModel: string;
  responseTimeMs: number;
  retrievalTimeMs?: number;
  ttftMs?: number;
  fallbackUsed: boolean;
  chatId?: string | null;
  studentId?: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  attachments?: ChatAttachment[];
  provider?: ProviderId;
  pipelineSteps?: RagPipelineStepState[];
  sources?: RagSourceCitation[];
  completionMeta?: RagCompletionMeta;
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  courseId: string;
  lectureId: string | null;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface ScheduleEvent {
  id: string;
  dateLabel: string;
  timeLabel: string;
  lectureId: string;
  lectureTitle: string;
  courseTitle: string;
  position: 'past' | 'upcoming';
}

export type QuickActionType =
  | 'summarize'
  | 'key_terms'
  | 'check_understanding'
  | 'qcm'
  | 'flashcards';

export type ArtifactType = 'qcm' | 'flashcards' | 'study_sheet' | 'code';

export interface QcmQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndices: number[];
  explanation: string;
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
}

export interface StudySheetSection {
  heading: string;
  bullets: string[];
  code?: string;
}

export interface QcmArtifactData {
  id: string;
  type: 'qcm';
  title: string;
  subtitle?: string;
  questions: QcmQuestion[];
}

export interface FlashcardsArtifactData {
  id: string;
  type: 'flashcards';
  title: string;
  subtitle?: string;
  cards: FlashcardItem[];
}

export interface StudySheetArtifactData {
  id: string;
  type: 'study_sheet';
  title: string;
  subtitle?: string;
  sections: StudySheetSection[];
}

export interface CodeArtifactData {
  id: string;
  type: 'code';
  title: string;
  subtitle?: string;
  language: string;
  code: string;
}

export type PormaArtifact =
  | QcmArtifactData
  | FlashcardsArtifactData
  | StudySheetArtifactData
  | CodeArtifactData;

export interface QcmSavedProgress {
  selectedByQuestion: Record<string, number[]>;
  checkedByQuestion: Record<string, boolean>;
}

