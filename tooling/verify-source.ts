import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

interface Entry { path: string; mode: string; gitBlob: string; sha256: string }
interface SourceLock { schema: 1; repository: string; revision: string; docsStandardRevision: string; files: Entry[] }

export function parseLock(value: unknown): SourceLock {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid source lock');
  const lock = value as Record<string, unknown>;
  if (lock.schema !== 1 || lock.repository !== 'https://github.com/bijux/bijux.github.io' ||
      typeof lock.revision !== 'string' || !/^[a-f0-9]{40}$/.test(lock.revision) ||
      typeof lock.docsStandardRevision !== 'string' || !/^[a-f0-9]{40}$/.test(lock.docsStandardRevision) || !Array.isArray(lock.files)) {
    throw new Error('invalid source identity');
  }
  const seen = new Set<string>();
  for (const item of lock.files) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid source entry');
    const entry = item as Record<string, unknown>;
    if (typeof entry.path !== 'string' || isAbsolute(entry.path) || entry.path.includes('\\') ||
        entry.path.split('/').some((part) => !part || part === '.' || part === '..') ||
        !(entry.path.startsWith('docs/') || ['mkdocs.yml', 'mkdocs.shared.yml'].includes(entry.path)) ||
        seen.has(entry.path) || entry.mode !== '100644' || typeof entry.gitBlob !== 'string' || !/^[a-f0-9]{40}$/.test(entry.gitBlob) ||
        typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error('invalid or duplicate source entry');
    seen.add(entry.path);
  }
  if (!seen.has('docs/index.md') || !seen.has('mkdocs.yml') || !seen.has('mkdocs.shared.yml')) throw new Error('source lock lacks required inputs');
  return value as SourceLock;
}

/** Verify the frozen source tree; the lock itself is reviewed source, not an upstream signature. */
export async function verifySource(project: string): Promise<{ revision: string; files: number }> {
  const root = resolve(project);
  const lock = parseLock(JSON.parse(await readFile(resolve(root, 'source-lock.json'), 'utf8')) as unknown);
  const found: string[] = [];
  async function walk(path: string): Promise<void> {
    const full = resolve(root, path);
    if (!full.startsWith(`${root}${sep}`)) throw new Error('source escapes project');
    const info = await lstat(full);
    if (info.isSymbolicLink()) throw new Error(`source symlink: ${path}`);
    if (info.isDirectory()) {
      for (const child of (await readdir(full)).sort()) await walk(`${path}/${child}`);
    } else if (info.isFile()) {
      if (info.mode & 0o111) throw new Error(`executable source file: ${path}`);
      found.push(path);
    } else throw new Error(`unsupported source file: ${path}`);
  }
  await walk('docs');
  await walk('mkdocs.yml');
  await walk('mkdocs.shared.yml');
  const expected = new Map(lock.files.map((entry) => [entry.path, entry]));
  if (found.length !== expected.size || found.some((path) => !expected.has(path))) throw new Error('source inventory differs from lock');
  for (const path of found) {
    const bytes = await readFile(resolve(root, path));
    const entry = expected.get(path);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const gitBlob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (entry?.sha256 !== sha256 || entry.gitBlob !== gitBlob) throw new Error(`source content differs: ${path}`);
  }
  return { revision: lock.revision, files: found.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await verifySource('.');
  process.stdout.write(`Verified ${result.files} frozen source files at ${result.revision}.\n`);
}
