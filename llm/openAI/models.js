/**
 * Supported OpenAI model aliases and the capabilities Testronaut relies on.
 * Dated snapshots and specialized Chat, Codex, Pro, and Cyber models are
 * intentionally excluded from the interactive catalog.
 */
export const OPENAI_MODELS = [
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', description: 'highest capability for complex reasoning and coding', contextWindow: 1050000 },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: 'balanced intelligence and cost', contextWindow: 1050000 },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'fast visual reasoning and computer use', contextWindow: 1050000, chatToolReasoningEffort: 'none' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'cost-sensitive, high-volume workloads', contextWindow: 1050000 },

  { id: 'gpt-5.6', label: 'GPT-5.6 Sol', description: 'previous flagship capability', contextWindow: 1050000, chatToolReasoningEffort: 'none', legacy: true },
  { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', description: 'previous balanced model', contextWindow: 1050000, chatToolReasoningEffort: 'none', legacy: true },
  { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', description: 'previous high-volume model', contextWindow: 1050000, chatToolReasoningEffort: 'none', legacy: true },
  { id: 'gpt-5.5', label: 'GPT-5.5', description: 'earlier flagship model', contextWindow: 1050000, legacy: true },
  { id: 'gpt-5.4', label: 'GPT-5.4', description: 'earlier professional model', contextWindow: 1050000, legacy: true },
  { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini', description: 'earlier balanced model', contextWindow: 400000, legacy: true },
  { id: 'gpt-5.4-nano', label: 'GPT-5.4 nano', description: 'earlier high-volume model', contextWindow: 400000, legacy: true },
  { id: 'gpt-5', label: 'GPT-5', description: 'earlier reasoning model', legacy: true },
  { id: 'gpt-5-mini', label: 'GPT-5 mini', description: 'faster earlier model', legacy: true },
  { id: 'gpt-5-nano', label: 'GPT-5 nano', description: 'lightweight earlier model', legacy: true },
  { id: 'gpt-4.1', label: 'GPT-4.1', description: 'general-purpose model', legacy: true },
  { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', description: 'faster general-purpose model', legacy: true },
  { id: 'gpt-4o', label: 'GPT-4o', description: 'multimodal model', legacy: true },
  { id: 'gpt-4o-mini', label: 'GPT-4o mini', description: 'cost-optimized multimodal model', legacy: true },
  { id: 'o3', label: 'o3', description: 'earlier reasoning model', legacy: true },
];

export const DEFAULT_OPENAI_MODEL = 'gpt-6.2-astra';

export function getOpenAIModel(modelId) {
  return OPENAI_MODELS.find(({ id }) => id === modelId);
}
