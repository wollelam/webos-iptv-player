// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { storageMock, loggerMock } = vi.hoisted(() => ({
  storageMock: {
    setPlaylists: vi.fn(),
    setManualEpgSources: vi.fn(),
  },
  loggerMock: { info: vi.fn(), warn: vi.fn() },
}));

vi.mock('./services/storage-service', () => ({ StorageService: storageMock }));
vi.mock('./utils/logger', () => ({ createLogger: () => loggerMock }));

import { GUEST_MODE, loadGuestProfile } from './guest-mode';

const guestWindow = window as unknown as { __GUEST_PROFILE_URL__?: unknown };

describe('guest profile guard', () => {
  beforeEach(() => {
    guestWindow.__GUEST_PROFILE_URL__ = '';
    storageMock.setPlaylists.mockReset();
    storageMock.setManualEpgSources.mockReset();
    loggerMock.info.mockReset();
    loggerMock.warn.mockReset();
    vi.restoreAllMocks();
  });

  it('is permanently guest mode and does not fetch without an owner URL', async () => {
    expect(GUEST_MODE).toBe(true);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await loadGuestProfile();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storageMock.setPlaylists).not.toHaveBeenCalled();
  });

  it('fetches a valid profile and applies playlists and EPG sources', async () => {
    guestWindow.__GUEST_PROFILE_URL__ = 'https://owner.example/guest-profile.json';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        playlists: [{ id: 'p1', name: 'House', url: 'https://feed.example/live.m3u', source: 'url' }],
        manualEpgSources: [{ url: 'https://feed.example/epg.xml', playlistIds: ['p1'] }],
      }),
    }));
    await loadGuestProfile();
    expect(storageMock.setPlaylists).toHaveBeenCalledWith([{
      id: 'p1', name: 'House', url: 'https://feed.example/live.m3u', source: 'url',
    }]);
    expect(storageMock.setManualEpgSources).toHaveBeenCalledWith([{
      url: 'https://feed.example/epg.xml', playlistIds: ['p1'],
    }]);
  });

  it('rejects non-HTTPS and credential-bearing profile URLs without fetching', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const url of ['http://owner.example/profile', 'https://u:p@owner.example/profile']) {
      guestWindow.__GUEST_PROFILE_URL__ = url;
      await loadGuestProfile();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storageMock.setPlaylists).not.toHaveBeenCalled();
  });

  it('keeps cached data untouched when the endpoint fails or has no valid playlist', async () => {
    guestWindow.__GUEST_PROFILE_URL__ = 'https://owner.example/guest-profile.json';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ playlists: [] }) }));
    await loadGuestProfile();
    await loadGuestProfile();
    expect(storageMock.setPlaylists).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledTimes(2);
  });
});
