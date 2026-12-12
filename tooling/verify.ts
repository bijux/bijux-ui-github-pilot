import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const image = 'ghcr.io/bijux/bijux-ui@sha256:b959d367cbf9b0198f9eca3bac15b620a05257e64fb838c62f55f7faba56007e';
const project = resolve('artifacts/project');
await mkdir(resolve(project, 'artifacts'), { recursive: true });
await cp('docs', resolve(project, 'docs'), { recursive: true });
const uid = process.getuid?.();
const gid = process.getgid?.();
assert.ok(uid !== undefined && gid !== undefined && uid !== 0);
const run = (args: string[]) => spawnSync('docker', [
  'run', '--rm', '--network', 'none', '--read-only', '--user', `${uid}:${gid}`,
  '--mount', `type=bind,src=${project},dst=/project,readonly`,
  '--mount', `type=bind,src=${resolve(project, 'artifacts')},dst=/project/artifacts`,
  image, ...args,
], { encoding: 'utf8' });
const build = run(['build', '--project', '/project', '--output', 'artifacts/site']);
assert.equal(build.status, 0, build.stderr);
const check = run(['check', '--project', '/project', '--site', 'artifacts/site']);
assert.equal(check.status, 0, check.stderr);
await writeFile(resolve(project, 'docs/index.md'), '# Changed after build\n');
const stale = run(['check', '--project', '/project', '--site', 'artifacts/site']);
assert.notEqual(stale.status, null);
assert.notEqual(stale.status, 0);
assert.match(stale.stderr, /stale|modified/);
process.stdout.write('Pinned candidate built and verified the fixture; stale output was rejected.\n');
