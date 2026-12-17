const credentialErrors = {
  'OPENAI_API_KEY is required for OpenAI provider': ['missing_openai_key', 'OPENAI_API_KEY'],
  'GEMINI_API_KEY is required for Gemini provider': ['missing_gemini_key', 'GEMINI_API_KEY'],
  'ANTHROPIC_API_KEY is required for Anthropic provider': ['missing_anthropic_key', 'ANTHROPIC_API_KEY'],
};

// Startup errors can contain paths, mission text or credentials. Reports retain
// only fixed messages; the app may map these codes to configuration guidance.
export function managedStartupFailure(error) {
  const entry = Object.hasOwn(credentialErrors, error?.message) ? credentialErrors[error.message] : null;
  return {
    status: 'failed', steps: [],
    startupFailureCode: entry?.[0] || 'mission_startup_failed',
    finalMessage: entry
      ? `Project secret ${entry[1]} is missing. Add it in Project secrets and start a new run.`
      : 'The mission could not start. Check its imports and project configuration.',
  };
}
