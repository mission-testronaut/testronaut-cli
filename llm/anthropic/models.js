export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-5';

export const ANTHROPIC_MODELS = [
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', description: 'demanding reasoning and long-horizon agentic work' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', description: 'long-running agentic coding and knowledge work' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', description: 'best combination of speed and intelligence' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', description: 'high-volume, latency-sensitive workloads' },
  { id: 'claude-opus-5', label: 'Claude Opus 5', description: 'previous high-capability model', legacy: true },
  { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', description: 'previous balanced model', legacy: true },
  { id: 'claude-opus-4-8', label: 'Claude Opus 4.8', description: 'earlier high-capability model', legacy: true },
  { id: 'claude-opus-4-7', label: 'Claude Opus 4.7', description: 'earlier high-capability model', legacy: true },
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', description: 'earlier high-capability model', legacy: true },
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', description: 'earlier balanced model', legacy: true },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', description: 'earlier fast model', legacy: true },
];
