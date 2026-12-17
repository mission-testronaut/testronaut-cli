import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { stdin as input, stdout as output } from 'node:process';
import { maskPreview } from '../core/redaction.js';
import { randomUUID } from 'node:crypto';
import { waitForExternalControl } from '../core/externalControl.js';

export function questionWithIPC(prompt, { timeoutMs = 60000, transport = process, validate = value => value, codeType } = {}) {
  if (typeof transport.send !== 'function' || transport.connected === false) throw new Error('Human input IPC is unavailable.');
  return new Promise((resolve, reject) => {
    const requestId = randomUUID();
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      transport.off('message', receive);
      transport.off('disconnect', disconnected);
      if (transport.connected !== false) {
        try { transport.send({ type: 'testronaut:human_input_closed', requestId, accepted: !error }, () => {}); } catch {}
      }
      if (error) reject(error); else resolve(value);
    };
    const receive = message => {
      if (message?.type !== 'testronaut:human_input_response' || message.requestId !== requestId) return;
      if (message.error) finish(new Error(message.error));
      else {
        try { finish(null, validate(message.value)); } catch (error) { finish(error); }
      }
    };
    const disconnected = () => finish(new Error('Human input host disconnected.'));
    const timer = setTimeout(() => finish(new Error('Human input timed out.')), timeoutMs);
    transport.on('message', receive);
    transport.once('disconnect', disconnected);
    try {
      transport.send({ type: 'testronaut:human_input_request', requestId, prompt, timeoutMs, codeType }, error => { if (error) finish(error); });
    } catch (error) { finish(error); }
  });
}

const DEFAULT_TIMEOUT_SECONDS = 60;
const MIN_TIMEOUT_SECONDS = 5;
const MAX_TIMEOUT_SECONDS = 300;
const DEFAULT_MAX_CODE_LENGTH = 64;
const MIN_CODE_LENGTH = 1;
const MAX_CODE_LENGTH = 64;
const CODE_RE = /^[A-Za-z0-9_-]+$/;

class HiddenInputOutput extends Writable {
  constructor(realOutput) {
    super();
    this.realOutput = realOutput;
    this.hidden = false;
  }

  _write(chunk, encoding, callback) {
    if (!this.hidden) {
      this.realOutput.write(chunk, encoding);
    }
    callback();
  }
}

function clampNumber(raw, fallback, min, max) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return { value: fallback, clamped: false };
  const value = Math.min(max, Math.max(min, Math.trunc(n)));
  return { value, clamped: value !== n };
}

export function normalizeHumanInputOptions(opts = {}) {
  const timeout = clampNumber(
    opts.timeoutSeconds,
    DEFAULT_TIMEOUT_SECONDS,
    MIN_TIMEOUT_SECONDS,
    MAX_TIMEOUT_SECONDS
  );
  const maxLength = clampNumber(
    opts.maxLength,
    DEFAULT_MAX_CODE_LENGTH,
    MIN_CODE_LENGTH,
    MAX_CODE_LENGTH
  );

  return {
    enabled: opts.enabled !== false,
    timeoutSeconds: timeout.value,
    timeoutClamped: timeout.clamped,
    maxLength: maxLength.value,
    maxLengthClamped: maxLength.clamped,
  };
}

export function sanitizeHumanCodeInput(raw, { maxLength = DEFAULT_MAX_CODE_LENGTH } = {}) {
  const normalizedMax = clampNumber(maxLength, DEFAULT_MAX_CODE_LENGTH, MIN_CODE_LENGTH, MAX_CODE_LENGTH).value;
  const value = String(raw ?? '').trim().replace(/\s+/g, '');

  if (!value) {
    return { ok: false, reason: 'empty', value: '' };
  }
  if (value.length > normalizedMax) {
    return { ok: false, reason: 'too_long', value: '' };
  }
  if (!CODE_RE.test(value)) {
    return { ok: false, reason: 'invalid_characters', value: '' };
  }

  return { ok: true, value };
}

export function questionWithHiddenInput(prompt, { timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    const maskedOutput = new HiddenInputOutput(output);
    const rl = createInterface({
      input,
      output: maskedOutput,
      terminal: Boolean(output.isTTY),
    });

    let settled = false;
    let timeout;

    function finish(err, answer) {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      maskedOutput.hidden = false;
      output.write('\n');
      rl.close();
      if (err) reject(err);
      else resolve(answer);
    }

    if (timeoutMs) {
      timeout = setTimeout(() => {
        const err = new Error('Human input timed out.');
        err.name = 'AbortError';
        finish(err);
      }, timeoutMs);
    }

    output.write(prompt);
    maskedOutput.hidden = true;
    rl.question('', (answer) => finish(null, answer));
  });
}

export async function requestHumanInput(args = {}, options = {}) {
  const opts = normalizeHumanInputOptions({
    ...options,
    maxLength: args.maxLength ?? options.maxLength,
  });

  if (!opts.enabled) {
    throw new Error('Human input tool is disabled for this run.');
  }

  const codeType = String(args.codeType || 'verification_code')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40) || 'verification_code';
  const prompt = String(args.prompt || `Enter ${codeType.replace(/_/g, ' ')}:`).trim();
  const label = prompt.endsWith(':') ? prompt : `${prompt}:`;
  const timeoutMs = opts.timeoutSeconds * 1000;

  let answer;
  const monitor = new AbortController();
  let controlError;
  let browserControlReturned = false;
  // No browser action is in flight while this tool waits. Keep takeover/return
  // acknowledgments alive even when the model is blocked on the human's answer.
  const watchControl = process.env.TESTRONAUT_CONTROL_PATH ? (async () => {
    while (!monitor.signal.aborted) {
      const control = await waitForExternalControl(undefined, { signal: monitor.signal });
      browserControlReturned ||= control.resumed;
      if (!monitor.signal.aborted) await new Promise(resolve => setTimeout(resolve, 100));
    }
  })().catch(error => { controlError = error; }) : Promise.resolve();
  const validate = raw => {
    const sanitized = sanitizeHumanCodeInput(raw, { maxLength: opts.maxLength });
    if (!sanitized.ok) throw new Error(`Human input rejected: ${sanitized.reason}.`);
    return sanitized.value;
  };
  try {
    answer = process.env.TESTRONAUT_HUMAN_INPUT_TRANSPORT === 'ipc'
      ? await questionWithIPC(prompt, { timeoutMs, validate, codeType })
      : await questionWithHiddenInput(`\n👤 ${label} `, { timeoutMs });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Human input timed out after ${opts.timeoutSeconds}s.`);
    }
    throw err;
  } finally {
    monitor.abort();
    await watchControl;
  }
  if (controlError) throw controlError;
  // Receiving a textual answer does not authorize browser actions while the
  // user still owns the browser.
  const control = await waitForExternalControl();
  browserControlReturned ||= control.resumed;
  const value = validate(answer);

  return {
    ok: true,
    humanInputProvided: true,
    codeType,
    value,
    redactedValue: maskPreview(value),
    ...(browserControlReturned ? { browserControlReturned: true, instruction: 'Re-inspect the current page before continuing; a human changed the browser.' } : {}),
  };
}

export const __test__ = {
  DEFAULT_TIMEOUT_SECONDS,
  MIN_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  DEFAULT_MAX_CODE_LENGTH,
  MAX_CODE_LENGTH,
  sanitizeHumanCodeInput,
  normalizeHumanInputOptions,
  questionWithHiddenInput,
};
