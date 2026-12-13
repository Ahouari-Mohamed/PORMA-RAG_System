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
import { ChatAttachment, Lecture, ProviderId, QuickActionType } from '../types';
import { PromptComposer } from './PromptComposer';

interface HomeCanvasProps {
  lectures: Lecture[];
  selectedLecture: Lecture | null;
  loadingModuleKey?: string | null;
  provider: ProviderId;
  providersRefreshKey?: number;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSubmitPrompt: (
    prompt: string,
    actionType?: QuickActionType,
    attachments?: ChatAttachment[],
    provider?: ProviderId
  ) => void;
  onChangeLecture: (lectureId: string | null) => void;
  onChangeProvider: (provider: ProviderId) => void;
  onClearLecture: () => void;
  onOpenCourseModal: () => void;
}

export const HomeCanvas: React.FC<HomeCanvasProps> = ({
  lectures,
  selectedLecture,
  loadingModuleKey = null,
  provider,
  providersRefreshKey = 0,
  sidebarOpen,
  onToggleSidebar,
  onSubmitPrompt,
  onChangeLecture,
  onChangeProvider,
  onClearLecture,
  onOpenCourseModal,
}) => {
  const handleQuickAction = (label: string, actionType: QuickActionType) => {
    const scopeSuffix = selectedLecture
      ? ` pour ${selectedLecture.code} ${selectedLecture.title}`
      : '';
    onSubmitPrompt(`${label}${scopeSuffix}`, actionType, [], provider);
  };

  return (
    <div className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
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

      {/* Floating sidebar open button when collapsed or on mobile */}
      {!sidebarOpen && (
        <div className="absolute top-3.5 left-4 z-20">
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Ouvrir le panneau latéral"
            aria-label="Ouvrir le panneau latéral"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111216]/90 border border-white/10 text-zinc-300 hover:text-white hover:border-white/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mobile menu trigger when sidebar is hidden */}
      <div className="md:hidden absolute top-3.5 left-4 z-20">
        {sidebarOpen ? null : (
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Ouvrir le panneau latéral"
            aria-label="Ouvrir le panneau latéral"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111216]/90 border border-white/10 text-zinc-300 hover:text-white transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4 text-white" />
            <span className="text-[13px] font-medium">PORMA</span>
          </button>
        )}
      </div>

      {/* Main centered workspace */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto quri-scrollbar flex flex-col px-4 sm:px-6 pt-12 pb-4">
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
                  title="Effacer le filtre du module"
                  aria-label="Effacer le filtre du module"
                  className="ml-0.5 p-0.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* Primary Headline */}
          <h1 className="text-center text-[26px] sm:text-[30px] font-semibold tracking-tight text-white [text-wrap:balance]">
            Que souhaitez-vous apprendre aujourd&apos;hui ?
          </h1>

          {/* Upgraded prompt & file upload composer */}
          <PromptComposer
            placeholder={
              selectedLecture
                ? `Posez une question sur ${selectedLecture.code} ${selectedLecture.title}...`
                : 'Posez votre question...'
            }
            lectures={lectures}
            selectedLecture={selectedLecture}
            provider={provider}
            providersRefreshKey={providersRefreshKey}
            showModulePicker={true}
            formClassName="mt-6 w-full"
            onChangeLecture={onChangeLecture}
            onChangeProvider={onChangeProvider}
            onSubmit={(prompt, attachments, selectedProvider) =>
              onSubmitPrompt(prompt, undefined, attachments, selectedProvider)
            }
          />

          {/* Selected Lecture Live Qdrant Preview (when a lecture is selected from sidebar) */}
          {selectedLecture && (
            <div className="mt-5 w-full rounded-xl bg-[#111216]/90 border border-white/[0.09] px-5 py-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-[14px] font-semibold text-white truncate">
                    {selectedLecture.code} {selectedLecture.title}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 font-mono text-[11px] text-zinc-300 shrink-0">
                    {selectedLecture.qdrantCourse}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenCourseModal}
                  className="text-[12px] text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Programme complet
                </button>
              </div>

              {loadingModuleKey === selectedLecture.qdrantCourse ? (
                <p className="mt-2 text-[12.5px] text-zinc-400">
                  Interrogation de Qdrant pour « {selectedLecture.qdrantCourse} »...
                </p>
              ) : (
                <>
                  <div className="mt-1.5 text-[12px] text-zinc-400 tabular-nums">
                    {typeof selectedLecture.totalChunks === 'number'
                      ? `${selectedLecture.documentCount ?? 0} document(s) · ${selectedLecture.totalChunks} extrait(s) indexé(s) dans Qdrant`
                      : 'Index Qdrant en attente de réponse du service de recherche'}
                  </div>

                  {selectedLecture.lastRetrievalAnswer ? (
                    <div className="mt-2.5 rounded-lg bg-white/[0.03] border border-white/[0.07] px-3 py-2.5">
                      <div className="text-[11px] font-medium text-blue-300">
                        Dernière réponse récupérée · {selectedLecture.lastRetrievalAnswer.question}
                      </div>
                      <p className="mt-1 text-[12.5px] text-zinc-300 leading-relaxed line-clamp-3">
                        {selectedLecture.lastRetrievalAnswer.answer}
                      </p>
                    </div>
                  ) : selectedLecture.retrievedPreview ? (
                    <p className="mt-2 text-[12.5px] text-zinc-400 leading-relaxed line-clamp-3">
                      {selectedLecture.retrievedPreview}
                    </p>
                  ) : null}

                  {Array.isArray(selectedLecture.documents) && selectedLecture.documents.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
                      {selectedLecture.documents.map((doc) => {
                        const fileName = typeof doc === 'string' ? doc : doc.file;
                        const chunkCount = typeof doc === 'string' ? null : doc.chunkCount;
                        return (
                          <button
                            key={fileName}
                            type="button"
                            onClick={() =>
                              onSubmitPrompt(
                                `Résume les notions principales du document « ${fileName} » pour ${selectedLecture.code} ${selectedLecture.title}`,
                                undefined,
                                [],
                                provider
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/20 transition-colors"
                          >
                            <FileText className="w-3 h-3 text-blue-400 shrink-0" />
                            <span className="truncate max-w-[210px]">{fileName}</span>
                            {chunkCount !== null && (
                              <span className="text-[10.5px] text-zinc-500 tabular-nums">
                                ({chunkCount})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 5-card overlapping curved fanned deck fixed at the bottom of the page */}
      <div className="relative z-10 shrink-0 w-full flex items-end justify-center pt-8 pb-0 px-4 overflow-hidden">
        <div className="flex items-end justify-center -space-x-6 sm:-space-x-3">
          {[
            {
              id: 'summarize',
              title: 'Résumer',
              subtitle: 'Notes & PDF',
              icon: FileText,
              fanClass: '-rotate-[11deg] translate-y-4 z-10',
              onClick: () =>
                handleQuickAction('Résume ce cours', 'summarize'),
            },
            {
              id: 'flashcards',
              title: 'Flashcards',
              subtitle: 'Mémorisation',
              icon: Layers,
              fanClass: '-rotate-[5.5deg] translate-y-2.5 z-20',
              onClick: () =>
                handleQuickAction('Crée des flashcards de révision', 'flashcards'),
            },
            {
              id: 'qcm',
              title: 'QCM pratique',
              subtitle: 'Quiz & révision',
              icon: CheckSquare,
              fanClass: 'rotate-0 translate-y-1 z-30',
              onClick: () =>
                handleQuickAction('Génère un QCM d\'entraînement', 'qcm'),
            },
            {
              id: 'key_terms',
              title: 'Notions clés',
              subtitle: 'Concepts essentiels',
              icon: Star,
              fanClass: 'rotate-[5.5deg] translate-y-2.5 z-20',
              onClick: () =>
                handleQuickAction('Explique les notions clés', 'key_terms'),
            },
            {
              id: 'code_examples',
              title: 'Code & SQL',
              subtitle: 'Exemples guidés',
              icon: Code2,
              fanClass: 'rotate-[11deg] translate-y-4 z-10',
              onClick: () => {
                const scopeSuffix = selectedLecture
                  ? ` pour ${selectedLecture.code} ${selectedLecture.title}`
                  : '';
                onSubmitPrompt(
                  `Présente des exemples pratiques de code et d'exercices résolus${scopeSuffix}`,
                  'check_understanding',
                  [],
                  provider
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