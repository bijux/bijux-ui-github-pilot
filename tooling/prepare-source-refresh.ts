import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLock, verifySource } from './verify-source.ts';
import { verifyUpstream } from './verify-upstream.ts';

interface Change { path: string; change: 'added' | 'removed' | 'modified' }

/** Prepare a reviewable replica from Git objects without changing the active source. */
export async function prepareSourceRefresh(project: string, checkout: string, revision: string): Promise<{ output: string; changes: Change[] }> {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('revision must be a full commit SHA');
  const root = await realpath(project);
  await verifySource(root);
  const previous = parseLock(JSON.parse(await readFile(resolve(root, 'source-lock.json'), 'utf8')) as unknown);
  const git = (args: string[]): string => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', maxBuffer: 4_194_304 });
  if (git(['rev-parse', `${revision}^{commit}`]).trim() !== revision) throw new Error('upstream commit is unavailable');
  const pin = git(['show', `${revision}:.github/standards/bijux-docs.sha`]).trim();
  const rows = git(['ls-tree', '-rz', '--full-tree', revision, 'docs', 'mkdocs.yml', 'mkdocs.shared.yml']).split('\0').filter(Boolean);
  const entries: { path: string; mode: string; gitBlob: string; sha256: string; bytes: Buffer }[] = [];
  for (const row of rows) {
    const match = /^(\d{6}) (\w+) ([a-f0-9]{40})\t([^\n\r]+)$/.exec(row);
    if (!match || match[1] !== '100644' || match[2] !== 'blob') throw new Error('unsupported upstream source entry');
    const bytes = execFileSync('git', ['-C', checkout, 'cat-file', 'blob', match[3]!], { maxBuffer: 20_971_520 });
    if (bytes.subarray(0, 42).toString('utf8').startsWith('version https://git-lfs.github.com/spec/')) throw new Error(`Git LFS pointer requires explicit handling: ${match[4]}`);
    entries.push({ path: match[4]!, mode: match[1]!, gitBlob: match[3]!, sha256: createHash('sha256').update(bytes).digest('hex'), bytes });
  }
  const files = entries.map(({ bytes: _bytes, ...entry }) => entry);
  const lock = parseLock({ schema: 1, repository: previous.repository, revision, docsStandardRevision: pin, files });
  const oldFiles = new Map(previous.files.map((entry) => [entry.path, entry]));
  const newFiles = new Map(lock.files.map((entry) => [entry.path, entry]));
  const paths = [...new Set([...oldFiles.keys(), ...newFiles.keys()])].sort();
  const changes: Change[] = [];
  for (const path of paths) {
    const before = oldFiles.get(path), after = newFiles.get(path);
    if (!before) changes.push({ path, change: 'added' });
    else if (!after) changes.push({ path, change: 'removed' });
    else if (before.gitBlob !== after.gitBlob || before.mode !== after.mode) changes.push({ path, change: 'modified' });
  }
  const artifacts = resolve(root, 'artifacts');
  await mkdir(artifacts, { recursive: true });
  if (await realpath(artifacts) !== artifacts) throw new Error('artifacts must not be a symlink');
  const parent = resolve(artifacts, 'source-refresh');
  await mkdir(parent, { recursive: true });
  if (await realpath(parent) !== parent) throw new Error('source refresh directory must not be a symlink');
  const output = resolve(parent, revision);
  await mkdir(output);
  for (const entry of entries) {
    const target = resolve(output, entry.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, entry.bytes, { flag: 'wx' });
  }
  await writeFile(resolve(output, 'source-lock.json'), `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' });
  await verifyUpstream(output, checkout);
  await writeFile(resolve(output, 'refresh-report.json'), `${JSON.stringify({ previousRevision: previous.revision, revision, previousDocsStandardRevision: previous.docsStandardRevision, docsStandardRevision: pin, changes }, null, 2)}\n`, { flag: 'wx' });
  return { output, changes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 4) throw new Error('usage: node tooling/prepare-source-refresh.ts <upstream-checkout> <full-commit-sha>');
  const result = await prepareSourceRefresh('.', resolve(process.argv[2]!), process.argv[3]!);
  process.stdout.write(`Prepared ${result.output}; ${result.changes.length} source paths changed. Review refresh-report.json before adopting.\n`);
}
