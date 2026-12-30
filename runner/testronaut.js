/**
 * testronaut.js
 * -------------
 * Purpose:
 *   High-level mission runner: normalize pre/main/post submissions,
 *   compute a safe turn budget from config, and invoke the agent.
 *
 * Responsibilities:
 *   - Read config once and derive turn limits via enforceTurnBudget().
 *   - Build a normalized list of submissions with human-friendly names.
 *   - Redact sensitive text when logging mission strings.
 *   - Call runAgent(goals, missionName, maxTurns) and post-process status.
 *
 * Message contract (goal → initial messages inside agent):
 *   - system: operational guidance + success/failure contract
 *   - user:   the mission text (or coerced string)
 *
 * Related tests:
 *   tests/missionTests/testronaut.test.js
 *
 * Used by:
 *   - CLI entrypoint(s)
 */


// Mission modules commonly interpolate project .env values at module load time.
// Keep env loading eager even though the browser/agent import below is lazy.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { redactPasswordInText } from '../core/redaction.js';
import { loadConfig, enforceTurnBudget, getRetryLimit, getDomListLimit, getAutomaticDomLimit, getResourceGuardConfig, getHumanInputConfig, getPointerConfig } from '../core/config.js';
import { normalizeTags } from '../core/tags.js';
import { launchProtocol, unwrapLaunchProtocol } from '../core/launchProtocol.js';
import { humanActionMetadata } from '../core/humanAction.js';
import { assertOrdinaryExecution } from '../core/retiredExecution.js';

export { launchProtocol };
export { classifyHumanAction, humanActionMetadata } from '../core/humanAction.js';

// Check process env for debug toggles (shared helper for tests and CLI).
const isDebugEnabled = () => {
  const raw = String(process.env.TESTRONAUT_DEBUG || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(raw);
};

const isHeadedEnabled = () => {
  const raw = String(process.env.TESTRONAUT_HEADED || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(raw);
};

// Presentable string for DOM list limit logging/debug output.
const formatListLimit = (v) => v === Infinity ? 'all' : v;

/**
 * Run a mission flow.
 *
 * @param {{ preMission?: any|any[], mission?: any|any[], postMission?: any|any[] }} params
 * @param {string} missionName
 */
export async function runMissions({ preMission, mission, postMission, tags = [], recovery }, missionName) {
  // 1) Config and turn budget (with guardrails)
  const cfg = await loadConfig();
  assertOrdinaryExecution(cfg);
  const { effectiveMax, limits, notes } = enforceTurnBudget(cfg);
  const maxTurns = effectiveMax;
  const retryInfo = getRetryLimit(cfg);
  const retryLimit = retryInfo.value;
  const domListLimitInfo = getDomListLimit(cfg);
  const automaticDomLimitInfo = getAutomaticDomLimit(cfg);
  const resourceGuard = getResourceGuardConfig(cfg);
  const humanInput = getHumanInputConfig(cfg);
  const recoveryPolicy = recovery ?? cfg?.recovery;
  const debugEnabled = isDebugEnabled();
  const headed = isHeadedEnabled();
  const pointer = getPointerConfig(cfg, { headed });
  const missionTags = normalizeTags([
    ...normalizeTags(tags),
    ...normalizeTags(cfg?.addTags),
    ...normalizeTags(process.env.TESTRONAUT_ADD_TAGS),
  ]);
  if (notes.length) {
    console.warn(notes.join('\n'));
  }
  if (retryInfo.clamped) {
    console.warn(`⚠️ Retry limit clamped to ${retryLimit} (allowed range 1-10).`);
  }
  if (domListLimitInfo?.clamped) {
    console.warn(`⚠️ DOM list limit clamped to ${domListLimitInfo.value} (allowed 0-100 or "all"/"none").`);
  }
  if (domListLimitInfo?.mode === 'all') {
    console.warn('⚠️ DOM list limit is set to "all". This can dramatically increase token usage and may break flows on heavy pages.');
  }
  if (humanInput.clamped) {
    console.warn(`⚠️ Human input timeout clamped to ${humanInput.timeoutSeconds}s (allowed 5-300).`);
  }
  if (!humanInput.enabled) {
    console.log('👤 Human-in-the-loop input tool disabled for this run.');
  }
  if (headed) {
    console.log('👀 Head mode enabled: the browser will stay visible while the agent works.');
  }
  if (pointer.movement === 'humanized') {
    console.log(`🖱️ Humanized pointer movement ${pointer.requirement === 'required' ? 'required' : 'preferred'} for this run.`);
  }
  if (debugEnabled) {
    const cfgDomRaw = cfg?.dom?.listItemLimit ?? cfg?.dom?.listLimit ?? cfg?.domListLimit;
    console.log('[debug] Debug mode enabled');
    console.log('[debug] Turn limits', {
      maxTurns,
      softMax: limits.softMaxTurns,
      hardMax: limits.hardMaxTurns,
      hardMin: limits.hardMinTurns,
    });
    console.log('[debug] Retry limit', { retryLimit, source: retryInfo.source, clamped: retryInfo.clamped });
    console.log('[debug] DOM list limit', {
      env: process.env.TESTRONAUT_DOM_LIST_LIMIT ?? 'unset',
      config: cfgDomRaw ?? 'unset',
      resolved: formatListLimit(domListLimitInfo?.value),
      mode: domListLimitInfo?.mode,
      source: domListLimitInfo?.source,
      clamped: domListLimitInfo?.clamped,
    });
    console.log('[debug] Automatic DOM limit', automaticDomLimitInfo);
    console.log('[debug] Resource guard', {
      enabled: resourceGuard.enabled,
      hrefIncludes: resourceGuard.hrefIncludes,
      dataTypes: resourceGuard.dataTypes,
    });
    console.log('[debug] Human input', {
      enabled: humanInput.enabled,
      timeoutSeconds: humanInput.timeoutSeconds,
      source: humanInput.source,
      clamped: humanInput.clamped,
    });
    // Helpful for upload missions: show missions/files contents
    const filesDir = path.resolve(process.cwd(), 'missions/files');
    try {
      const entries = fs.readdirSync(filesDir);
      const pdfs = entries.filter(f => f.toLowerCase().endsWith('.pdf'));
      console.log(`[debug] missions/files dir: ${filesDir}`);
      console.log(`[debug] missions/files entries (${entries.length}):`, entries);
      if (pdfs.length) console.log(`[debug] missions/files PDFs (${pdfs.length}):`, pdfs);
    } catch (err) {
      console.log(`[debug] missions/files not readable: ${err.message}`);
    }
  }

  // 2) Normalize submissions
  const normalizeToArray = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  const pre  = normalizeToArray(preMission);
  const main = normalizeToArray(mission);
  const post = normalizeToArray(postMission);

  const goals = [];

  const pickName = (kind, fn, i) => {
    const baseFallback =
      kind === 'premission'   ? `pre-${i + 1}` :
      kind === 'postmission'  ? `post-${i + 1}` :
                                `mission-${i + 1}`;

    // MAIN mission: prefer the missionName argument
    if (kind === 'mission') {
      if (missionName) {
        // if multiple main items, disambiguate nicely
        const suffix = main.length > 1 ? ` (${i + 1}/${main.length})` : '';
        return `${missionName}${suffix}`;
      }
      // no missionName: if mission is a string, derive from its first non-empty line
      if (typeof fn === 'string') {
        const firstLine = (fn.trim().split('\n').find(Boolean) || fn.trim()).slice(0, 60);
        return firstLine.length === 60 ? `${firstLine}…` : firstLine || baseFallback;
      }
    }

    // PRE/POST (and fallback for mission): prefer author-provided labels on the function
    const explicit =
      fn?.submissionName || fn?.displayName || fn?.title || fn?.name;
    if (explicit && String(explicit).trim()) return String(explicit).trim();

    return baseFallback;
  };

  if (pre.length) {
    goals.push(
      ...pre.map((fn, i) => {
        const { goal, protocol } = unwrapLaunchProtocol(fn);
        return {
          goal,
          launchProtocol: protocol,
          label: 'pre-mission',          // legacy label (kept for logs)
          submissionType: 'premission',  // normalized
          submissionName: pickName('premission', goal, i),
        };
      })
    );
  }

  if (main.length) {
    goals.push(
      ...main.map((fn, i) => ({
        goal: fn,
        label: 'mission',
        submissionType: 'mission',
        submissionName: pickName('mission', fn, i),
      }))
    );
  }

  if (post.length) {
    goals.push(
      ...post.map((fn, i) => ({
        goal: fn,
        label: 'post-mission',
        submissionType: 'postmission',
        submissionName: pickName('postmission', fn, i),
      }))
    );
  }

  console.log(
    '\n🧭 Running mission flow:\n',
    goals.map(g => {
      if (typeof g.goal === 'string') {
        // redact only the password literal in the human-readable mission text
        return `${g.label}: ${redactPasswordInText(g.goal)}`;
      }
      return `${g.label}: ${g.goal?.name || g.submissionName || g.goal}`;
    })
  );

  // 3) Execute
  const { runAgent } = await import('../core/agent.js');
  const success = await runAgent(
    goals,
    missionName,
    maxTurns,
    retryLimit,
    {
      domListLimit: domListLimitInfo?.value,
      automaticDomLimit: automaticDomLimitInfo.value,
      storageStatePath: process.env.TESTRONAUT_STORAGE_STATE_PATH,
      debug: debugEnabled,
      ...(headed ? { headed: true } : {}),
      ...(process.env.TESTRONAUT_BROWSER_WS_ENDPOINT ? { remoteEndpoint: process.env.TESTRONAUT_BROWSER_WS_ENDPOINT } : {}),
      ...(process.env.TESTRONAUT_LIVE_VIEW_PATH ? {
        liveViewPath: process.env.TESTRONAUT_LIVE_VIEW_PATH,
        liveViewInteractable: String(process.env.TESTRONAUT_LIVE_VIEW_INTERACTABLE || '').toLowerCase() === 'true',
      } : {}),
      ...(process.env.TESTRONAUT_BROWSER_STATUS_PATH ? {
        browserStatusPath: process.env.TESTRONAUT_BROWSER_STATUS_PATH,
        browserStatusHeartbeatMs: Number(process.env.TESTRONAUT_BROWSER_STATUS_HEARTBEAT_MS) || undefined,
      } : {}),
      resourceGuard,
      humanInput,
      ...(pointer.movement === 'humanized' ? {
        pointer: {
          ...pointer,
          apiBase: process.env.TESTRONAUT_API_BASE_EFFECTIVE || process.env.TESTRONAUT_API_BASE,
          sessionToken: process.env.TESTRONAUT_SESSION_TOKEN || cfg?.sessionToken,
        },
      } : {}),
      recovery: recoveryPolicy,
    }
  );
  if (!success) {
    console.log(`❌ Aborting after failed goal.`);
    return;
  }

  for (const result of success) {
    result.tags = result.submissionType === 'mission' ? missionTags : [];
    const terminalResult = result.steps?.at(-1)?.result || '';
    const resultTrace = (result.steps || []).flatMap(step => [step?.result, ...(step?.events || [])]).filter(Boolean).join('\n');
    // Preserve compatibility with older/custom agents that communicate the
    // terminal verdict through step text but return an inconsistent status.
    // A completed live handoff can leave historical markers in plan/events.
    // Modern assisted results already carry their final structured status.
    const humanAction = result.humanAssisted ? null : humanActionMetadata(resultTrace || terminalResult, { storageStatePath: process.env.TESTRONAUT_STORAGE_STATE_PATH });
    if (humanAction) {
      result.status = 'human_action_required';
      result.humanAction = humanAction;
      result.verification = 'human_action_required';
    } else if (/\bfailure\b|mission incomplete/i.test(terminalResult)) {
      result.status = 'failed';
    }
  }

  const failed = success.some(result => result.status === 'failed');
  const humanActionRequired = success.some(result => result.status === 'human_action_required');
  const recovered = success.some(result => result.status === 'recovered');
  const limitedEvidence = success.some(result => result.verification === 'limited_evidence');
  console.log(humanActionRequired
    ? '\n👤 Mission paused for human action.'
    : failed
    ? '\n❌ Mission incomplete.'
    : limitedEvidence
      ? recovered
        ? '\n⚠️ Completion reported after recovery · limited evidence.'
        : '\n⚠️ Completion reported · limited evidence.'
      : recovered
        ? '\n⚠️ Mission accomplished after recovery.'
        : '\n✅ Mission accomplished.');
  return success;
}

// Exposed for unit tests.
export const __test__ = { isDebugEnabled, isHeadedEnabled, formatListLimit };
