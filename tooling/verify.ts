import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const image = 'ghcr.io/bijux/bijux-ui@sha256:b60e0475ca5002ed0213c8bbf7b04f0d0359798ffbf03c62a8b3f55cae620d15';
const previousImage = 'ghcr.io/bijux/bijux-ui@sha256:1261f123c9ff2f7550bc1a056620bca0b156d634b984d80bb4d7ee003d3a545c';
const project = resolve('artifacts/project');
await mkdir(resolve(project, 'artifacts'), { recursive: true });
await cp('docs', resolve(project, 'docs'), { recursive: true });
const video = Buffer.from('000000186674797069736f6d0000000069736f6d69736f32', 'hex');
await writeFile(resolve(project, 'docs/clip.mp4'), video);
const captions = 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHello.\n';
await writeFile(resolve(project, 'docs/clip.vtt'), captions);
const uid = process.getuid?.();
const gid = process.getgid?.();
assert.ok(uid !== undefined && gid !== undefined && uid !== 0);
const run = (args: string[], selectedImage = image) => spawnSync('docker', [
  'run', '--rm', '--network', 'none', '--read-only', '--user', `${uid}:${gid}`,
  '--mount', `type=bind,src=${project},dst=/project,readonly`,
  '--mount', `type=bind,src=${resolve(project, 'artifacts')},dst=/project/artifacts`,
  selectedImage, ...args,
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
assert.match(html, /name="description" content="Synthetic evidence"/);
assert.match(html, /name="bijux:review_scope" content="Synthetic example"/);
assert.match(html, /class="table-align-right"/);
assert.match(html, /<track kind="captions" src="clip\.vtt" srclang="en" label="English">/);
assert.deepEqual(await readFile(resolve(project, 'artifacts/site/clip.mp4')), video);
assert.equal(await readFile(resolve(project, 'artifacts/site/clip.vtt'), 'utf8'), captions);
const rawSearch = await readFile(resolve(project, 'artifacts/site/search-index.json'), 'utf8');
assert.doesNotMatch(rawSearch, /[<>&]/);
const search: unknown = JSON.parse(rawSearch);
assert.ok(Array.isArray(search) && search.some((item: unknown) => typeof item === 'object' && item !== null && 'title' in item && item.title === 'Pilot documentation'));
assert.ok(search.some((item: unknown) => typeof item === 'object' && item !== null && 'text' in item && typeof item.text === 'string' && item.text.includes('<script>synthetic & example</script>')));
assert.match(await readFile(resolve(project, 'artifacts/site/search.html'), 'utf8'), /search-runtime\.js/);
const legacyConfig = resolve(project, 'mkdocs.yml');
await writeFile(legacyConfig, 'site_name: Legacy\nplugins:\n  - search\n');
const legacy = run(['check', '--project', '/project', '--site', 'artifacts/site']);
assert.notEqual(legacy.status, null);
assert.notEqual(legacy.status, 0);
assert.match(legacy.stderr, /MkDocs configuration.*not supported/);
await unlink(legacyConfig);
const rollbackBuild = run(['build', '--project', '/project', '--output', 'artifacts/rollback'], previousImage);
assert.equal(rollbackBuild.status, 0, rollbackBuild.stderr);
const rollbackCheck = run(['check', '--project', '/project', '--site', 'artifacts/rollback'], previousImage);
assert.equal(rollbackCheck.status, 0, rollbackCheck.stderr);
const rollbackHtml = await readFile(resolve(project, 'artifacts/rollback/index.html'), 'utf8');
assert.match(rollbackHtml, /<title>Pilot documentation<\/title>/);
assert.match(rollbackHtml, /Synthetic source detail/);
const source = resolve(project, 'docs/index.md');
await writeFile(source, `${await readFile(source, 'utf8')}\nChanged after build.\n`);
const stale = run(['check', '--project', '/project', '--site', 'artifacts/site']);
assert.notEqual(stale.status, null);
assert.notEqual(stale.status, 0);
assert.match(stale.stderr, /stale|modified/);
process.stdout.write('Pinned candidate and previous digest built and verified the same fixture; stale output was rejected.\n');
