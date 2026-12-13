import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { prepareSourceRefresh } from '../tooling/prepare-source-refresh.ts';
import { verifySource } from '../tooling/verify-source.ts';

test('prepares a verified upstream refresh and reports additions, removals and configuration changes', async () => {
  await mkdir('artifacts/source-tests', { recursive: true });
  const fixture = await mkdtemp(resolve('artifacts/source-tests/refresh-'));
  const upstream = resolve(fixture, 'upstream');
  const pilot = resolve(fixture, 'pilot');
  await mkdir(resolve(upstream, 'docs'), { recursive: true });
  await mkdir(resolve(upstream, '.github/standards'), { recursive: true });
  await mkdir(resolve(pilot, 'docs'), { recursive: true });
  await writeFile(resolve(upstream, 'docs/index.md'), '# Original\n');
  await writeFile(resolve(upstream, 'docs/removed.md'), 'Old\n');
  await writeFile(resolve(upstream, 'mkdocs.yml'), 'site_name: original\n');
  await writeFile(resolve(upstream, 'mkdocs.shared.yml'), 'theme: material\n');
  await writeFile(resolve(upstream, '.github/standards/bijux-docs.sha'), `${'b'.repeat(40)}\n`);
  const git = (...args: string[]) => execFileSync('git', ['-C', upstream, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', 'docs', 'mkdocs.yml', 'mkdocs.shared.yml', '.github/standards/bijux-docs.sha');
  const commit = () => git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'source');
  commit();
  const original = git('rev-parse', 'HEAD');
  // Use the actual pilot replica as a valid starting lock, then create the fixture baseline.
  await cp('docs', resolve(pilot, 'docs'), { recursive: true });
  await cp('mkdocs.yml', resolve(pilot, 'mkdocs.yml'));
  await cp('mkdocs.shared.yml', resolve(pilot, 'mkdocs.shared.yml'));
  await cp('source-lock.json', resolve(pilot, 'source-lock.json'));
  const baseline = await prepareSourceRefresh(pilot, upstream, original);
  await rm(resolve(pilot, 'docs'), { recursive: true });
  await cp(resolve(baseline.output, 'docs'), resolve(pilot, 'docs'), { recursive: true });
  for (const name of ['mkdocs.yml', 'mkdocs.shared.yml', 'source-lock.json']) await cp(resolve(baseline.output, name), resolve(pilot, name));
  await writeFile(resolve(upstream, 'docs/index.md'), '# Changed\n');
  await writeFile(resolve(upstream, 'docs/added.md'), 'New\n');
  await rm(resolve(upstream, 'docs/removed.md'));
  await writeFile(resolve(upstream, 'mkdocs.yml'), 'site_name: changed\n');
  git('add', 'docs', 'mkdocs.yml');
  commit();
  const revision = git('rev-parse', 'HEAD');
  const result = await prepareSourceRefresh(pilot, upstream, revision);
  assert.deepEqual(result.changes, [
    { path: 'docs/added.md', change: 'added' }, { path: 'docs/index.md', change: 'modified' },
    { path: 'docs/removed.md', change: 'removed' }, { path: 'mkdocs.yml', change: 'modified' },
  ]);
  assert.equal((await verifySource(result.output)).revision, revision);
  assert.equal((await verifySource(pilot)).revision, original);
  assert.equal(await readFile(resolve(pilot, 'docs/index.md'), 'utf8'), '# Original\n');
  await assert.rejects(prepareSourceRefresh(pilot, upstream, revision), /EEXIST/);
  await assert.rejects(prepareSourceRefresh(pilot, upstream, 'HEAD'), /full commit SHA/);

  await symlink('index.md', resolve(upstream, 'docs/linked.md'));
  git('add', 'docs/linked.md');
  commit();
  await assert.rejects(prepareSourceRefresh(pilot, upstream, git('rev-parse', 'HEAD')), /unsupported upstream source entry/);
  await rm(resolve(upstream, 'docs/linked.md'));
  await writeFile(resolve(upstream, 'docs/lfs.bin'), 'version https://git-lfs.github.com/spec/v1\noid sha256:123\nsize 10\n');
  git('add', 'docs');
  commit();
  await assert.rejects(prepareSourceRefresh(pilot, upstream, git('rev-parse', 'HEAD')), /Git LFS pointer/);
  assert.equal((await verifySource(pilot)).revision, original);
});
