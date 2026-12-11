export interface Lecture {
  id: string;
  code: string;
  title: string;
  overview: string;
  topics: string[];
  keyTerms: string[];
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

export type StudyMode = 'standard' | 'concise' | 'deep_dive' | 'exam_prep';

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
}

export interface RagSourceCitation {
  id: string;
  documentTitle: string;
  courseName: string;
  page: string;
  relevanceScore: number;
  snippet: string;
  sourceType: 'lecture' | 'file' | 'qdrant';
}

export interface RagCompletionMeta {
  provider: string;
  model: string;
  primaryModel: string;
  responseTimeMs: number;
  fallbackUsed: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  attachments?: ChatAttachment[];
  studyMode?: StudyMode;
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

