export function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fileStem(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

export function safeFilename(filename: string): string {
  return filename.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'circuit';
}
