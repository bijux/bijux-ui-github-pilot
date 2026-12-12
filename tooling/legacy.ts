import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const reference = '38f42c94bd0219c828083096673895790546d669';
const root = resolve('artifacts/reference-std');
await mkdir('artifacts', { recursive: true });
execFileSync('git', ['clone', '--filter=blob:none', '--no-checkout', 'https://gitlab.com/bijux-oss/bijux-std.git', root], { stdio: 'inherit' });
execFileSync('git', ['checkout', '--detach', reference], { cwd: root, stdio: 'inherit' });
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), reference);
assert.equal(process.version, 'v24.21.0');
const run = (command: string, args: string[], env: NodeJS.ProcessEnv = process.env) =>
  execFileSync(command, args, { cwd: root, env, stdio: 'inherit' });
run('make', ['ui-test-install-docs']);
run('make', ['ui-test-install']);
run('npm', ['--prefix', 'artifacts/bijux-docs/node-runtime', 'exec', '--', 'playwright', 'install', '--with-deps', 'chromium', 'firefox', 'webkit'], {
  ...process.env, PLAYWRIGHT_BROWSERS_PATH: resolve(root, 'artifacts/bijux-docs/playwright/browsers'),
  npm_config_cache: resolve(root, 'artifacts/bijux-docs/npm-cache'),
});
run('make', ['ui-test-navigation']);
