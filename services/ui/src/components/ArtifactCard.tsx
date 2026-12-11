import React from 'react';
import {
  CheckSquare,
  Code2,
  FileText,
  Layers,
  ArrowUpRight,
  Loader2,
} from 'lucide-react';
import { ArtifactType, PormaArtifact } from '../types';
import { getArtifactMetaLabel } from '../utils/artifactParser';

function getArtifactIcon(type: ArtifactType) {
  switch (type) {
    case 'qcm':
      return <CheckSquare className="w-4 h-4 text-[#2589FF]" />;
    case 'flashcards':
      return <Layers className="w-4 h-4 text-[#2589FF]" />;
    case 'study_sheet':
      return <FileText className="w-4 h-4 text-[#2589FF]" />;
    case 'code':
      return <Code2 className="w-4 h-4 text-[#2589FF]" />;
  }
}

function getArtifactTypeLabel(type: ArtifactType): string {
  switch (type) {
    case 'qcm':
      return 'QCM';
    case 'flashcards':
      return 'Flashcards';
    case 'study_sheet':
      return 'Fiche de révision';
    case 'code':
      return 'Code';
  }
}

interface ArtifactCardProps {
  artifact: PormaArtifact;
  isActive: boolean;
  onOpen: (artifact: PormaArtifact) => void;
}

export const ArtifactCard: React.FC<ArtifactCardProps> = ({
  artifact,
  isActive,
  onOpen,
}) => {
  return (
    <button
      type="button"
      onClick={() => onOpen(artifact)}
      className={`my-3 w-full max-w-[460px] text-left rounded-xl px-4 py-3.5 border transition-colors flex items-center justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF] ${
        isActive
          ? 'bg-[#141A26] border-[#2589FF]/60'
          : 'bg-[#121318] border-white/[0.1] hover:bg-[#171920] hover:border-white/[0.18]'
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-[#1A1D26] border border-white/[0.08] flex items-center justify-center shrink-0">
          {getArtifactIcon(artifact.type)}
        </div>
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold text-white truncate">
            {artifact.title}
          </div>
          <div className="mt-0.5 text-[12px] text-zinc-400 truncate tabular-nums">
            {getArtifactMetaLabel(artifact)}
          </div>
        </div>
      </div>

      <span
        className={`inline-flex items-center gap-1 text-[12px] font-medium whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg border transition-colors ${
          isActive
            ? 'bg-[#2589FF]/15 border-[#2589FF]/40 text-blue-200'
            : 'bg-white/[0.04] border-white/[0.09] text-zinc-200'
        }`}
      >
        <span>{isActive ? 'Ouvert' : 'Ouvrir'}</span>
        <ArrowUpRight className="w-3.5 h-3.5" />
      </span>
    </button>
  );
};

interface ArtifactLoadingCardProps {
  artifactType: ArtifactType;
  title: string;
}

export const ArtifactLoadingCard: React.FC<ArtifactLoadingCardProps> = ({
  artifactType,
  title,
}) => {
  return (
    <div className="my-3 w-full max-w-[460px] rounded-xl px-4 py-3.5 bg-[#121318] border border-white/[0.1] flex items-center justify-between gap-4">
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-[#1A1D26] border border-white/[0.08] flex items-center justify-center shrink-0">
          <Loader2 className="w-4 h-4 text-[#2589FF] animate-spin" />
        </div>
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold text-white truncate">
            {title}
          </div>
          <div className="mt-0.5 text-[12px] text-zinc-400 truncate">
            Création de l&apos;artefact {getArtifactTypeLabel(artifactType)}...
          </div>
        </div>
      </div>
    </div>
  );
};
