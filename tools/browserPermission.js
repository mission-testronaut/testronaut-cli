export const BROWSER_PERMISSIONS = ['geolocation', 'notifications', 'camera', 'microphone'];
const SETTINGS = { allow: 'granted', deny: 'denied', reset: 'prompt' };
const contextSessions = new WeakMap();

async function permissionSession(context, page) {
  if (!contextSessions.has(context)) {
    const pending = (async () => {
      const pageSession = await context.newCDPSession(page);
      let targetInfo;
      try { ({ targetInfo } = await pageSession.send('Target.getTargetInfo')); }
      finally { await pageSession.detach().catch(() => {}); }
      // Chrome removes permission overrides when their owning CDP session
      // detaches. A browser-level session also survives tab closure/navigation.
      const session = await context.browser().newBrowserCDPSession();
      context.once('close', () => { void session.detach().catch(() => {}); });
      return { session, browserContextId: targetInfo.browserContextId };
    })();
    contextSessions.set(context, pending);
    pending.catch(() => { contextSessions.delete(context); });
  }
  return contextSessions.get(context);
}

function testLocation(value) {
  const { latitude, longitude, accuracy = 0 } = value || {};
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0) {
    throw new Error('Allowing geolocation requires explicit test coordinates: latitude [-90, 90], longitude [-180, 180], and optional nonnegative accuracy.');
  }
  return { latitude, longitude, accuracy };
}

export async function browserPermission(browser, { permission, action = 'inspect', geolocation, reload = false } = {}) {
  if (!BROWSER_PERMISSIONS.includes(permission)) throw new Error(`Unsupported browser permission: ${permission || '(missing)'}.`);
  if (action !== 'inspect' && !Object.hasOwn(SETTINGS, action)) throw new Error(`Unsupported browser permission action: ${action}.`);
  if (geolocation !== undefined && (permission !== 'geolocation' || action !== 'allow')) {
    throw new Error('Test coordinates are only supported when allowing geolocation.');
  }
  if (typeof reload !== 'boolean' || (reload && action === 'inspect')) throw new Error('reload requires an allow, deny, or reset action and a boolean value.');
  const location = permission === 'geolocation' && action === 'allow' ? testLocation(geolocation) : null;
  const page = browser.page;
  if (!page || page.isClosed()) throw new Error('No active browser page.');
  const url = new URL(page.url());
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('Browser permissions require an active HTTPS page (or HTTP localhost). Navigate to the mission site first.');
  }
  const origin = url.origin;
  const query = () => page.evaluate(async name => {
    if (!navigator.permissions) throw new Error('Permissions API unavailable.');
    return (await navigator.permissions.query({ name })).state;
  }, permission);
  const before = await query();
  if (action === 'inspect') {
    return { ok: true, origin, permission, state: before, note: 'A prompt state means no decision is stored; it does not prove a prompt is currently open.' };
  }

  const context = page.context();
  const { session, browserContextId } = await permissionSession(context, page);
  // Incognito/test contexts have an ID; the default context used by a hosted
  // Chrome session does not. Never substitute a different context or omit the
  // origin, which would otherwise apply the override to every site.
  if (new URL(page.url()).origin !== origin) throw new Error('Page changed origin; inspect the current page and retry.');
  if (location) await context.setGeolocation(location);
  await session.send('Browser.setPermission', {
    permission: { name: permission }, setting: SETTINGS[action], origin,
    ...(browserContextId ? { browserContextId } : {}),
  });
  // An existing native prompt can retain its original pending request after
  // the override changes. An explicitly authorized reload removes that prompt
  // and lets the site retry against the new decision.
  if (reload) await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  if (new URL(page.url()).origin !== origin) throw new Error('Page changed origin before permission could be verified.');
  const state = await query();
  if (state !== SETTINGS[action]) throw new Error(`Browser permission was not confirmed: expected ${SETTINGS[action]}, observed ${state}.`);
  return {
    ok: true, origin, permission, action, previousState: before, state, reloaded: reload,
    ...(location ? { geolocation: location, geolocationScope: 'browser_context' } : {}),
    note: action === 'reset'
      ? 'Only this permission for this origin was reset. A future request may prompt again.'
      : 'Re-inspect the page. A prompt already open before the change may require an authorized reload before the site retries with the new decision.',
  };
}
