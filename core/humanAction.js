const CATEGORIES = new Set(['bot_check', 'captcha', 'authentication', 'verification', 'eligibility', 'other']);

function cleanReason(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1000);
}

export function classifyHumanAction(text) {
  const value = String(text || '');
  const explicit = value.match(/HUMAN_ACTION_REQUIRED(?:\[([a-z_]+)\])?:\s*([^\n]+)/i);
  if (explicit) {
    const category = CATEGORIES.has(explicit[1]?.toLowerCase()) ? explicit[1].toLowerCase() : 'other';
    return { category, reason: cleanReason(explicit[2]), resumable: category !== 'eligibility' };
  }

  if (!/FAILURE:\s*BLOCKED:/i.test(value)) return null;
  const reason = cleanReason(value.match(/FAILURE:\s*BLOCKED:\s*([^\n]+)/i)?.[1]);
  if (/captcha|recaptcha|hcaptcha|turnstile/i.test(reason)) return { category: 'captcha', reason, resumable: true };
  if (/cloudflare|bot detection|bot protection|automated (?:access|traffic)|sorry,? you have been blocked/i.test(reason)) {
    return { category: 'bot_check', reason, resumable: true };
  }
  return null;
}

export function humanActionMetadata(text, { storageStatePath } = {}) {
  const handoff = classifyHumanAction(text);
  if (!handoff) return null;
  return {
    ...handoff,
    resume: {
      available: handoff.resumable && Boolean(storageStatePath),
      strategy: storageStatePath ? 'playwright_storage_state' : null,
      ...(storageStatePath ? { statePath: storageStatePath } : {}),
    },
  };
}
