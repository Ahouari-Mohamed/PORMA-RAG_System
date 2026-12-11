import { RagPipelineStepId, RagPipelineStepState, RagStepStatus } from '../types';

export const RAG_STEP_DEFINITIONS: Array<{
  id: RagPipelineStepId;
  label: string;
  description: string;
}> = [
  {
    id: 'receiving_question',
    label: 'Réception de la question',
    description: 'Réception du message, de la clé de cours et des pièces jointes par la passerelle.',
  },
  {
    id: 'preparing_request',
    label: 'Préparation de la requête',
    description: 'Validation du filtre de cours Qdrant, du fournisseur IA, du top_k et de l\'historique.',
  },
  {
    id: 'searching_documents',
    label: 'Analyse des documents',
    description: 'Vectorisation de la question via le service d\'embedding (BAAI/bge-m3).',
  },
  {
    id: 'retrieving_context',
    label: 'Récupération du contexte',
    description: 'Recherche vectorielle dans Qdrant et reranking cross-encoder des meilleurs extraits.',
  },
  {
    id: 'preparing_prompt',
    label: 'Construction du prompt',
    description: 'Assemblage des extraits Qdrant récupérés, des pièces jointes et de l\'historique.',
  },
  {
    id: 'generating_answer',
    label: 'Génération de la réponse',
    description: 'Appel en direct du LLM Gateway avec basculement automatique si nécessaire.',
  },
  {
    id: 'streaming_response',
    label: 'Diffusion de la réponse',
    description: 'Affichage progressif de la réponse mot par mot.',
  },
  {
    id: 'displaying_sources',
    label: 'Affichage des sources',
    description: 'Présentation des documents cités, modules, pages et scores de pertinence.',
  },
  {
    id: 'completed',
    label: 'Terminé',
    description: 'Affichage du fournisseur, du modèle, du temps de réponse et du repli éventuel.',
  },
];

export function createInitialRagSteps(): RagPipelineStepState[] {
  return RAG_STEP_DEFINITIONS.map((def) => ({
    ...def,
    status: 'pending',
  }));
}

export function applyRagStepUpdate(
  steps: RagPipelineStepState[] | undefined,
  stepId: RagPipelineStepId,
  status: RagStepStatus,
  detail?: string,
  durationMs?: number
): RagPipelineStepState[] {
  const base = steps && steps.length === RAG_STEP_DEFINITIONS.length
    ? steps
    : createInitialRagSteps();

  return base.map((step) =>
    step.id === stepId
      ? {
          ...step,
          status,
          detail: detail !== undefined ? detail : step.detail,
          durationMs: durationMs !== undefined ? durationMs : step.durationMs,
        }
      : step
  );
}
