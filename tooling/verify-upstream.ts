import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLock, verifySource } from './verify-source.ts';

/** Compare the reviewed lock and replica with the actual immutable upstream Git tree. */
export async function verifyUpstream(project: string, checkout: string): Promise<void> {
  const lock = parseLock(JSON.parse(await readFile(resolve(project, 'source-lock.json'), 'utf8')) as unknown);
  await verifySource(project);
  const git = (args: string[]) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', maxBuffer: 4_194_304 });
  if (git(['rev-parse', `${lock.revision}^{commit}`]).trim() !== lock.revision) throw new Error('upstream commit is unavailable');
  const rows = git(['ls-tree', '-rz', '--full-tree', lock.revision, 'docs', 'mkdocs.yml', 'mkdocs.shared.yml']).split('\0').filter(Boolean);
  const actual = new Map<string, string>();
  for (const row of rows) {
    const match = /^(\d{6}) (\w+) ([a-f0-9]{40})\t(.+)$/.exec(row);
    if (!match || match[1] !== '100644' || match[2] !== 'blob' || actual.has(match[4]!)) throw new Error('unsupported upstream source entry');
    actual.set(match[4]!, match[3]!);
  }
  if (actual.size !== lock.files.length || lock.files.some((entry) => actual.get(entry.path) !== entry.gitBlob)) {
    throw new Error('replica lock does not match upstream tree');
  }
  for (const entry of lock.files) {
    const bytes = execFileSync('git', ['-C', checkout, 'cat-file', 'blob', entry.gitBlob], { maxBuffer: 20_971_520 });
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error(`upstream blob bytes differ: ${entry.path}`);
  }
  const docsPin = git(['show', `${lock.revision}:.github/standards/bijux-docs.sha`]).trim();
  if (docsPin !== lock.docsStandardRevision) throw new Error('documentation standards pin differs from upstream');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve('.');
  const lock = parseLock(JSON.parse(await readFile(resolve(root, 'source-lock.json'), 'utf8')) as unknown);
  const target = resolve('artifacts/upstream-hub');
  await mkdir('artifacts', { recursive: true });
  await mkdir(target);
  execFileSync('git', ['init', '-q', target], { stdio: 'inherit' });
  execFileSync('git', ['-C', target, 'fetch', '--no-tags', '--depth=1', lock.repository, lock.revision], { stdio: 'inherit', timeout: 180_000 });
  await verifyUpstream(root, target);
  process.stdout.write(`Verified replica against upstream commit ${lock.revision}.\n`);
}
