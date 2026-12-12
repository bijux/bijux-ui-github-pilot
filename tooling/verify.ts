import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const image = 'ghcr.io/bijux/bijux-ui@sha256:b933e62942c9a8346b1e4b5127df09b9791321ac290d7642ea88c81a027fe367';
const project = resolve('artifacts/project');
await mkdir(resolve(project, 'artifacts'), { recursive: true });
await cp('docs', resolve(project, 'docs'), { recursive: true });
const video = Buffer.from('000000186674797069736f6d0000000069736f6d69736f32', 'hex');
await writeFile(resolve(project, 'docs/clip.mp4'), video);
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
const html = await readFile(resolve(project, 'artifacts/site/index.html'), 'utf8');
assert.match(html, /aria-label="Footnote 1"/);
assert.match(html, /Synthetic source detail/);
assert.match(html, /language-mermaid/);
assert.match(html, /diagram-runtime\.js/);
assert.match(html, /Evidence \+ context/);
assert.match(html, /<title>Pilot documentation<\/title>/);
assert.match(html, /class="table-align-right"/);
assert.match(html, /<video controls="" aria-label="Synthetic clip" src="clip\.mp4"><\/video>/);
assert.deepEqual(await readFile(resolve(project, 'artifacts/site/clip.mp4')), video);
const source = resolve(project, 'docs/index.md');
await writeFile(source, `${await readFile(source, 'utf8')}\nChanged after build.\n`);
const stale = run(['check', '--project', '/project', '--site', 'artifacts/site']);
assert.notEqual(stale.status, null);
assert.notEqual(stale.status, 0);
assert.match(stale.stderr, /stale|modified/);
process.stdout.write('Pinned candidate built and verified the fixture; stale output was rejected.\n');
