import { HumanControlStopped } from './localHumanControl.js';
import { redactPasswordInText } from './redaction.js';

// Reuses the same safe tool/model boundaries and reporting interface as local
// intervention, without exposing a terminal or accepting local browser imports.
export class ManagedHumanControl {
  constructor({ appUrl, secret, runId, organizationId, inspect, fetchImpl = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    Object.assign(this, { appUrl, secret, runId, organizationId, inspect, fetchImpl, sleep });
    this.history = [];
    this.closed = false;
  }
  start() {}
  async close({ completed = false } = {}) {
    this.closed = true;
    try {
      const session = await this.call('poll');
      if (!['stopped', 'expired', 'completed'].includes(session.state)) await this.call(completed && session.state === 'running' ? 'complete' : 'stop', session);
    } catch { /* The host's independent deadline still destroys the browser. */ }
  }
  async withTextInput(action) { return action(); }
  async call(action, session, extra = {}) {
    const response = await this.fetchImpl(`${this.appUrl.replace(/\/$/, '')}/api/internal/managed-runs`, {
      method: 'POST', headers: { authorization: `Bearer ${this.secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action, runId: this.runId, organizationId: this.organizationId, ...(session ? { revision: session.revision } : {}), ...extra }),
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new HumanControlStopped('cancelled');
    return (await response.json()).session;
  }
  async checkpoint(request) {
    let session;
    try { session = await this.call('poll'); }
    catch { throw new HumanControlStopped('cancelled'); } // Never continue on authority loss.
    if (request && session.state === 'running') session = await this.call('request', session, { reason: redactPasswordInText(request.reason || 'Human action required.').slice(0, 2000) });
    if (session.state === 'running') return { resumed: false };
    if (session.state === 'pause_requested') session = await this.call('acknowledge', session);
    const from = session.state === 'resuming' ? Math.max(0, session.interventions.length - 1) : session.interventions.length;
    const remember = () => {
      this.history.push(...session.interventions.slice(from));
      if (session.startedAt && session.controllerId) this.history.push({ actorUserId: session.controllerId, category: 'other', reason: session.reason,
        requestedAt: session.requestedAt, startedAt: session.startedAt, endedAt: new Date().toISOString(), durationMs: Math.max(0, Date.now() - Date.parse(session.startedAt)), outcome: session.state === 'expired' || Date.parse(session.expiresAt) <= Date.now() ? 'timed_out' : 'cancelled' });
    };
    while (!this.closed) {
      if (Date.parse(session.expiresAt) <= Date.now() || session.state === 'expired') { remember(); throw new HumanControlStopped('timed_out'); }
      if (['stopped', 'completed'].includes(session.state)) { remember(); throw new HumanControlStopped('cancelled'); }
      if (session.state === 'resuming') {
        // Inspect before acknowledging running. The turn loop will discard stale
        // model plans and inject another fresh DOM snapshot before its next turn.
        await this.inspect();
        remember();
        session = await this.call('resumed', session, { reinspected: true });
        return { resumed: true };
      }
      if (!['paused', 'human_control'].includes(session.state)) throw new HumanControlStopped('cancelled');
      await this.sleep(500);
      try { session = await this.call('poll'); }
      catch { remember(); throw new HumanControlStopped('cancelled'); }
    }
    throw new HumanControlStopped('cancelled');
  }
}

export function createManagedHumanControl({ remoteEndpoint, inspect, env = process.env } = {}) {
  if (env.TESTRONAUT_MANAGED_TAKEOVER !== '1') return null;
  const required = ['MANAGED_APP_URL', 'MANAGED_RUN_WORKER_TOKEN', 'MANAGED_RUN_ID', 'MANAGED_ORGANIZATION_ID'];
  if (required.some(key => !env[key]) || env.TESTRONAUT_HUMAN_INTERACTION === '1' || env.TESTRONAUT_CONTROL_PATH || !['http://127.0.0.1:9222', 'http://localhost:9222'].includes(remoteEndpoint)) throw new Error('Managed takeover requires the isolated managed browser and service credentials.');
  if (env.NODE_ENV === 'production' && new URL(env.MANAGED_APP_URL).protocol !== 'https:') throw new Error('Managed app connection requires TLS.');
  return new ManagedHumanControl({ appUrl: env.MANAGED_APP_URL, secret: env.MANAGED_RUN_WORKER_TOKEN, runId: env.MANAGED_RUN_ID, organizationId: env.MANAGED_ORGANIZATION_ID, inspect });
}
