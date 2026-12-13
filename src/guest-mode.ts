// Guest restrictions and the owner-managed profile bootstrap.
import type { PlaylistEntry, ManualEpgSource } from './types';
import { StorageService } from './services/storage-service';
import { createLogger } from './utils/logger';

export const GUEST_MODE = true;

interface GuestWindow extends Window {
  __GUEST_PROFILE_URL__?: unknown;
}

const log = createLogger('GuestProfile');
const PROFILE_TIMEOUT_MS = 5000;

function profileUrl(): string {
  const value = (window as GuestWindow).__GUEST_PROFILE_URL__;
  if (typeof value !== 'string' || !/^(?:https:\/\/|http:\/\/127\.0\.0\.1(?::|\/))/i.test(value)) return '';
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))
      && !url.username && !url.password && !url.search && !url.hash
      ? url.href : '';
  } catch {
    return '';
  }
}

function playlist(value: unknown): PlaylistEntry | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (typeof item.name !== 'string' || typeof item.url !== 'string'
      || !/^https?:\/\//i.test(item.url)) return null;
  if (item.source !== 'xtream' && item.source !== 'url' && item.source !== undefined) return null;
  if (item.source === 'xtream') {
    const xtream = item.xtream;
    if (!xtream || typeof xtream !== 'object') return null;
    const credentials = xtream as Record<string, unknown>;
    if (typeof credentials.username !== 'string' || typeof credentials.password !== 'string') return null;
    return {
      id: typeof item.id === 'string' && item.id ? item.id : `guest-${item.name}`,
      name: item.name,
      url: item.url,
      source: 'xtream',
      xtream: { username: credentials.username, password: credentials.password },
    };
  }
  return {
    id: typeof item.id === 'string' && item.id ? item.id : `guest-${item.name}`,
    name: item.name,
    url: item.url,
    source: 'url',
  };
}

export async function loadGuestProfile(): Promise<void> {
  const url = profileUrl();
  if (!url) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROFILE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      cache: 'no-store', credentials: 'omit', signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    const value = await response.json() as Record<string, unknown>;
    const entries = Array.isArray(value.playlists)
      ? value.playlists.map(playlist).filter((item): item is PlaylistEntry => item !== null)
      : [];
    if (!entries.length) throw new Error('profile has no valid playlists');
    StorageService.setPlaylists(entries);
    if (Array.isArray(value.manualEpgSources)) {
      const epg = value.manualEpgSources.filter((item): item is ManualEpgSource => {
        if (!item || typeof item !== 'object') return false;
        const source = item as Record<string, unknown>;
        return typeof source.url === 'string' && /^https?:\/\//i.test(source.url)
          && Array.isArray(source.playlistIds) && source.playlistIds.every(id => typeof id === 'string');
      });
      StorageService.setManualEpgSources(epg);
    }
    log.info('Guest profile loaded', 'event=guest.profile.loaded', `playlists=${String(entries.length)}`);
  } catch (error) {
    log.warn('Guest profile unavailable; using cached data', 'event=guest.profile.failed', error);
  } finally {
    clearTimeout(timeout);
  }
}
