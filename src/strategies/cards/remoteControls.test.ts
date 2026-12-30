/**
 * Unit tests for the pure Remote helpers (registry/state derivation + the
 * localStorage accessors). No element mounting — see remoteCard.test.ts for the
 * element behavior.
 */

import { describe, it, expect } from 'vitest';
import {
    OTHER_AREA,
    STORAGE_KEY,
    areaOfPlayer,
    buildRoomOptions,
    entityName,
    getPlayersInRoom,
    getRemoteKeyMap,
    getRemoteMediaPlayers,
    mediaProgress,
    nowPlaying,
    readLastPlayer,
    resolveCompanionRemote,
    supportsBrowseMedia,
    writeLastPlayer,
} from './remoteControls.js';
import type { HomeAssistant } from '../../types/cards.js';

/** A small hass with two rooms, an area-less player, and a hidden one. */
function sampleHass(): HomeAssistant {
    return {
        entities: {
            'media_player.tv': {
                entity_id: 'media_player.tv',
                area_id: 'lr',
                device_id: 'dtv',
                name: 'Living Room TV',
            },
            'media_player.kitchen': { entity_id: 'media_player.kitchen', device_id: 'dk' },
            'media_player.cast': { entity_id: 'media_player.cast' },
            'media_player.hidden': { entity_id: 'media_player.hidden', area_id: 'lr', hidden: true },
            'remote.tv': { entity_id: 'remote.tv', device_id: 'dtv' },
            'light.lr': { entity_id: 'light.lr', area_id: 'lr' },
        },
        devices: {
            dtv: { id: 'dtv', area_id: 'lr' },
            dk: { id: 'dk', area_id: 'kitchen' },
        },
        areas: {
            lr: { area_id: 'lr', name: 'Living Room' },
            kitchen: { area_id: 'kitchen', name: 'Kitchen' },
        },
        states: {
            'media_player.tv': { state: 'playing', attributes: { friendly_name: 'TV' } },
            'media_player.kitchen': { state: 'idle', attributes: {} },
            'media_player.cast': { state: 'off', attributes: { friendly_name: 'Chromecast' } },
        },
    } as unknown as HomeAssistant;
}

describe('getRemoteMediaPlayers', () => {
    it('returns visible media players only', () => {
        const ids = getRemoteMediaPlayers(sampleHass()).map((e) => e.entity_id);
        expect(ids).toContain('media_player.tv');
        expect(ids).toContain('media_player.kitchen');
        expect(ids).toContain('media_player.cast');
        expect(ids).not.toContain('media_player.hidden');
        expect(ids).not.toContain('light.lr');
    });
});

describe('entityName', () => {
    it('prefers the registry name', () => {
        expect(entityName(sampleHass(), 'media_player.tv')).toBe('Living Room TV');
    });
    it('falls back to friendly_name then entity_id', () => {
        const hass = sampleHass();
        expect(entityName(hass, 'media_player.cast')).toBe('Chromecast');
        expect(entityName(hass, 'media_player.kitchen')).toBe('media_player.kitchen');
    });
});

describe('areaOfPlayer', () => {
    it('resolves entity area then device area', () => {
        const hass = sampleHass();
        expect(areaOfPlayer(hass, 'media_player.tv')).toBe('lr'); // entity.area_id
        expect(areaOfPlayer(hass, 'media_player.kitchen')).toBe('kitchen'); // via device
    });
    it('returns null for an area-less player', () => {
        expect(areaOfPlayer(sampleHass(), 'media_player.cast')).toBeNull();
    });
});

describe('buildRoomOptions', () => {
    it('lists areas with players sorted by name, then Other', () => {
        const opts = buildRoomOptions(sampleHass());
        expect(opts.map((o) => o.id)).toEqual(['kitchen', 'lr', OTHER_AREA]);
        expect(opts.find((o) => o.id === OTHER_AREA)?.name).toBe('Other');
    });
    it('omits Other when every player has an area', () => {
        const hass = sampleHass();
        delete (hass.entities as Record<string, unknown>)['media_player.cast'];
        const opts = buildRoomOptions(hass);
        expect(opts.map((o) => o.id)).not.toContain(OTHER_AREA);
    });
});

describe('getPlayersInRoom', () => {
    it('filters players to the chosen room', () => {
        expect(getPlayersInRoom(sampleHass(), 'lr').map((p) => p.id)).toEqual(['media_player.tv']);
    });
    it('returns area-less players for the Other group', () => {
        expect(getPlayersInRoom(sampleHass(), OTHER_AREA).map((p) => p.id)).toEqual(['media_player.cast']);
    });
    it('returns nothing for an empty room id', () => {
        expect(getPlayersInRoom(sampleHass(), '')).toEqual([]);
    });
});

describe('resolveCompanionRemote', () => {
    it('finds a remote sharing the player device', () => {
        expect(resolveCompanionRemote(sampleHass(), 'media_player.tv')).toBe('remote.tv');
    });
    it('returns null when the player has no device or no companion', () => {
        expect(resolveCompanionRemote(sampleHass(), 'media_player.cast')).toBeNull();
        expect(resolveCompanionRemote(sampleHass(), 'media_player.kitchen')).toBeNull();
    });
});

describe('nowPlaying', () => {
    it('uses media_title as the title and stitches artist/album into the subtitle', () => {
        const np = nowPlaying({
            state: 'playing',
            attributes: {
                entity_picture: '/api/media_player_proxy/x',
                media_title: 'Song',
                media_artist: 'Artist',
                media_album_name: 'Album',
            },
        });
        expect(np).toEqual({ image: '/api/media_player_proxy/x', title: 'Song', subtitle: 'Artist · Album' });
    });

    it('formats a TV series with season/episode', () => {
        const np = nowPlaying({
            state: 'playing',
            attributes: { media_title: 'Pilot', media_series_title: 'Show', media_season: 1, media_episode: 3 },
        });
        expect(np.title).toBe('Pilot');
        expect(np.subtitle).toBe('Show · S1E3');
    });

    it('falls back to app_name and yields nulls when nothing is set', () => {
        expect(nowPlaying({ attributes: { app_name: 'Spotify' } })).toEqual({
            image: null,
            title: 'Spotify',
            subtitle: null,
        });
        expect(nowPlaying({ attributes: {} })).toEqual({ image: null, title: null, subtitle: null });
        expect(nowPlaying(undefined)).toEqual({ image: null, title: null, subtitle: null });
    });
});

describe('mediaProgress', () => {
    it('returns the static position/duration fraction when paused', () => {
        const f = mediaProgress({ state: 'paused', attributes: { media_position: 30, media_duration: 120 } });
        expect(f).toBeCloseTo(0.25, 5);
    });

    it('interpolates from media_position_updated_at while playing', () => {
        const updated = '2026-01-01T00:00:00Z';
        const now = Date.parse(updated) + 30_000; // 30s later
        const f = mediaProgress(
            {
                state: 'playing',
                attributes: { media_position: 0, media_duration: 60, media_position_updated_at: updated },
            },
            now
        );
        expect(f).toBeCloseTo(0.5, 5);
    });

    it('clamps to 1 and returns null without a duration', () => {
        const updated = '2026-01-01T00:00:00Z';
        const now = Date.parse(updated) + 999_000;
        expect(
            mediaProgress(
                {
                    state: 'playing',
                    attributes: { media_position: 50, media_duration: 60, media_position_updated_at: updated },
                },
                now
            )
        ).toBe(1);
        expect(mediaProgress({ state: 'playing', attributes: {} })).toBeNull();
    });
});

describe('supportsBrowseMedia', () => {
    it('is true when the BROWSE_MEDIA feature bit is set', () => {
        expect(supportsBrowseMedia({ attributes: { supported_features: 131072 } })).toBe(true);
        expect(supportsBrowseMedia({ attributes: { supported_features: 131072 | 512 | 16 } })).toBe(true);
    });
    it('is false without the bit, or with no state', () => {
        expect(supportsBrowseMedia({ attributes: { supported_features: 512 | 16 } })).toBe(false);
        expect(supportsBrowseMedia({ attributes: {} })).toBe(false);
        expect(supportsBrowseMedia(undefined)).toBe(false);
    });
});

describe('getRemoteKeyMap', () => {
    function hassWithRemote(platform: string | undefined): HomeAssistant {
        return {
            entities: { 'remote.tv': { entity_id: 'remote.tv', platform } },
        } as unknown as HomeAssistant;
    }

    it('returns the androidtv key map (DPAD_* codes + TV_INPUT)', () => {
        const map = getRemoteKeyMap(hassWithRemote('androidtv_remote'), 'remote.tv');
        expect(map?.up).toBe('DPAD_UP');
        expect(map?.ok).toBe('DPAD_CENTER');
        expect(map?.input).toBe('TV_INPUT');
    });

    it('returns the apple_tv key map (lower-case codes)', () => {
        const map = getRemoteKeyMap(hassWithRemote('apple_tv'), 'remote.tv');
        expect(map?.ok).toBe('select');
        expect(map?.back).toBe('menu');
        expect(map?.menu).toBeUndefined();
    });

    it('returns the Sony Bravia key map (PascalCase IRCC names)', () => {
        const map = getRemoteKeyMap(hassWithRemote('braviatv'), 'remote.tv');
        expect(map?.ok).toBe('Confirm');
        expect(map?.back).toBe('Return');
        expect(map?.menu).toBe('Options');
    });

    it('returns the LG webOS key map (upper-case button names)', () => {
        const map = getRemoteKeyMap(hassWithRemote('webostv'), 'remote.tv');
        expect(map?.ok).toBe('ENTER');
        expect(map?.up).toBe('UP');
        expect(map?.home).toBe('HOME');
    });

    it('returns the Roku key map (ECP keypress names)', () => {
        const map = getRemoteKeyMap(hassWithRemote('roku'), 'remote.tv');
        expect(map?.ok).toBe('Select');
        expect(map?.home).toBe('Home');
        expect(map?.menu).toBe('Info');
    });

    it('returns the Fire TV (androidtv) best-effort key map', () => {
        const map = getRemoteKeyMap(hassWithRemote('androidtv'), 'remote.tv');
        expect(map?.ok).toBe('CENTER');
        expect(map?.up).toBe('UP');
    });

    it('returns null for an unknown or missing platform', () => {
        expect(getRemoteKeyMap(hassWithRemote('some_other'), 'remote.tv')).toBeNull();
        expect(getRemoteKeyMap(hassWithRemote(undefined), 'remote.tv')).toBeNull();
    });
});

// jsdom in this project does not expose a real `localStorage`, so we install an
// in-memory stub. This also lets the "blocked" case mimic private-mode browsers
// where every access throws.
function installStorage(): { store: Map<string, string>; ls: Record<string, unknown> } {
    const store = new Map<string, string>();
    const ls = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
    };
    Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
    return { store, ls };
}

describe('localStorage accessors', () => {
    it('round-trips the last player', () => {
        const { store } = installStorage();
        writeLastPlayer('media_player.tv');
        expect(readLastPlayer()).toBe('media_player.tv');
        expect(store.get(STORAGE_KEY)).toBe('media_player.tv');
    });

    it('returns null and does not throw when storage is blocked', () => {
        const { ls } = installStorage();
        ls.getItem = () => {
            throw new Error('blocked');
        };
        ls.setItem = () => {
            throw new Error('blocked');
        };
        expect(() => writeLastPlayer('media_player.tv')).not.toThrow();
        expect(readLastPlayer()).toBeNull();
    });
});
