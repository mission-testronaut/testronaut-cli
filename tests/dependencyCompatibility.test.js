import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));

describe('runtime dependency compatibility', () => {
  it('keeps the Anthropic SDK and its telemetry API aligned with the lockfile', () => {
    const anthropic = lock.packages['node_modules/@anthropic-ai/sdk'];
    const telemetry = lock.packages['node_modules/@opentelemetry/api'];

    expect(pkg.dependencies['@anthropic-ai/sdk']).toBe('^1.11.0');
    expect(lock.packages[''].dependencies['@anthropic-ai/sdk'])
      .toBe(pkg.dependencies['@anthropic-ai/sdk']);
    expect(anthropic.version).toBe('1.11.0');
    expect(anthropic.dependencies['@opentelemetry/api']).toBe('^1.4.1');
    expect(telemetry.version).toBe('1.10.0');
  });

  it('keeps dotenv aligned across the manifest and lockfile', () => {
    const dotenv = lock.packages['node_modules/dotenv'];

    expect(pkg.dependencies.dotenv).toBe('^18.0.10');
    expect(lock.packages[''].dependencies.dotenv).toBe(pkg.dependencies.dotenv);
    expect(dotenv.version).toBe('18.0.10');
    expect(dotenv.engines.node).toBe('>=12');
  });

  it('records the Node runtime required by the installed Playwright version', () => {
    const playwright = lock.packages['node_modules/playwright'];
    expect(playwright.engines.node).toBe('>=20');
  });

  it('keeps the manifest, lockfile root, and installed Playwright versions aligned', () => {
    expect(pkg.dependencies.playwright).toBe('1.64.1');
    expect(lock.packages[''].dependencies.playwright).toBe(pkg.dependencies.playwright);
    expect(lock.packages['node_modules/playwright'].version).toBe('1.64.1');
    expect(lock.packages['node_modules/playwright-core'].version).toBe('1.64.1');
  });

  it('declares the minimum Node runtime required by Inquirer 14', () => {
    const inquirer = lock.packages['node_modules/inquirer'];
    expect(pkg.engines.node).toBe('>=20.18.1');
    expect(lock.packages[''].engines.node).toBe(pkg.engines.node);
    expect(pkg.dependencies.inquirer).toBe('^14.2.2');
    expect(lock.packages[''].dependencies.inquirer).toBe(pkg.dependencies.inquirer);
    expect(inquirer.version).toBe('14.2.2');
    expect(inquirer.engines.node).toContain('^20.17.0');
  });

  it('pins the patched Undici release and its minimum Node runtime', () => {
    const cheerio = lock.packages['node_modules/cheerio'];
    const undici = lock.packages['node_modules/undici'];

    expect(cheerio.dependencies.undici).toBe('^7.19.0');
    expect(undici.version).toBe('7.30.2');
    expect(undici.engines.node).toBe('>=20.18.1');
    expect(pkg.engines.node).toBe(undici.engines.node);
  });

  it('keeps Vitest on a patched Vite and Rolldown toolchain', () => {
    const vitest = lock.packages['node_modules/vitest'];
    const mocker = lock.packages['node_modules/@vitest/mocker'];
    const vite = lock.packages['node_modules/vite'];
    const rolldown = lock.packages['node_modules/rolldown'];

    expect(lock.packages[''].devDependencies.vitest).toBe(pkg.devDependencies.vitest);
    // Follow patch/minor updates while verifying the reviewed runner major and
    // the package actually executing this suite. npm ci validates the range.
    expect(vitest.version).toMatch(/^5\./);
    const installedVitest = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/vitest/package.json'), 'utf8'));
    expect(installedVitest.version).toBe(vitest.version);
    expect(vitest.engines.node).toContain('^22.12.0');
    expect(mocker.version).toBe(vitest.version);
    expect(vitest.dependencies['@vitest/mocker']).toBe(vitest.version);
    expect(vitest.peerDependencies.vite).toContain('^8.0.0');
    expect(vite.version).toBe('8.3.8');
    expect(vite.dev).toBe(true);
    expect(rolldown.version).toBe('1.2.19');
    expect(rolldown.dev).toBe(true);
  });
});

describe('development dependency compatibility', () => {
  it('keeps the Node.js type definitions aligned with the lockfile', () => {
    const nodeTypes = lock.packages['node_modules/@types/node'];

    expect(pkg.devDependencies['@types/node']).toBe('^26.5.0');
    expect(lock.packages[''].devDependencies['@types/node']).toBe(pkg.devDependencies['@types/node']);
    expect(nodeTypes.version).toBe('26.6.6');
    expect(nodeTypes.devOptional).toBe(true);
  });

  it('uses the reviewed fast-uri release through the Periapsis AJV toolchain', () => {
    const periapsis = lock.packages['node_modules/periapsis'];
    const ajv = lock.packages['node_modules/ajv'];
    const fastUri = lock.packages['node_modules/fast-uri'];

    expect(pkg.devDependencies.periapsis).toBe('^2.1.2');
    expect(periapsis.dependencies.ajv).toBe('^8.17.1');
    expect(ajv.dependencies['fast-uri']).toBe('^3.0.1');
    expect(fastUri.version).toBe('3.1.9');
    expect(fastUri.dev).toBe(true);
  });
});
