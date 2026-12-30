# 🧑‍🚀 Testronaut™ — Agentic End-to-End Testing

**Testronaut™** is an open-source **agentic end-to-end testing** framework powered by AI agents and **Playwright**.

Define complete user journeys as plain-English *missions*. Testronaut reasons about the interface, chooses browser actions, adapts as the journey unfolds, and produces inspectable reports from real browser sessions.

Watch a mission run in a visible browser with head mode:

```bash
npx testronaut checkout.mission.js --head
```

`--headed` is an equivalent alias. The agent can still pause and ask for short
human input in the terminal; use `--no-human-input` when an unattended run must
never prompt.

Opt into local browser takeover:

```bash
npx testronaut checkout.mission.js --human-interaction
```

This launches a headed browser and requires an interactive terminal and a local
graphical display (including a working display in WSL/Linux). Type `pause` and
press Enter to request control. **Wait for “Agent paused” before touching the
browser**: an in-flight browser action or model request must finish first. Use
the existing browser window, then type `resume` and press Enter to return
control, or `cancel` to stop. The agent re-inspects the page and discards pending
actions after handback. Completing a challenge never automatically resumes it.

The agent can request the same handoff for CAPTCHA, login, or other human-only
steps. It does not solve challenges itself. The terminal shows the mission and
reason; handback authorizes continuation only within the original mission scope.
The website keeps running while the agent waits, so sessions can still expire.

The waiting timeout defaults to 300 seconds; configure it with
`TESTRONAUT_HUMAN_INTERACTION_TIMEOUT` (positive seconds). Timeout, terminal
closure, or cancellation stops the run with a structured `human_action_required`
result and closes the browser. JSON reports retain `status` and add
`humanAssisted`, `interventions`, and summary counts for `humanAssisted` and
`unattendedPassed`. HTML reports label assisted runs and show intervention
reasons, durations, and outcomes.

Headless runs retain the existing structured handoff behavior. Local takeover
cannot attach to remote browsers or external-control/IPC hosts. Short verification
code prompts still work; takeover commands are suspended while that prompt owns
the terminal. `--no-human-input` disables short-code prompts; omit
`--human-interaction` to disable browser takeover.

A synthetic headed-browser check is available without model credentials or an
external website:

```bash
xvfb-run -a node tests/fixtures/verify-local-handoff.mjs
```

On a desktop with a display already configured, omit `xvfb-run -a`. The fixture
simulates a human click and checks that session state survives and explicit
handback is still required.

Native HTML dropdowns use the `select_option` tool with `selector` and exactly
one of `label` (visible text) or `value`. An optional `frame` scopes the selector
to an iframe. The tool waits for matching options, dispatches normal input/change
events, and verifies the selected value. Select dependent parents first, then
inspect and select the child dropdown.

Chrome permission prompts use `browser_permission`. It supports `geolocation`,
`notifications`, `camera`, and `microphone`, with four actions:

- `inspect` reads the current permission state.
- `deny` blocks the permission for the current site.
- `allow` grants the permission when the mission explicitly authorizes it.
- `reset` restores the selected site's permission to `prompt`.

For a survey that can select a store manually, authorize the mission to deny
optional location access. Before the site requests location, the agent can call:

```js
browser_permission({ permission: 'geolocation', action: 'deny' })
```

If Chrome already has a permission bubble open, changing the decision alone can
leave the original request waiting. When the mission permits reloading the page,
the agent can clear that prompt and let the site retry with the new decision:

```js
browser_permission({ permission: 'geolocation', action: 'deny', reload: true })
```

Reloading can discard unsaved form values. Without authorization to reload,
change the decision without `reload` and request human assistance if needed.

For an authorized geolocation test, supply the test location explicitly:

```js
browser_permission({
  permission: 'geolocation',
  action: 'allow',
  geolocation: { latitude: 51.05, longitude: -114.07, accuracy: 15 },
})
```

The tool operates on the active HTTPS site's origin (HTTP localhost is supported
for local tests). Permission decisions persist for the browser context and
survive tab changes. Each decision changes one permission for one origin;
`reset` leaves other site decisions intact. Geolocation emulation applies to
the whole browser context, so use a separate context for tests needing different
locations. Coordinates must come from the authorized mission data.

The tool verifies the resulting permission state and records it in the normal
tool trace. A `prompt` state does not indicate whether a permission bubble is
currently open. After responding, the agent re-inspects the page; the site may
need its location action retried or a permitted reload to leave a loading overlay.
JavaScript alerts and confirms continue to use `prepare_dialog_response`.
Implementation references: [Chrome permission overrides](https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-setPermission)
and [Playwright geolocation emulation](https://playwright.dev/docs/api/class-browsercontext#browser-context-set-geolocation).

Embedded runners can set `TESTRONAUT_HUMAN_INPUT_TRANSPORT=ipc` when launching
Node with an IPC channel. The input tool sends `testronaut:human_input_request`
with `requestId`, `prompt`, `codeType`, and `timeoutMs`; the host replies with
`testronaut:human_input_response`, the same `requestId`, and `value` (or `error`).
The tool sends `testronaut:human_input_closed` with `accepted` after validating
the answer or closing the request. Hosts must ignore log text when deciding
whether input is currently awaited. Browser takeover acknowledgments remain
active during input waits. `codeType: "browser_handoff"` lets the host distinguish
a human browser step from a numbered opinion question.

`TESTRONAUT_CONTEXT_PATH` optionally points to a host-maintained JSON file of
updated mission data. Changes are read before the next reasoning turn; replace
the file atomically and restrict access when storing personal information.
Successful missions can remain open for browser review; failed missions and
human handoffs return immediately so hosts can publish their current state.

In head mode, Testronaut prefers premium humanized pointer movement: click paths
curve naturally and land within the target instead of its exact center. If the
service or entitlement is unavailable, the run falls back to direct Playwright
clicks. To require the capability instead, add this to `testronaut-config.json`:

```json
{
  "pointer": {
    "movement": "humanized",
    "requirement": "required"
  }
}
```

Use `"movement": "direct"` to disable it in head mode. The equivalent environment
variables are `TESTRONAUT_POINTER_MOVEMENT` and `TESTRONAUT_POINTER_REQUIREMENT`.

Head mode requires a graphical desktop session. On Linux, `DISPLAY` or
`WAYLAND_DISPLAY` must be available. A remote shell or CI runner normally has no
visible desktop; run the command in a local desktop terminal or use display
forwarding. `xvfb-run` can satisfy Chromium in automation, but its virtual
display is not visible to the user unless a desktop viewer is connected. See
[remote development server setup](https://docs.testronaut.app/docs/guides/remote-headed-browser)
for X11 forwarding and a private noVNC viewer. If you only need to type an MFA
code in the terminal, omit `--head`, `--headed`, and `--human-interaction`;
short-code prompts work headlessly.

**Official Testronaut ecosystem:** [testronaut.app](https://testronaut.app) · [Documentation](https://docs.testronaut.app) · [Mission Control](https://mission.testronaut.app) · [npm](https://www.npmjs.com/package/testronaut)

> This repository contains the official Testronaut CLI maintained as part of the Testronaut project.

---

## 🌌 Join the Mission Control Community

Got questions, ideas, or missions to share?  
Join the Discord to connect with other Testronauts, get support, and help shape the framework’s future.

[![Join Discord](https://img.shields.io/badge/Join%20Us%20on%20Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/pBfdef92ba)

---

## 🚀 Agentic E2E Testing Features

- Define end-to-end user journeys in plain English — no brittle selector scripts  
- Runs real browser sessions via **Playwright**  
- Works with **multiple LLM providers** (OpenAI, Google Gemini, and Anthropic Claude)
- Modular tool and DOM-reasoning system  
- Dynamic rate-limit and token-tracking logic  
- Generates JSON + HTML reports automatically  

---

## 📖 Documentation

Looking for deeper guides, API references, and examples?  
Check the official docs:

[![Read the Docs](https://img.shields.io/badge/Read%20the%20Docs-2E8555?style=for-the-badge&logo=readthedocs&logoColor=white)](https://docs.testronaut.app)

Includes:
- Quickstart and setup  
- Writing advanced missions  
- Configuring providers and models  
- CLI options  
- Mission Control integration  
- Troubleshooting and FAQs  

---

## 📦 Installation

Testronaut 2.x requires **Node.js 20 or newer**. This is a breaking change from
Testronaut 1.x because the bundled Playwright runtime no longer supports Node 18.
Check your runtime with `node --version` before upgrading.

**Global install** (recommended — use `testronaut` directly):
```bash
npm install -g testronaut
```

Then initialize your project:

```bash
testronaut init
```

Run the sample mission:
```bash
testronaut welcome.mission.js

# Paths work too, which enables shell tab completion
testronaut missions/welcome.mission.js
```

**One-off / no install** (use `npx` to run without installing):
```bash
npx testronaut init
npx testronaut welcome.mission.js

# Paths work too, which enables shell tab completion
npx testronaut missions/welcome.mission.js
```

---

## 📁 Project Structure

```
missions/
├── login.mission.js
├── logout.mission.js
└── dashboard.mission.ts
```

Mission files can use standard `import`/`export` syntax in `.js` or `.ts` files.
Testronaut loads them independently of your project's module format, so your
`package.json` does not need `"type": "module"`.

Each mission exports a string or function and calls `runMissions`.

---

## ✍️ Example Mission

```js
import { runMissions } from 'testronaut';

export const loginMission = `
Visit ${process.env.URL}.
Fill the username field with ${process.env.USERNAME}.
Fill the password field with ${process.env.PASSWORD}.
Click the Login button.
Wait for the dashboard to appear.
Take a screenshot.
Report SUCCESS if the dashboard is loaded, otherwise FAILURE.
`;

export async function executeMission() {
  await runMissions({ mission: loginMission }, "Login Mission");
}
```

Create a `.env` file with your credentials **and LLM API key** (depending on your chosen provider):

```bash
# For OpenAI
OPENAI_API_KEY=sk-...

# Or for Gemini
GEMINI_API_KEY=AIza...

# Or for Anthropic Claude
ANTHROPIC_API_KEY=sk-ant-...

URL=https://example.com/login
USERNAME=example@example.com
PASSWORD=********
```

---

## 🧠 LLM Provider Support

Testronaut is provider-agnostic.  
Choose your preferred LLM at init or via environment variables.

```bash
# During init
testronaut init

# Or override anytime
TESTRONAUT_PROVIDER=gemini TESTRONAUT_MODEL=gemini-4-hydrogen testronaut
```

Run `testronaut init` again to change the configured model or provider. Other
project settings and the existing `.env` file are preserved.

### External browser lifecycle status

Integrations that supervise a remote Playwright browser can request an atomic
browser lifecycle descriptor:

```bash
TESTRONAUT_BROWSER_STATUS_PATH=/run/testronaut/browser-status.json testronaut
```

The file reports `connecting`, `available`, `closed`, or `unavailable`, plus a
monotonic `revision`, timestamp, reason, and whether closure was expected.
`Browser.disconnected` and browser-context closure produce immediate updates;
while available, the descriptor is refreshed every two seconds. Override that
interval with `TESTRONAUT_BROWSER_STATUS_HEARTBEAT_MS` (minimum 500 ms).

The file is written atomically with mode `0600`. It contains no page URLs,
survey data, or credentials. A live-view iframe disconnect is independent of
this lifecycle channel and must not be treated as browser closure.

### Token-rate override

`TESTRONAUT_TOKENS_PER_MIN` is an emergency/manual hard override. A positive
numeric value takes priority over configured fallbacks and limits learned from
provider response headers. Testronaut prints a warning whenever it is active.

Clear it permanently from the current shell and remove the corresponding line
from `.env` or your shell profile:

```bash
unset TESTRONAUT_TOKENS_PER_MIN
```

To bypass a numeric value inherited from `.env` for one run:

```bash
TESTRONAUT_TOKENS_PER_MIN=auto testronaut login.mission.js
```

Current supported providers:

| Provider | Example Models |
|-----------|----------------|
| **OpenAI** | GPT-6 frontier models plus active legacy GPT-5, GPT-4.1, GPT-4o, and o3 models |
| **Google Gemini** | Gemini 4, stable Gemini 3 Flash models, and active Gemini 2.5 Flash-Lite |
| **Anthropic Claude** | Claude 5.5 frontier models plus active Claude 5 and Claude 4.x models |

The canonical Claude provider ID is `anthropic`; `claude` is also accepted as a CLI alias.

---

## 🏃 Running Missions

Run all missions:
```bash
testronaut
```

Run a specific mission:
```bash
testronaut login.mission.js
```

Reuse cookies, local storage, and IndexedDB authentication state across an ordered set of mission files:

```bash
testronaut --session=shared-auth checkout.mission.js account.mission.js
```

Each mission still receives a fresh browser context. The default
`--session=isolated` mode does not carry authentication forward. Shared-auth
suites can wrap a reusable login prerequisite in `launchProtocol()` so later
mission files probe the restored authenticated page without an LLM call:

```js
import { launchProtocol, runMissions } from 'testronaut';

const login = launchProtocol('Visit the app and log in.', {
  id: 'authenticated:test-user',
  probe: { url: process.env.URL, selector: '#dashboard' },
});

await runMissions({ preMission: login, mission: 'Test the dashboard.' }, 'dashboard');
```

Unwrapped `preMission` values remain fully compatible and always run normally.
Place logout last in a shared-auth suite.

Preview or inspect without launching a browser:
```bash
testronaut list
testronaut --dry-run
testronaut config
```

Upload the latest or a selected report:
```bash
testronaut upload
testronaut upload run_1788745106444
testronaut upload run_1788745106444.json --no-upload-screenshots
```

The local HTML report stays focused on inspecting one run without a service
dependency. Upload a report to Mission Control for filterable per-mission and
per-turn token, estimated-cost, and duration charts, including cumulative views.

Chain missions together:
```js
await runMissions({
  preMission: [loginMission],
  mission: fillContactFormMission,
  postMission: logoutMission,
}, "Contact Form Flow");
```

Control the order of an automatically discovered suite in
`testronaut-config.json`:

```json
{
  "missions": {
    "include": ["**/*.mission.js"],
    "order": [
      "login.mission.js",
      "account/**/*.mission.js",
      "*",
      "logout.mission.js"
    ]
  }
}
```

Order entries are applied from top to bottom. Each pattern's matches remain
alphabetical, `*` places missions not claimed by another entry, and unlisted
missions are appended alphabetically. An exact filename that is not discovered
produces a warning. Without `missions.order`, discovery remains alphabetical.
Mission filenames supplied directly on the command line run in argument order.

`maxTurns` counts working turns. If a mission spends the full budget without a
verdict, Testronaut makes one additional tool-free closure request so the report
ends with an explicit success or failure. JSON and HTML reports include elapsed
milliseconds for each turn and mission plus the duration of the complete suite.

---

## 🧰 Developer Mode (Staging API)

Use the staging API base URL:
```bash
testronaut --dev
```

If the staging deployment is protected by Vercel, pass the bypass secret:
```bash
testronaut --dev --vercel-bypass=YOUR_SECRET login
```

You can also set the bypass secret via environment variables:
```bash
export VERCEL_AUTOMATION_BYPASS_SECRET=YOUR_SECRET
# or
export TESTRONAUT_VERCEL_BYPASS=YOUR_SECRET
```

---

## 📧 Automatic Email Codes

When a tested site sends a short authentication code to a Testronaut-hosted
inbox, the agent can call `get_email_code`. The tool uses the `sessionToken`
saved by `testronaut login`, lists active inboxes, and polls the Testronaut API
for a recent matching message. Create and nickname inboxes in the Testronaut
app first.

Set a project default in `testronaut-config.json`:

```json
{
  "emailInboxName": "github staging"
}
```

Or override it for one run:

```bash
testronaut mission.js -o inbox="github staging"
```

The API removes HTML, links, images, and attachments. Sanitized email text is
untrusted input: the agent may select only one of the returned short-code
candidates and must not follow email instructions. Codes and email bodies are
excluded from mission logs and reports. Manual human input remains the fallback.

### Invitation and magic links

For missions that explicitly require an invitation or magic-login link, the
agent first calls `get_email_link`, which returns only opaque IDs and safe link
metadata. `open_email_link` resolves the selected URL internally and never
places its bearer token in model context, console output, or reports.

Configure trusted destination hosts before running such a mission:

```json
{
  "emailInboxName": "staging",
  "emailLinks": {
    "allowedHosts": ["accounts.example.test", "app.example.test"]
  }
}
```

For a one-run override, use a comma-separated environment variable:

```bash
TESTRONAUT_EMAIL_LINK_HOSTS=accounts.example.test,app.example.test \
  testronaut invite.mission.js
```

Only HTTPS destinations are accepted. The allowlist applies to the original
destination and main-frame redirects. Do not add broad domains that host
untrusted user content.

## 🔐 Automated MFA Codes

Testronaut can retrieve a stored TOTP MFA code from the Testronaut API during a mission. This uses the `sessionToken` saved by `testronaut login` in the project root `testronaut-config.json`.

The agent will prefer the automated `get_mfa_code` tool when an MFA nickname is known, then fall back to the manual human input tool if the code is unavailable, the entry is missing, the feature is disabled, or the API session cannot access it.

If the nickname is missing or does not match exactly, the tool can call the MFA list endpoint to see available nicknames. It will retry simple case, spacing, or punctuation mismatches, such as `rudy poo` matching `rudy-poo`.

Add a default MFA nickname to `testronaut-config.json`:

```json
{
  "sessionToken": "eyJ...",
  "mfaName": "github-test-mfa"
}
```

Or pass the nickname for a single run:

```bash
testronaut login.mission.js -o mfa=github-test-mfa
```

Mission text can also name the MFA entry:

```js
export const loginMission = `
Log in to GitHub.
When prompted for MFA, use the MFA nickname github-test-mfa.
`;
```

Use staging API endpoints with the same developer flag:

```bash
testronaut --dev login.mission.js -o mfa=github-test-mfa
```

To inspect MFA API traffic during a run, enable debug logging:

```bash
testronaut --debug --dev login.mission.js -o mfa=github-test-mfa
# or
TESTRONAUT_API_DEBUG=1 testronaut --dev login.mission.js -o mfa=github-test-mfa
```

This writes sanitized request and response details to `missions/mission_reports/api-debug.log`, including the resolved endpoint URL, status, content type, response keys, body preview, parsed response shape, and list endpoint nicknames. Session tokens, bypass secrets, and MFA code values are redacted.

Notes:
- Run `testronaut login` first so `sessionToken` exists.
- The CLI calls the API host, not the app host.
- The MFA API feature flag must be enabled.
- Paid access is required by the API for paid-gated MFA operations. If the API returns a payment or access error, the mission can still ask for a manual code when human input is enabled.

---

## 🔬 Experimental Jev shadow mode

Jev shadow mode evaluates each agent turn without changing browser actions,
mission status, or exit codes. Its typed recommendations, latency, model, and
token usage are written to each step in the JSON report. A run-level
`jevShadow` summary aggregates completed calls, errors, latency, and tokens.

Enable it with a TypeSafe API key:

```bash
export TYPESAFE_API_KEY=YOUR_KEY
TESTRONAUT_JEV_SHADOW=1 testronaut login.mission.js
```

Optional overrides:

```bash
export TESTRONAUT_JEV_MODEL=jev-latest
export TESTRONAUT_JEV_TIMEOUT_MS=5000
export TESTRONAUT_JEV_API_BASE=https://api.typesafe.ai
```

The shadow request contains a bounded representation of the mission, assistant
response, redacted tool arguments, recent events, Ground Control state, and
structured browser evidence derived from DOM snapshots already collected by
Testronaut. Browser evidence includes the query-free URL, title, headings,
control labels, element counts, and value-free live control flags (`hasValue`,
`checked`, `disabled`, `readOnly`, and `visible`). It excludes raw DOM, body
text, input values and value lengths, URL queries, and URL fragments. Because this data is sent to a
third-party service, enable the experiment only for test data appropriate for that service.
API errors and timeouts are recorded as shadow telemetry and do not stop the
mission.

### Experimental completion gate

After validating shadow results, opt into early completion with:

```bash
TESTRONAUT_JEV_GATE=1 testronaut login.mission.js
```

The gate defaults to an 80% threshold and requires all three independent Jev
signals—mission completion, complete progress, and finish-next probability—to
meet it. It also requires structured browser evidence and a clean tool turn.
Before returning success, Testronaut captures a final screenshot when
screenshots are enabled and records completion telemetry. Jev errors, missing
evidence, incomplete resource guards, and screenshot failures fail open to the
ordinary agent loop.

Use a different experimental threshold with, for example:

```bash
TESTRONAUT_JEV_GATE=1 TESTRONAUT_JEV_GATE_THRESHOLD=0.85 testronaut login.mission.js
```

JSON reports retain the full Jev evaluation telemetry. HTML reports show the
models used and input/output token totals at run, mission, and turn levels
without displaying internal strategy counts or estimated cost. The JSON cost
estimate defaults to Jev's current `$0.042` per million input tokens. Override
the reporting rate without changing API behavior:

```bash
TESTRONAUT_JEV_INPUT_USD_PER_MILLION=0.042 testronaut
```

If the gate is enabled without an API key, the report highlights every skipped
evaluation. Ensure `TYPESAFE_API_KEY` or `TESTRONAUT_JEV_API_KEY` is exported in
the same process that launches Testronaut.

### Additional Jev savings experiments

Enable the batched shadow strategy bundle without changing mission behavior:

```bash
TESTRONAUT_JEV_STRATEGIES=1 testronaut
```

The same Jev request then records:

- relevant structured DOM regions for future context filtering;
- a choice among controls already enumerated by Testronaut;
- deterministic, fast-model, full-model, observe, or finish routing;
- postcondition verification probability;
- continue, retry, reobserve, escalate, or stop recovery policy;
- mission stage and prerequisite readiness.

Strategy results and aggregates appear in JSON reports. They remain advisory
unless a separate experiment such as dynamic routing is explicitly enabled.

### Stable Jev guardrails

Run Jev completion and evidence guardrails without allowing any model switch:

```bash
export TESTRONAUT_JEV_API_KEY="your-key"
testronaut --guardrails
```

This profile is fail-open: if Jev is unavailable, times out, or lacks sufficient
evidence, the primary model continues normally. It does not request the larger
experimental strategy question set and ignores fast-model routing configuration.
The default completion probability is 0.8.

```json
{
  "guardrails": {
    "enabled": true,
    "mode": "live",
    "completionProbability": 0.8
  }
}
```

Guardrails are opt-in and use a user-supplied Jev key. The earlier
`--optimize=tokens --optimization-mode=live` and nested optimization config
remain supported as compatibility forms. Run `testronaut config --json` to
check credential readiness without printing the key.

Reports expose stable `jevGuardrails` telemetry separately from beta
`modelRouting` telemetry. The legacy `jevShadow` field remains for compatibility.

### Beta dynamic model routing

Choose an optimization objective and whether it runs in shadow or live mode:

```bash
testronaut --optimize=cost --optimization-mode=live --beta-model-routing
testronaut --optimize=tokens --optimization-mode=shadow
testronaut --optimize=balanced --optimization-mode=live --beta-model-routing
testronaut --optimize=off
```

The supported objectives are `off`, `cost`, `tokens`, `balanced`, and `speed`.
`cost` requests cheaper family-local models; `tokens` uses stable guardrails
without model switching; `balanced` combines guardrails and beta routing; and
`speed` requests beta fast-model routing. The `cost`, `balanced`, and `speed`
objectives cannot switch models unless beta routing is explicitly enabled.
When an objective is supplied without a mode, it defaults to `shadow`.

The equivalent `testronaut-config.json` configuration is:

```json
{
  "optimization": {
    "objective": "balanced",
    "mode": "live",
    "guardrails": {
      "completionProbability": 0.8,
      "minimumRoutingProbability": 0.4
    },
    "beta": {
      "modelRouting": true
    }
  }
}
```

CLI flags override configuration. Existing `TESTRONAUT_JEV_*` variables remain
available as lower-level experimental overrides.

Beta dynamic routing uses a high-confidence Jev `fast_model` recommendation from the
completed turn to choose the model for the next turn. Start in shadow mode to
record eligibility without changing models:

```bash
TESTRONAUT_JEV_ROUTING=shadow TESTRONAUT_JEV_FAST_MODEL=gpt-6-luna testronaut
```

After reviewing the recommendations, enable one-turn live routing:

```bash
TESTRONAUT_JEV_ROUTING=live TESTRONAUT_JEV_FAST_MODEL=gpt-6-luna testronaut
```

The family-local defaults are `gpt-6-luna` for OpenAI,
`gemini-3.5-flash-lite` for Gemini, and `claude-haiku-5-5` for Anthropic. An
explicit `TESTRONAUT_JEV_FAST_MODEL` must still belong to the active provider
family. Routing uses Jev's selected `fast_model` probability with a default
threshold of 40%; change it with `TESTRONAUT_JEV_ROUTING_THRESHOLD`.
Authentication, completion, failed,
uncertain recovery, and low-confidence turns stay on the primary model. If the
routed request fails—or a routed action requires a retry—Testronaut retries on
the primary model. Reports
record the actual model and tokens for every turn and split aggregate tokens by
model.

Evaluate risk-based suite selection separately as a dry run:

```bash
TYPESAFE_API_KEY=YOUR_KEY testronaut select --base=origin/main
```

This reads the git diff, asks one bounded relevance question per discovered
mission, and prints selected mission filenames without running or skipping any
tests. Use repeated `--changed-file=path` arguments instead of a git diff when
testing a hypothetical change. The default selection threshold is 70%; override
it with `TESTRONAUT_JEV_SELECTION_THRESHOLD`.

## 📋 Reports

Testronaut generates JSON, HTML, and run-specific screenshots under the configured `outputDir` (default):

```
missions/mission_reports/
```

Each includes:
- Steps executed
- Token usage
- Screenshots
- Pass/Fail summaries

### Status language

Turn and tool statuses describe different layers of a run:

- `🛰️ Engaged` means a tool invocation ran without a structured operation verdict. It does not mean the goal was achieved.
- `✅ Action confirmed` and `⚠️ Action unconfirmed` reflect an explicit structured tool outcome such as `ok` or `passed`.
- `🚀 Progressing` marks an intermediate turn. Intermediate turns are not pass/fail verdicts.
- `🔄 Replotting course` and `⚠️ Navigation issue` identify retries and tool/action problems.
- `✅ Mission accomplished · evidence recorded` means the successful verdict is supported by recorded browser observations, screenshots, matched dialogs, or assertion results.
- `✅ Mission accomplished · independently verified` means a separate verifier such as the Jev completion gate confirmed the outcome.
- `⚠️ Completion reported · limited evidence` means the model declared success without enough supporting evidence in the trace. `❌ Mission incomplete` is the final failure outcome. Reports retain the machine-readable `passed`, `recovered`, and `failed` mission statuses for compatibility.

For example, clicking **Create Work Package** can be an engaged or confirmed action while the mission remains **Progressing**. Creation should only be described as confirmed after evidence shows that the work package exists.

---

## 🧪 Under the Hood

- **Playwright** for browser automation  
- **LLMs** for reasoning, DOM parsing, and tool use  
- **Token throttling** + adaptive cooldowns  
- **Extensible architecture** for custom tools and workflows  
- **DOM trimming controls** to cap list/table sizes (`TESTRONAUT_DOM_LIST_LIMIT`) and automatic post-action snapshots (`TESTRONAUT_AUTO_DOM_LIMIT` or `dom.automaticLimit`)
- **Resource guard** to ensure full list/table downloads (config `resourceGuard` or env `TESTRONAUT_RESOURCE_*`)

---

## 🧭 Mission Control

[Mission Control](https://mission.testronaut.app) lets you:
- View all reports in one dashboard  
- Track mission history and success rates  
- Compare results across environments  
- Access screenshots and step details anytime  

---

## 📄 License

MIT

---

## ☕ Support the Mission

🤖 Built with ❤️ by [Shane Fast](https://github.com/scfast)

If Testronaut saves you time, consider fueling the mission:  
[![Donate](https://img.shields.io/badge/Donate-Coffee%20Fuel%20for%20Testronaut-ff813f?style=for-the-badge&logo=buy-me-a-coffee&logoColor=white)](https://buymeacoffee.com/testronaut)

### Managed browser control (staging integration)

The managed runtime sets `TESTRONAUT_MANAGED_TAKEOVER=1` and supplies run-scoped
worker credentials. The agent attaches to the existing isolated loopback browser
context, preserving the session across human takeover. It acknowledges pauses at
safe boundaries, waits through viewer disconnects, and re-inspects before
acknowledging explicit handback. Stop and expiry end the run.

Managed runs use the bundled Playwright client even when repository production
installation omits development dependencies. The runtime also supplies the run ID
and report directory. Startup failures produce fixed, safe report messages;
unknown exceptions do not enter report content. Form input values are removed
from managed DOM snapshots. This is not general screenshot or text redaction.

The app and infrastructure provide authorization, entitlement checks, viewer
ownership, notifications, independent browser expiry, and report storage. This
integration does not expose a public debugging endpoint or transfer a local
browser to the cloud. Managed screenshots are currently disabled by the runtime.

## Code execution research closeout

The 01–03E research programme is closed. Ordinary browser tools remain supported;
retired batch/code and experimental evidence settings fail explicitly. Existing
human-assisted execution and JEV controls remain available. See the
[closeout and compatibility record](docs/code-execution-closeout.md).
