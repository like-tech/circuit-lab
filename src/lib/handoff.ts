export type OpenHandoff =
  | { kind: 'project'; name: string; text: string }
  | { kind: 'asc'; name: string; text: string }
  | { kind: 'ms14'; name: string; base64: string }
  | { kind: 'cir'; name: string; text: string }
  | { kind: 'new' };

const KEY = 'circuit-lab:open-handoff';

export function setOpenHandoff(handoff: OpenHandoff): void {
  sessionStorage.setItem(KEY, JSON.stringify(handoff));
}

export function takeOpenHandoff(): OpenHandoff | null {
  const raw = sessionStorage.getItem(KEY);
  if (!raw) return null;
  sessionStorage.removeItem(KEY);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const value = parsed as { kind?: unknown; name?: unknown; text?: unknown; base64?: unknown };
    if (value.kind === 'new') return { kind: 'new' };
    if (typeof value.name !== 'string') return null;
    if ((value.kind === 'project' || value.kind === 'asc' || value.kind === 'cir') && typeof value.text === 'string') {
      return { kind: value.kind, name: value.name, text: value.text };
    }
    if (value.kind === 'ms14' && typeof value.base64 === 'string') {
      return { kind: 'ms14', name: value.name, base64: value.base64 };
    }
    return null;
  } catch {
    return null;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
