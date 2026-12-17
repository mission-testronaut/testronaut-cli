import { createInterface } from 'node:readline';

export class HumanControlStopped extends Error {
  constructor(outcome) {
    super(`Local human intervention ${outcome}.`);
    this.humanAction = { category: 'other', reason: this.message, resumable: false,
      resume: { available: false, strategy: null } };
  }
}

// A checkpoint is called only when no agent browser operation is in flight.
export class LocalHumanControl {
  constructor({ input = process.stdin, output = process.stdout, timeoutSeconds = 300 } = {}) {
    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) throw new Error('Human interaction timeout must be a positive number.');
    this.input = input;
    this.output = output;
    this.timeoutMs = timeoutSeconds * 1000;
    this.state = 'running';
    this.history = [];
  }

  start() {
    this.listen();
    this.output.write('👤 Local browser control: type pause + Enter to request control; wait for the paused acknowledgment.\n');
  }

  listen() {
    this.rl = createInterface({ input: this.input, terminal: false });
    this.rl.on('line', line => this.command(line.trim().toLowerCase()));
    this.rl.on('close', () => {
      if (!this.suspended && !this.closed) this.command('cancel');
    });
  }

  async withTextInput(action) {
    this.suspended = true;
    this.rl.close();
    try { return await action(); }
    finally {
      this.suspended = false;
      if (!this.closed) this.listen();
    }
  }

  command(command) {
    if (command === 'cancel') {
      this.state = 'cancelled';
      this.finish?.('cancelled');
    } else if (command === 'pause' && this.state === 'running') {
      this.requestedAt = new Date().toISOString();
      this.state = 'pause_requested';
      this.output.write('Pause requested. Wait for the agent to finish its current operation.\n');
    } else if (command === 'resume' && this.state === 'paused') {
      this.finish?.('returned');
    }
  }

  async checkpoint(request) {
    if (this.state === 'cancelled') throw new HumanControlStopped('cancelled');
    if (!request && this.state !== 'pause_requested') return { resumed: false };
    const entry = { category: request?.category || 'other', reason: request?.reason || 'User requested browser control.',
      requestedAt: this.requestedAt || new Date().toISOString(), startedAt: new Date().toISOString() };
    this.requestedAt = null;
    this.history.push(entry);
    this.state = 'paused';
    const started = Date.now();

    let outcome = await new Promise(resolve => {
      const timer = setTimeout(() => this.finish('timed_out'), this.timeoutMs);
      this.finish = value => { clearTimeout(timer); this.finish = null; resolve(value); };
      this.output.write(`👤 Agent paused. You now control the existing browser.\nMission: ${this.missionName || 'Local mission'}\nReason: ${entry.reason}\nAfter handback: inspect the page and continue within the original mission scope.\nType resume + Enter to return control, or cancel + Enter to stop. Waiting up to ${this.timeoutMs / 1000}s.\n`);
    });
    // Cancellation can arrive in the same input chunk after a resume command,
    // before this continuation runs. It must take precedence over handback.
    if (this.state === 'cancelled' || this.closed) outcome = 'cancelled';
    Object.assign(entry, { outcome, endedAt: new Date().toISOString(), durationMs: Date.now() - started });
    this.state = outcome === 'returned' ? 'running' : 'cancelled';
    if (outcome !== 'returned') throw new HumanControlStopped(outcome);
    this.output.write('Agent control restored. Inspecting the current page before continuing.\n');
    return { resumed: true };
  }

  close() {
    this.finish?.('cancelled');
    this.closed = true;
    this.rl?.close();
  }
}

export function createLocalHumanControl({ headed, remoteEndpoint, env = process.env, input = process.stdin, output = process.stdout } = {}) {
  if (env.TESTRONAUT_HUMAN_INTERACTION !== '1') return null;
  if (!headed || remoteEndpoint || !input.isTTY || !output.isTTY || env.TESTRONAUT_CONTROL_PATH || env.TESTRONAUT_HUMAN_INPUT_TRANSPORT === 'ipc') {
    throw new Error('Local human interaction requires a local headed browser and an interactive terminal, without external browser control.');
  }
  return new LocalHumanControl({ input, output, timeoutSeconds: Number(env.TESTRONAUT_HUMAN_INTERACTION_TIMEOUT || 300) });
}
