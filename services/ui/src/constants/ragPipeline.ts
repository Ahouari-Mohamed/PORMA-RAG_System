import { RagPipelineStepId, RagPipelineStepState, RagStepStatus } from '../types';

export const RAG_STEP_DEFINITIONS: Array<{
  id: RagPipelineStepId;
  label: string;
  description: string;
}> = [
  {
    id: 'receiving_question',
    label: 'Receiving question',
    description: "Capture the user's message.",
  },
  {
    id: 'preparing_request',
    label: 'Preparing request',
    description: 'Include selected course, provider, model, and conversation history.',
  },
  {
    id: 'searching_documents',
    label: 'Searching documents',
    description: 'Convert the question into an embedding.',
  },
  {
    id: 'retrieving_context',
    label: 'Retrieving context',
    description: 'Search Qdrant for the most relevant chunks, filtered by course if selected.',
  },
  {
    id: 'preparing_prompt',
    label: 'Preparing prompt',
    description: 'Combine retrieved passages, conversation history, and the question.',
  },
  {
    id: 'generating_answer',
    label: 'Generating answer',
    description: 'Send the prompt to the selected AI provider.',
  },
  {
    id: 'streaming_response',
    label: 'Streaming response',
    description: 'Display the AI answer progressively, token by token.',
  },
  {
    id: 'displaying_sources',
    label: 'Displaying sources',
    description: 'Show cited documents, course names, pages, and relevance scores.',
  },
  {
    id: 'completed',
    label: 'Completed',
    description: 'Display provider, model, response time, and fallback status if applicable.',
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
  detail?: string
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
        }
      : step
  );
}
