export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

/**
 * Generally available Gemini models suited to text, multimodal, and tool-using
 * agent workflows. Active legacy models are retained; preview, Live,
 * media-generation, deprecated, and retired models are excluded.
 */
export const GEMINI_MODELS = [
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', description: 'strongest reasoning for complex agentic work' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', description: 'frontier intelligence with fast task completion' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', description: 'speed and efficiency for everyday agentic workflows' },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon', description: 'efficient frontier reasoning with lower token spend' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'fast long-horizon software and agent workflows' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', description: 'stable, token-efficient agentic model' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', description: 'cost-efficient, high-throughput workloads' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', description: 'lightweight stable model' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', description: 'access-limited earlier lightweight model', legacy: true },
];
