export const APP_BASE = import.meta.env.BASE_URL;

export function appUrl(path = ''): string {
  return `${APP_BASE}${path.replace(/^\/+/, '')}`;
}
