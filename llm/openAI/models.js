/**
 * Supported OpenAI model aliases and the capabilities Testronaut relies on.
 * Dated snapshots and specialized Chat, Codex, Pro, and Cyber models are
 * intentionally excluded from the interactive catalog.
 */
export const OPENAI_MODELS = [
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', description: 'highest capability for complex reasoning and coding', contextWindow: 1050000 },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: 'balanced intelligence and cost', contextWindow: 1050000 },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'fast visual reasoning and computer use', contextWindow: 1050000 },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'cost-sensitive, high-volume workloads', contextWindow: 1050000 },
];

export const DEFAULT_OPENAI_MODEL = 'gpt-6.2-astra';

export function getOpenAIModel(modelId) {
  return OPENAI_MODELS.find(({ id }) => id === modelId);
}
