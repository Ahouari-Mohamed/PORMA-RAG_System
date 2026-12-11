import React, { useState, useEffect, useRef } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Lightbulb,
  MessageSquarePlus,
  RotateCcw,
  Shuffle,
  X,
  XCircle,
} from 'lucide-react';
import {
  CodeArtifactData,
  FlashcardsArtifactData,
  PormaArtifact,
  QcmArtifactData,
  QcmSavedProgress,
  StudySheetArtifactData,
} from '../types';
import { artifactToMarkdown, getArtifactMetaLabel } from '../utils/artifactParser';

interface ArtifactPanelProps {
  artifact: PormaArtifact;
  allArtifacts: PormaArtifact[];
  qcmProgress?: QcmSavedProgress;
  onUpdateQcmProgress: (artifactId: string, progress: QcmSavedProgress) => void;
  onSelectArtifact: (artifactId: string) => void;
  onAskFollowUp: (prompt: string) => void;
  onClose: () => void;
}

const QcmWorkspace: React.FC<{
  artifact: QcmArtifactData;
  progress: QcmSavedProgress;
  onChangeProgress: (next: QcmSavedProgress) => void;
  onAskFollowUp: (prompt: string) => void;
}> = ({ artifact, progress, onChangeProgress, onAskFollowUp }) => {
  const [currentIdx, setCurrentIdx] = useState(0);

  useEffect(() => {
    setCurrentIdx(0);
  }, [artifact.id]);

  const total = artifact.questions.length;
  const safeIdx = Math.min(currentIdx, Math.max(0, total - 1));
  const question = artifact.questions[safeIdx];

  if (!question) return null;

  const isMultiSelect = question.correctIndices.length > 1;
  const selected = progress.selectedByQuestion[question.id] ?? [];
  const isChecked = Boolean(progress.checkedByQuestion[question.id]);

  const isQuestionCorrect = (qId: string): boolean | null => {
    if (!progress.checkedByQuestion[qId]) return null;
    const q = artifact.questions.find((item) => item.id === qId);
    if (!q) return null;
    const picked = [...(progress.selectedByQuestion[qId] ?? [])].sort((a, b) => a - b);
    const expected = [...q.correctIndices].sort((a, b) => a - b);
    return (
      picked.length === expected.length &&
      picked.every((val, idx) => val === expected[idx])
    );
  };

  let checkedCount = 0;
  let correctCount = 0;
  const missedQuestions: { index: number; question: string }[] = [];

  artifact.questions.forEach((q, idx) => {
    const res = isQuestionCorrect(q.id);
    if (res !== null) {
      checkedCount++;
      if (res) {
        correctCount++;
      } else {
        missedQuestions.push({ index: idx + 1, question: q.question });
      }
    }
  });

  const allCompleted = checkedCount === total && total > 0;
  const scorePercent = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  const toggleOption = (optionIdx: number) => {
    if (isChecked) return;
    let nextSelected: number[];
    if (isMultiSelect) {
      nextSelected = selected.includes(optionIdx)
        ? selected.filter((i) => i !== optionIdx)
        : [...selected, optionIdx];
    } else {
      nextSelected = [optionIdx];
    }
    onChangeProgress({
      ...progress,
      selectedByQuestion: {
        ...progress.selectedByQuestion,
        [question.id]: nextSelected,
      },
    });
  };

  const handleCheckAnswer = () => {
    if (selected.length === 0) return;
    onChangeProgress({
      ...progress,
      checkedByQuestion: {
        ...progress.checkedByQuestion,
        [question.id]: true,
      },
    });
  };

  const handleRetake = () => {
    onChangeProgress({
      selectedByQuestion: {},
      checkedByQuestion: {},
    });
    setCurrentIdx(0);
  };

  const handleExplainMistakes = () => {
    if (missedQuestions.length === 0) return;
    const summaryList = missedQuestions
      .map((m) => `Q${m.index}: "${m.question}"`)
      .join('; ');
    onAskFollowUp(
      `Dans le QCM « ${artifact.title} », j'ai manqué ${summaryList}. Explique-moi en français pourquoi les bonnes réponses sont exactes et comment éviter ces pièges.`
    );
  };

  const currentResult = isQuestionCorrect(question.id);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Progress & score summary strip */}
      <div className="px-5 py-3.5 border-b border-white/[0.07] shrink-0">
        <div className="flex items-center justify-between gap-3 text-[12.5px]">
          <span className="text-zinc-300 font-medium tabular-nums">
            Question {safeIdx + 1} sur {total}
          </span>
          <span className="text-zinc-400 tabular-nums">
            Score : {correctCount} / {checkedCount} vérifié{checkedCount > 1 ? 's' : ''}
          </span>
        </div>

        {/* Question number stepper */}
        <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
          {artifact.questions.map((q, idx) => {
            const qRes = isQuestionCorrect(q.id);
            const active = idx === safeIdx;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentIdx(idx)}
                aria-label={`Aller à la question ${idx + 1}`}
                className={`h-7 min-w-[28px] px-2 rounded-md text-[12px] font-medium tabular-nums border transition-colors ${
                  active
                    ? 'border-[#2589FF] bg-[#2589FF]/20 text-white'
                    : qRes === true
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : qRes === false
                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                    : 'border-white/[0.09] bg-white/[0.03] text-zinc-400 hover:text-white hover:border-white/20'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable question body */}
      <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar px-5 py-5 space-y-5">
        <div>
          <p className="text-[12px] text-zinc-400 mb-1.5">
            {isMultiSelect ? 'Sélectionnez toutes les bonnes réponses' : 'Sélectionnez une réponse'}
          </p>
          <h3 className="text-[15.5px] font-semibold text-white leading-relaxed">
            {question.question}
          </h3>
        </div>

        <div className="space-y-2.5">
          {question.options.map((opt, oIdx) => {
            const letter = String.fromCharCode(65 + oIdx);
            const isPicked = selected.includes(oIdx);
            const isRightOption = question.correctIndices.includes(oIdx);

            let cardStyle =
              'border-white/[0.1] bg-[#13151C] text-zinc-200 hover:bg-[#191C25] hover:border-white/20';
            let badgeText: string | null = null;
            let badgeIcon: React.ReactNode = null;

            if (!isChecked) {
              if (isPicked) {
                cardStyle = 'border-[#2589FF] bg-[#162235] text-white';
                badgeText = 'Sélectionnée';
              }
            } else {
              if (isRightOption) {
                cardStyle = 'border-emerald-500/55 bg-emerald-950/30 text-emerald-100';
                badgeText = isPicked ? 'Exact' : 'Bonne réponse';
                badgeIcon = <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
              } else if (isPicked) {
                cardStyle = 'border-red-500/55 bg-red-950/30 text-red-100';
                badgeText = 'Incorrect';
                badgeIcon = <XCircle className="w-4 h-4 text-red-400 shrink-0" />;
              } else {
                cardStyle = 'border-white/[0.06] bg-[#101218] text-zinc-500';
              }
            }

            return (
              <button
                key={oIdx}
                type="button"
                disabled={isChecked}
                onClick={() => toggleOption(oIdx)}
                className={`w-full min-h-[46px] text-left px-3.5 py-3 rounded-xl border transition-colors flex items-start justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] ${cardStyle}`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-md text-[12px] font-semibold flex items-center justify-center shrink-0 border ${
                      !isChecked && isPicked
                        ? 'bg-[#2589FF] border-[#2589FF] text-white'
                        : isChecked && isRightOption
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : isChecked && isPicked
                        ? 'bg-red-500/20 border-red-400/50 text-red-300'
                        : 'bg-white/[0.04] border-white/[0.1] text-zinc-400'
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="text-[13.5px] leading-relaxed pt-0.5">{opt}</span>
                </div>

                {badgeText && (
                  <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                    {badgeIcon}
                    <span
                      className={`text-[11.5px] font-medium whitespace-nowrap ${
                        isChecked
                          ? isRightOption
                            ? 'text-emerald-300'
                            : 'text-red-300'
                          : 'text-blue-300'
                      }`}
                    >
                      {badgeText}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Explanation reveal once checked */}
        {isChecked && (
          <div className="rounded-xl bg-[#12141B] border border-white/[0.09] p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold">
              {currentResult ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-300">Exact</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-red-400" />
                  <span className="text-red-300">Explication à revoir</span>
                </>
              )}
            </div>
            <p className="text-[13.5px] text-zinc-300 leading-relaxed">
              {question.explanation}
            </p>
          </div>
        )}

        {/* Completion summary card */}
        {allCompleted && (
          <div className="rounded-xl bg-[#131620] border border-white/[0.11] p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[14px] font-semibold text-white">QCM terminé</div>
                <div className="text-[12.5px] text-zinc-400 mt-0.5 tabular-nums">
                  Score final : {correctCount} / {total} ({scorePercent}%)
                </div>
              </div>
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[12.5px] font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Recommencer</span>
              </button>
            </div>

            {missedQuestions.length > 0 && (
              <button
                type="button"
                onClick={handleExplainMistakes}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#2589FF] hover:bg-[#1D78E8] text-[13px] font-medium text-white transition-colors"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Demander à PORMA d&apos;expliquer les erreurs ({missedQuestions.length})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom QCM controls */}
      <div className="px-5 py-3.5 border-t border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          disabled={safeIdx === 0}
          onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.08] disabled:opacity-40 disabled:pointer-events-none text-[12.5px] font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Précédent</span>
        </button>

        <div className="flex items-center gap-2">
          {!isChecked ? (
            <button
              type="button"
              disabled={selected.length === 0}
              onClick={handleCheckAnswer}
              className="px-4 py-2 rounded-lg bg-[#2589FF] hover:bg-[#1D78E8] disabled:bg-white/10 disabled:text-zinc-500 text-[12.5px] font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              Vérifier
            </button>
          ) : safeIdx < total - 1 ? (
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => Math.min(total - 1, i + 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-[12.5px] font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span>Question suivante</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[12.5px] font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Refaire le QCM</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const FlashcardsWorkspace: React.FC<{
  artifact: FlashcardsArtifactData;
}> = ({ artifact }) => {
  const [cards, setCards] = useState(artifact.cards);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [masteredIds, setMasteredIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setCards(artifact.cards);
    setIndex(0);
    setFlipped(false);
    setShowHint(false);
    setMasteredIds({});
  }, [artifact.id, artifact.cards]);

  const card = cards[index];
  if (!card) return null;

  const masteredCount = Object.values(masteredIds).filter(Boolean).length;

  const handleShuffle = () => {
    const next = [...cards];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setCards(next);
    setIndex(0);
    setFlipped(false);
    setShowHint(false);
  };

  const goCard = (delta: number) => {
    const nextIdx = (index + delta + cards.length) % cards.length;
    setIndex(nextIdx);
    setFlipped(false);
    setShowHint(false);
  };

  const markStatus = (mastered: boolean) => {
    setMasteredIds((prev) => ({ ...prev, [card.id]: mastered }));
    if (index < cards.length - 1) {
      goCard(1);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
        <div className="text-[12.5px] text-zinc-300 tabular-nums">
          Carte {index + 1} sur {cards.length} · Maîtrisées {masteredCount}/{cards.length}
        </div>
        <button
          type="button"
          onClick={handleShuffle}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.08] text-[12px] text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Shuffle className="w-3.5 h-3.5" />
          <span>Mélanger</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar px-5 py-6 flex flex-col justify-center">
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          className="w-full min-h-[250px] rounded-2xl bg-[#13151C] border border-white/[0.11] hover:border-white/[0.22] p-6 text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
        >
          <div className="flex items-center justify-between gap-3 text-[12px] text-zinc-400">
            <span>{flipped ? 'Réponse' : 'Question'}</span>
            <span>{masteredIds[card.id] ? 'Maîtrisée' : 'Cliquer pour retourner'}</span>
          </div>

          <div className="my-6 text-[16px] leading-relaxed font-medium text-white">
            {flipped ? card.back : card.front}
          </div>

          <div className="flex items-center justify-between gap-2 text-[12px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" />
              <span>{flipped ? 'Voir la question' : 'Afficher la réponse'}</span>
            </span>
          </div>
        </button>

        {!flipped && card.hint && (
          <div className="mt-3">
            {showHint ? (
              <div className="rounded-xl bg-[#12141B] border border-white/[0.08] px-3.5 py-2.5 text-[12.5px] text-zinc-300">
                Indice : {card.hint}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowHint(true)}
                className="inline-flex items-center gap-1.5 text-[12.5px] text-zinc-400 hover:text-white transition-colors"
              >
                <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                <span>Afficher l&apos;indice</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="px-5 py-3.5 border-t border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => goCard(-1)}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.08] text-[12.5px] text-zinc-200 transition-colors whitespace-nowrap shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Préc.</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => markStatus(false)}
            className="px-3 py-2 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[12.5px] font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
          >
            À revoir
          </button>
          <button
            type="button"
            onClick={() => markStatus(true)}
            className="px-3 py-2 rounded-lg bg-[#2589FF] hover:bg-[#1D78E8] text-[12.5px] font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            Acquis
          </button>
        </div>

        <button
          type="button"
          onClick={() => goCard(1)}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.08] text-[12.5px] text-zinc-200 transition-colors whitespace-nowrap shrink-0"
        >
          <span>Suiv.</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

const StudySheetWorkspace: React.FC<{ artifact: StudySheetArtifactData }> = ({
  artifact,
}) => {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar px-5 py-5 space-y-5">
      {artifact.subtitle && (
        <p className="text-[13px] text-zinc-400 leading-relaxed">{artifact.subtitle}</p>
      )}
      {artifact.sections.map((section, idx) => (
        <div
          key={idx}
          className="rounded-xl bg-[#12141B] border border-white/[0.08] p-4 space-y-2.5"
        >
          <h3 className="text-[14px] font-semibold text-white">{section.heading}</h3>
          {section.bullets.length > 0 && (
            <ul className="space-y-1.5 text-[13.5px] text-zinc-300 leading-relaxed list-disc pl-4">
              {section.bullets.map((b, bIdx) => (
                <li key={bIdx}>{b}</li>
              ))}
            </ul>
          )}
          {section.code && (
            <pre className="mt-2 rounded-lg bg-[#0B0C10] border border-white/[0.07] p-3 overflow-x-auto text-[12.5px] font-mono text-zinc-200">
              <code>{section.code}</code>
            </pre>
          )}
        </div>
      ))}
    </div>
  );
};

const CodeWorkspace: React.FC<{ artifact: CodeArtifactData }> = ({ artifact }) => {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar p-5">
      <div className="rounded-xl overflow-hidden border border-white/[0.09] bg-[#0B0C10]">
        <div className="px-3.5 py-2 border-b border-white/[0.07] bg-white/[0.02] text-[12px] font-mono text-zinc-400">
          {artifact.language}
        </div>
        <pre className="p-4 overflow-x-auto text-[13px] font-mono text-zinc-200 leading-relaxed">
          <code>{artifact.code}</code>
        </pre>
      </div>
    </div>
  );
};

export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({
  artifact,
  allArtifacts,
  qcmProgress,
  onUpdateQcmProgress,
  onSelectArtifact,
  onAskFollowUp,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    }
    if (switcherOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [switcherOpen]);

  const handleCopy = async () => {
    const content =
      artifact.type === 'code' ? artifact.code : artifactToMarkdown(artifact);
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleDownload = () => {
    const content =
      artifact.type === 'code' ? artifact.code : artifactToMarkdown(artifact);
    const ext =
      artifact.type === 'code'
        ? artifact.language === 'python'
          ? 'py'
          : artifact.language === 'kotlin'
          ? 'kt'
          : artifact.language === 'java'
          ? 'java'
          : artifact.language === 'sql'
          ? 'sql'
          : 'txt'
        : 'md';
    const slug = artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'porma-artifact'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="Espace d'artefact"
      className="fixed inset-0 z-40 md:static md:w-[450px] lg:w-[500px] xl:w-[540px] flex flex-col bg-[#0C0D12]/98 md:bg-[#0C0D12]/90 backdrop-blur-md border-l border-white/[0.08] shrink-0 min-h-0"
    >
      {/* Artifact workspace header */}
      <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div ref={switcherRef} className="relative min-w-0 flex-1">
          {allArtifacts.length > 1 ? (
            <button
              type="button"
              onClick={() => setSwitcherOpen((prev) => !prev)}
              className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.05] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-white truncate">
                  {artifact.title}
                </div>
                <div className="text-[11.5px] text-zinc-400 truncate tabular-nums">
                  {getArtifactMetaLabel(artifact)}
                </div>
              </div>
              <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
            </button>
          ) : (
            <div className="px-1 min-w-0">
              <div className="text-[13.5px] font-semibold text-white truncate">
                {artifact.title}
              </div>
              <div className="text-[11.5px] text-zinc-400 truncate tabular-nums">
                {getArtifactMetaLabel(artifact)}
              </div>
            </div>
          )}

          {switcherOpen && allArtifacts.length > 1 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 rounded-xl bg-[#13141B] border border-white/12 p-1.5 shadow-2xl z-50 max-h-[260px] overflow-y-auto quri-scrollbar">
              {allArtifacts.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectArtifact(item.id);
                    setSwitcherOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors ${
                    item.id === artifact.id
                      ? 'bg-white/10 text-white'
                      : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <div className="text-[12.5px] font-medium truncate">{item.title}</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {getArtifactMetaLabel(item)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            title="Copier l'artefact"
            aria-label="Copier l'artefact"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-[12px] text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copier</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            title="Télécharger l'artefact"
            aria-label="Télécharger l'artefact"
            className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-zinc-300 hover:text-white transition-colors"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Fermer le panneau d'artefact"
            aria-label="Fermer le panneau d'artefact"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex flex-col">
        {artifact.type === 'qcm' && (
          <QcmWorkspace
            artifact={artifact}
            progress={
              qcmProgress ?? { selectedByQuestion: {}, checkedByQuestion: {} }
            }
            onChangeProgress={(next) => onUpdateQcmProgress(artifact.id, next)}
            onAskFollowUp={onAskFollowUp}
          />
        )}
        {artifact.type === 'flashcards' && (
          <FlashcardsWorkspace artifact={artifact} />
        )}
        {artifact.type === 'study_sheet' && (
          <StudySheetWorkspace artifact={artifact} />
        )}
        {artifact.type === 'code' && <CodeWorkspace artifact={artifact} />}
      </div>
    </aside>
  );
};
