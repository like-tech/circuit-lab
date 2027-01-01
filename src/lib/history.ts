import type { OpenHandoff } from './handoff';

export type RecentKind = 'project' | 'asc' | 'ms14' | 'cir';

export interface RecentFile {
  id: string;
  name: string;
  kind: RecentKind;
  savedAt: number;
  payload: string;
}

const KEY = 'circuit-lab:recent-files-v1';
const LIMIT = 8;

export function loadRecentFiles(): RecentFile[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RecentFile => {
      if (!item || typeof item !== 'object') return false;
      const entry = item as Partial<RecentFile>;
      return (
        typeof entry.id === 'string' &&
        typeof entry.name === 'string' &&
        typeof entry.payload === 'string' &&
        (entry.kind === 'project' || entry.kind === 'asc' || entry.kind === 'ms14' || entry.kind === 'cir')
      );
    });
  } catch {
    return [];
  }
}

function saveRecentFiles(entries: RecentFile[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Storage may be full or unavailable; keep the current session usable.
  }
}

export function addRecentFile(entry: Omit<RecentFile, 'id' | 'savedAt'>): RecentFile[] {
  const next: RecentFile = {
    ...entry,
    id: `${entry.kind}:${entry.name}`,
    savedAt: Date.now(),
  };
  const entries = loadRecentFiles().filter((candidate) => candidate.id !== next.id);
  entries.unshift(next);
  const limited = entries.slice(0, LIMIT);
  saveRecentFiles(limited);
  return limited;
}

export function removeRecentFile(id: string): RecentFile[] {
  const entries = loadRecentFiles().filter((entry) => entry.id !== id);
  saveRecentFiles(entries);
  return entries;
}

export function clearRecentFiles(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

export function recentToHandoff(entry: RecentFile): OpenHandoff {
  if (entry.kind === 'ms14') return { kind: 'ms14', name: entry.name, base64: entry.payload };
  return { kind: entry.kind, name: entry.name, text: entry.payload };
}
