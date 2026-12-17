const DEFAULT_API_BASE = 'https://api.testronaut.app';

const clean = value => typeof value === 'string' ? value.trim() : '';

export class HumanizedPointerUnavailableError extends Error {}

export async function requestHumanizedTrajectory({
  start,
  target,
  seed,
  apiBase,
  sessionToken,
  fetchImpl = fetch,
}) {
  if (!clean(sessionToken)) {
    throw new HumanizedPointerUnavailableError('Humanized pointer movement needs a Testronaut login. Run `testronaut login`.');
  }
  const base = (clean(apiBase) || DEFAULT_API_BASE).replace(/\/+$/, '');
  const bypass = clean(process.env.VERCEL_AUTOMATION_BYPASS_SECRET) || clean(process.env.TESTRONAUT_VERCEL_BYPASS);
  let response;
  try {
    response = await fetchImpl(`${base}/api/pointer/trajectory`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${sessionToken}`,
        'Content-Type': 'application/json',
        ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}),
      },
      body: JSON.stringify({ start, target, seed }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (error) {
    throw new HumanizedPointerUnavailableError(`Humanized pointer API unavailable: ${error?.message || error}`);
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new HumanizedPointerUnavailableError(body?.error || `Humanized pointer API returned ${response.status}`);
  }
  if (!Array.isArray(body?.points) || body.points.length < 2 || body.points.some(point =>
    !Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !Number.isFinite(point?.t)
  )) {
    throw new HumanizedPointerUnavailableError('Humanized pointer API returned an invalid trajectory');
  }
  return body;
}
