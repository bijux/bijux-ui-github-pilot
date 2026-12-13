import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { verifySource } from '../tooling/verify-source.ts';
import { verifyUpstream } from '../tooling/verify-upstream.ts';

async function fixture(): Promise<string> {
  await mkdir('artifacts/source-tests', { recursive: true });
  const root = await mkdtemp(resolve('artifacts/source-tests/replica-'));
  await mkdir(resolve(root, 'docs'));
  const files = [];
  for (const path of ['docs/index.md', 'mkdocs.yml', 'mkdocs.shared.yml']) {
    const bytes = Buffer.from(`original ${path}\n`);
    await writeFile(resolve(root, path), bytes);
    files.push({ path, mode: '100644', gitBlob: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),
      sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  await writeFile(resolve(root, 'source-lock.json'), JSON.stringify({ schema: 1,
    repository: 'https://github.com/bijux/bijux.github.io', revision: 'a'.repeat(40), docsStandardRevision: 'b'.repeat(40), files }));
  return root;
}

test('verifies the source inventory and detects changed, extra and linked files', async () => {
  const root = await fixture();
  assert.deepEqual(await verifySource(root), { revision: 'a'.repeat(40), files: 3 });
  await writeFile(resolve(root, 'docs/index.md'), 'altered\n');
  await assert.rejects(verifySource(root), /source content differs/);
  await writeFile(resolve(root, 'docs/index.md'), 'original docs/index.md\n');
  await writeFile(resolve(root, 'docs/extra.md'), 'not in lock\n');
  await assert.rejects(verifySource(root), /inventory differs/);
  const other = await fixture();
  await symlink(resolve(other, 'mkdocs.yml'), resolve(other, 'docs/link'));
  await assert.rejects(verifySource(other), /source symlink/);
});

test('rejects duplicate and traversal paths in the lock', async () => {
  const root = await fixture();
  const lock = JSON.parse(await readFile(resolve(root, 'source-lock.json'), 'utf8'));
  lock.files.push({ ...lock.files[0] });
  await writeFile(resolve(root, 'source-lock.json'), JSON.stringify(lock));
  await assert.rejects(verifySource(root), /invalid or duplicate/);
  lock.files.pop();
  lock.files[0].path = 'docs/../outside';
  await writeFile(resolve(root, 'source-lock.json'), JSON.stringify(lock));
  await assert.rejects(verifySource(root), /invalid or duplicate/);
});

test('rejects a self-consistent replica and lock that differ from the pinned upstream tree', async () => {
  const root = await fixture();
  const upstream = resolve(root, 'artifacts/upstream');
  await mkdir(resolve(upstream, 'docs'), { recursive: true });
  await mkdir(resolve(upstream, '.github/standards'), { recursive: true });
  for (const path of ['docs/index.md', 'mkdocs.yml', 'mkdocs.shared.yml']) {
    await writeFile(resolve(upstream, path), await readFile(resolve(root, path)));
  }
  await writeFile(resolve(upstream, '.github/standards/bijux-docs.sha'), `${'b'.repeat(40)}\n`);
  const git = (...args: string[]) => execFileSync('git', ['-C', upstream, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('add', 'docs', 'mkdocs.yml', 'mkdocs.shared.yml', '.github/standards/bijux-docs.sha');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  const lock = JSON.parse(await readFile(resolve(root, 'source-lock.json'), 'utf8'));
  lock.revision = git('rev-parse', 'HEAD').trim();
  await writeFile(resolve(root, 'source-lock.json'), JSON.stringify(lock));
  await verifyUpstream(root, upstream);
  const altered = Buffer.from('altered but internally consistent\n');
  await writeFile(resolve(root, 'docs/index.md'), altered);
  lock.files[0].gitBlob = createHash('sha1').update(`blob ${altered.length}\0`).update(altered).digest('hex');
  lock.files[0].sha256 = createHash('sha256').update(altered).digest('hex');
  await writeFile(resolve(root, 'source-lock.json'), JSON.stringify(lock));
  await assert.rejects(verifyUpstream(root, upstream), /does not match upstream tree/);
});
