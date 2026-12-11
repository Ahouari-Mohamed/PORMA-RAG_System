import React from 'react';
import {
  BookOpen,
  CheckSquare,
  Code2,
  FileText,
  Layers,
  PanelLeftOpen,
  Star,
  X,
} from 'lucide-react';
import { ChatAttachment, Lecture, QuickActionType, StudyMode } from '../types';
import { PromptComposer } from './PromptComposer';

interface HomeCanvasProps {
  lectures: Lecture[];
  selectedLecture: Lecture | null;
  studyMode: StudyMode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSubmitPrompt: (
    prompt: string,
    actionType?: QuickActionType,
    attachments?: ChatAttachment[],
    studyMode?: StudyMode
  ) => void;
  onChangeLecture: (lectureId: string | null) => void;
  onChangeStudyMode: (mode: StudyMode) => void;
  onClearLecture: () => void;
  onOpenCourseModal: () => void;
}

export const HomeCanvas: React.FC<HomeCanvasProps> = ({
  lectures,
  selectedLecture,
  studyMode,
  sidebarOpen,
  onToggleSidebar,
  onSubmitPrompt,
  onChangeLecture,
  onChangeStudyMode,
  onClearLecture,
  onOpenCourseModal,
}) => {
  const handleQuickAction = (label: string, actionType: QuickActionType) => {
    const scopeSuffix = selectedLecture
      ? ` for ${selectedLecture.code} ${selectedLecture.title}`
      : '';
    onSubmitPrompt(`${label}${scopeSuffix}`, actionType, [], studyMode);
  };

  return (
    <div className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
      {/* Floating sidebar open button when collapsed or on mobile */}
      {!sidebarOpen && (
        <div className="absolute top-3.5 left-4 z-20">
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Open sidebar"
            aria-label="Open sidebar"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111216]/90 border border-white/10 text-zinc-300 hover:text-white hover:border-white/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <PanelLeftOpen className="w-4 h-4 text-white" />
            <span className="text-[13px] font-medium">PORMA</span>
          </button>
        </div>
      )}

      {/* Mobile menu trigger when sidebar is hidden */}
      <div className="md:hidden absolute top-3.5 left-4 z-20">
        {sidebarOpen ? null : (
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Open sidebar"
            aria-label="Open sidebar"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111216]/90 border border-white/10 text-zinc-300 hover:text-white transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4 text-white" />
            <span className="text-[13px] font-medium">PORMA</span>
          </button>
        )}
      </div>

      {/* Main centered workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar flex flex-col px-4 sm:px-6 pt-12 pb-4">
        <div className="w-full max-w-[660px] mx-auto my-auto flex flex-col items-center">
          {/* Active lecture scope bar (only shown when user picks a specific lecture) */}
          {selectedLecture && (
            <div className="mb-4 flex items-center justify-center">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#121318] border border-white/12 text-[12.5px] text-zinc-300">
                <BookOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="truncate max-w-[360px]">
                  {selectedLecture.code} {selectedLecture.title}
                </span>
                <button
                  type="button"
                  onClick={onClearLecture}
                  title="Clear module scope"
                  aria-label="Clear module scope"
                  className="ml-0.5 p-0.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* Primary Headline */}
          <h1 className="text-center text-[26px] sm:text-[30px] font-semibold tracking-tight text-white [text-wrap:balance]">
            What would you like to learn?
          </h1>

          {/* Upgraded prompt & file upload composer */}
          <PromptComposer
            placeholder={
              selectedLecture
                ? `Ask anything about ${selectedLecture.code} ${selectedLecture.title}...`
                : 'Ask anything...'
            }
            lectures={lectures}
            selectedLecture={selectedLecture}
            studyMode={studyMode}
            showModulePicker={true}
            formClassName="mt-6 w-full"
            onChangeLecture={onChangeLecture}
            onChangeStudyMode={onChangeStudyMode}
            onSubmit={(prompt, attachments, mode) =>
              onSubmitPrompt(prompt, undefined, attachments, mode)
            }
          />

          {/* Selected Lecture Topics Preview (when a lecture is selected from sidebar) */}
          {selectedLecture && (
            <div className="mt-5 w-full rounded-xl bg-[#111216]/90 border border-white/[0.09] px-5 py-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-[14px] font-semibold text-white">
                  {selectedLecture.code} {selectedLecture.title}
                </h2>
                <button
                  type="button"
                  onClick={onOpenCourseModal}
                  className="text-[12px] text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Full syllabus
                </button>
              </div>
              <p className="mt-1.5 text-[13px] text-zinc-400 leading-relaxed">
                {selectedLecture.overview}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-zinc-400">
                {selectedLecture.keyTerms.map((term, idx) => (
                  <span key={term} className="inline-flex items-center gap-1.5">
                    {idx > 0 && <span className="text-zinc-600" aria-hidden="true">·</span>}
                    <button
                      type="button"
                      onClick={() =>
                        onSubmitPrompt(
                          `Explain "${term}" in the context of ${selectedLecture.code} ${selectedLecture.title}`,
                          undefined,
                          [],
                          studyMode
                        )
                      }
                      className="text-zinc-300 hover:text-white hover:underline transition-colors"
                    >
                      {term}
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 5-card overlapping curved fanned deck fixed at the bottom of the page */}
      <div className="shrink-0 w-full flex items-end justify-center pt-8 pb-0 px-4 overflow-hidden">
        <div className="flex items-end justify-center -space-x-6 sm:-space-x-3">
          {[
            {
              id: 'summarize',
              title: 'Summarize',
              subtitle: 'Notes & PDFs',
              icon: FileText,
              fanClass: '-rotate-[11deg] translate-y-4 z-10',
              onClick: () =>
                handleQuickAction('Summarize this lecture', 'summarize'),
            },
            {
              id: 'flashcards',
              title: 'Flashcards',
              subtitle: 'Active recall',
              icon: Layers,
              fanClass: '-rotate-[5.5deg] translate-y-2.5 z-20',
              onClick: () =>
                handleQuickAction('Create study flashcards', 'flashcards'),
            },
            {
              id: 'qcm',
              title: 'Practice QCM',
              subtitle: 'Quiz & review',
              icon: CheckSquare,
              fanClass: 'rotate-0 translate-y-1 z-30',
              onClick: () =>
                handleQuickAction('Generate a practice QCM', 'qcm'),
            },
            {
              id: 'key_terms',
              title: 'Key Terms',
              subtitle: 'Core concepts',
              icon: Star,
              fanClass: 'rotate-[5.5deg] translate-y-2.5 z-20',
              onClick: () =>
                handleQuickAction('Explain key terms', 'key_terms'),
            },
            {
              id: 'code_examples',
              title: 'Code & SQL',
              subtitle: 'Worked examples',
              icon: Code2,
              fanClass: 'rotate-[11deg] translate-y-4 z-10',
              onClick: () => {
                const scopeSuffix = selectedLecture
                  ? ` for ${selectedLecture.code} ${selectedLecture.title}`
                  : '';
                onSubmitPrompt(
                  `Walk through worked code and practical examples${scopeSuffix}`,
                  'check_understanding',
                  [],
                  'deep_dive'
                );
              },
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={card.onClick}
                className={`group relative shrink-0 w-[96px] sm:w-[132px] h-[122px] sm:h-[144px] rounded-t-2xl rounded-b-xl bg-[#16171C] border border-white/[0.1] hover:bg-[#1D1F26] hover:border-white/25 p-3 sm:p-3.5 pb-4 sm:pb-5 text-left flex flex-col justify-between shadow-[0_-4px_28px_rgba(0,0,0,0.65)] transition-all duration-200 ease-out origin-bottom hover:rotate-0 hover:-translate-y-3 hover:z-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] focus-visible:rotate-0 focus-visible:-translate-y-3 focus-visible:z-40 ${card.fanClass}`}
              >
                <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/[0.08] border border-white/[0.14] text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                  <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-white stroke-[2]" />
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] sm:text-[13px] font-semibold text-white leading-tight truncate">
                    {card.title}
                  </div>
                  <div className="mt-0.5 text-[10.5px] sm:text-[11.5px] text-zinc-400 leading-tight truncate">
                    {card.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
