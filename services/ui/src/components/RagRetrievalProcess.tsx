import React, { useState, useEffect } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  FileText,
  Loader2,
  Search,
} from 'lucide-react';
import {
  RagCompletionMeta,
  RagPipelineStepId,
  RagPipelineStepState,
  RagSourceCitation,
} from '../types';

interface RagPipelineTrackerProps {
  steps: RagPipelineStepState[];
  completionMeta?: RagCompletionMeta;
  isStreaming: boolean;
}

function renderTimelineNode(
  stepId: RagPipelineStepId,
  status: RagPipelineStepState['status']
) {
  if (status === 'error') {
    return <AlertCircle className="w-3.5 h-3.5 text-red-400" />;
  }

  const iconClass =
    status === 'active'
      ? 'w-3.5 h-3.5 text-white'
      : status === 'completed'
      ? 'w-3.5 h-3.5 text-white/85'
      : 'w-3.5 h-3.5 text-white/35';

  switch (stepId) {
    case 'searching_documents':
      return <Search className={iconClass} />;
    case 'retrieving_context':
      return <Database className={iconClass} />;
    case 'preparing_prompt':
      return <FileText className={iconClass} />;
    case 'generating_answer':
      return <Cpu className={iconClass} />;
    case 'completed':
      return status === 'completed' ? (
        <Check className="w-3.5 h-3.5 text-white" />
      ) : (
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            status === 'active'
              ? 'bg-white'
              : 'border border-white/40 bg-transparent'
          }`}
        />
      );
    default:
      return (
        <span
          className={`w-1.5 h-1.5 rounded-full transition-colors duration-200 ${
            status === 'active'
              ? 'bg-white'
              : status === 'completed'
              ? 'bg-white/80'
              : 'border border-white/40 bg-transparent'
          }`}
        />
      );
  }
}

export const RagPipelineTracker: React.FC<RagPipelineTrackerProps> = ({
  steps,
  completionMeta,
  isStreaming,
}) => {
  const isCompleted = steps.some(
    (s) => s.id === 'completed' && s.status === 'completed'
  );
  const hasError = steps.some((s) => s.status === 'error');
  const activeStep = steps.find((s) => s.status === 'active');

  const [expanded, setExpanded] = useState<boolean>(() => !isCompleted || hasError);

  useEffect(() => {
    if (hasError || !isCompleted) {
      setExpanded(true);
    } else {
      setExpanded(false);
    }
  }, [isCompleted, hasError]);

  if (!steps || steps.length === 0) return null;

  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const hasActiveStep = Boolean(activeStep);

  return (
    <div className="mb-4 max-w-[640px] bg-transparent">
      <div className="bg-transparent">
        {/* Transparent minimal header toggle */}
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="group inline-flex items-center gap-2 py-1 text-left text-[12.5px] font-medium text-zinc-400 hover:text-zinc-100 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded"
        >
          <ChevronRight
            className={`w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-200 shrink-0 transition-transform duration-200 ease-out ${
              expanded ? 'rotate-90' : ''
            }`}
          />
          <span className="text-zinc-200">
            {hasError
              ? 'Échec du pipeline RAG'
              : isCompleted
              ? 'Processus de réflexion et de recherche'
              : activeStep
              ? activeStep.label
              : 'Préparation du pipeline RAG'}
          </span>
          {!isCompleted && !hasError && isStreaming && (
            <Loader2 className="w-3 h-3 text-white/80 animate-spin shrink-0" />
          )}
          <span className="text-zinc-600" aria-hidden="true">
            ·
          </span>
          <span className="font-mono text-[11.5px] text-zinc-500 tabular-nums">
            {completedCount}/{steps.length}
            {completionMeta
              ? ` · ${(completionMeta.responseTimeMs / 1000).toFixed(2)}s`
              : ''}
          </span>
        </button>

        {/* Transparent collapsible vertical white-line timeline */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
            expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <ol className="pt-2.5 pb-1" aria-label="Chronologie du pipeline RAG">
              {steps.map((step, idx) => {
                const isActive = step.status === 'active';
                const isDone = step.status === 'completed';
                const isErr = step.status === 'error';
                const isLast = idx === steps.length - 1;

                // Dim previous completed steps while a current step is active
                // so only the current step is spotlighted and animated
                const stepOpacityClass = isErr
                  ? 'opacity-100'
                  : isActive
                  ? 'opacity-100'
                  : isDone
                  ? hasActiveStep
                    ? 'opacity-40'
                    : isLast
                    ? 'opacity-100'
                    : 'opacity-75'
                  : 'opacity-25';

                return (
                  <li
                    key={step.id}
                    className={`relative flex items-stretch gap-3 transition-opacity duration-300 ease-out ${stepOpacityClass}`}
                  >
                    {/* Left white rail + node */}
                    <div className="w-5 flex flex-col items-center shrink-0">
                      <div className="relative w-5 h-5 flex items-center justify-center shrink-0 mt-0.5">
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 rounded-full border border-white/60 rag-pulse-ring"
                          />
                        )}
                        <span className="relative z-10 flex items-center justify-center">
                          {renderTimelineNode(step.id, step.status)}
                        </span>
                      </div>

                      {/* Thin vertical white spine connector */}
                      {!isLast && (
                        <div
                          aria-hidden="true"
                          className="relative w-px flex-1 min-h-[18px] my-1 overflow-hidden bg-white/20"
                        >
                          {isDone && (
                            <div className="absolute inset-0 bg-white/35" />
                          )}
                          {isActive && (
                            <>
                              <div className="absolute inset-0 bg-white/30" />
                              <div className="absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-transparent via-white to-transparent rag-spine-flow" />
                            </>
                          )}
                          {isErr && (
                            <div className="absolute inset-0 bg-red-400/55" />
                          )}
                        </div>
                      )}
                    </div>

                    {/* Step text column directly on transparent canvas */}
                    <div
                      className={`flex-1 min-w-0 pt-0.5 ${
                        isLast ? 'pb-1' : 'pb-3.5'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span
                          className={`text-[13.5px] leading-snug ${
                            isErr
                              ? 'font-medium text-red-200'
                              : isActive
                              ? 'font-medium text-white'
                              : isDone
                              ? 'font-medium text-zinc-200'
                              : 'font-normal text-zinc-400'
                          }`}
                        >
                          {step.label}
                        </span>

                        <span
                          className={`text-[11px] whitespace-nowrap shrink-0 tabular-nums ${
                            isErr
                              ? 'text-red-300'
                              : isActive
                              ? 'text-white/90'
                              : isDone
                              ? 'text-zinc-400'
                              : 'text-zinc-500'
                          }`}
                        >
                          {isErr
                            ? 'Erreur'
                            : isActive
                            ? 'En cours'
                            : isDone
                            ? step.durationMs !== undefined
                              ? `Terminé · ${Math.round(step.durationMs)} ms`
                              : 'Terminé'
                            : 'En attente'}
                        </span>
                      </div>

                      <p
                        key={`${step.id}-${step.status}-${step.detail || ''}`}
                        className={`mt-0.5 text-[13px] leading-relaxed ${
                          isActive ? 'rag-step-enter' : ''
                        } ${
                          isErr
                            ? 'text-red-300/95'
                            : isActive
                            ? 'text-zinc-200'
                            : isDone
                            ? 'text-zinc-400'
                            : 'text-zinc-500'
                        }`}
                      >
                        {step.detail || step.description}
                      </p>

                      {/* Active-only subtle white progress shimmer */}
                      {isActive && (
                        <div className="mt-2 h-[2px] w-36 rounded-full rag-shimmer" />
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
};

interface RagSourcesFooterProps {
  sources?: RagSourceCitation[];
  completionMeta?: RagCompletionMeta;
}

export const RagSourcesFooter: React.FC<RagSourcesFooterProps> = ({
  sources,
  completionMeta,
}) => {
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const hasSources = Array.isArray(sources) && sources.length > 0;

  if (!completionMeta && !hasSources) {
    return null;
  }

  return (
    <div className="mt-4 space-y-2.5 max-w-[640px]">
      {hasSources && (
        <div className="space-y-1.5">
          <div className="px-1 text-[11px] font-medium text-zinc-500">
            Sources récupérées ({sources.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sources.map((src, idx) => {
              const isOpen = expandedSourceId === src.id;
              return (
                <button
                  key={`${src.id}-${idx}`}
                  type="button"
                  onClick={() => setExpandedSourceId(isOpen ? null : src.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11.5px] transition-colors text-left ${
                    isOpen
                      ? 'bg-white/[0.08] border-white/25 text-white'
                      : 'bg-[#121318] border-white/[0.09] text-zinc-300 hover:text-white hover:border-white/20'
                  }`}
                >
                  <FileText className="w-3 h-3 text-blue-400 shrink-0" />
                  <span className="truncate max-w-[180px]">{src.documentTitle}</span>
                  <span className="text-zinc-500">{src.page}</span>
                  {src.courseName && (
                    <span className="font-mono text-[10.5px] text-zinc-400">
                      · {src.courseName}
                    </span>
                  )}
                  <span className="font-mono text-[10.5px] text-emerald-400 tabular-nums">
                    {(src.relevanceScore * 100).toFixed(0)}%
                  </span>
                </button>
              );
            })}
          </div>

          {expandedSourceId && (
            <div className="rounded-xl bg-[#111217] border border-white/[0.09] px-3.5 py-2.5 text-[12px] text-zinc-300 leading-relaxed">
              {(() => {
                const active = sources.find((s) => s.id === expandedSourceId);
                if (!active) return null;
                return (
                  <>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400 mb-1">
                      <span className="font-medium text-zinc-200">
                        {active.documentTitle} ({active.page})
                      </span>
                      <span className="font-mono tabular-nums">
                        Pertinence {(active.relevanceScore * 100).toFixed(1)}%
                      </span>
                    </div>
                    <p className="text-zinc-400 whitespace-pre-wrap">{active.snippet}</p>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {completionMeta && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-zinc-400 tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <Cpu className="w-3.5 h-3.5 text-zinc-300" />
            <span>
              {completionMeta.provider} · {completionMeta.model}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-zinc-500" />
            <span>{(completionMeta.responseTimeMs / 1000).toFixed(2)}s</span>
          </span>
          {typeof completionMeta.retrievalTimeMs === 'number' && (
            <span>Qdrant {(completionMeta.retrievalTimeMs / 1000).toFixed(2)}s</span>
          )}
          <span>
            {completionMeta.fallbackUsed
              ? `Repli utilisé (principal : ${completionMeta.primaryModel})`
              : 'Modèle principal · Aucun repli'}
          </span>
        </div>
      )}
    </div>
  );
};
