/**
 * Unit tests for the RemoteCard element.
 *
 * Scope: localStorage restore + stale-id validation, room→player picker reset,
 * the media_player service mapping for each button, source selection, the
 * companion-remote d-pad gating + send_command, and the shouldUpdate gate.
 * ha-select / ha-icon do not upgrade under jsdom, but Lit still renders them as
 * plain nodes, so structural assertions (presence/absence of the d-pad) hold.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { RemoteCard } from './remoteCard.js';
import { STORAGE_KEY } from './remoteControls.js';
import type { HomeAssistant } from '../../types/cards.js';

beforeAll(() => {
    expect(customElements.get('ll-remote-card')).toBeDefined();
});

function baseHass(overrides: Partial<HomeAssistant> = {}): HomeAssistant {
    return {
        entities: {
            'media_player.tv': { entity_id: 'media_player.tv', area_id: 'lr', device_id: 'dtv', name: 'TV' },
            'media_player.cast': { entity_id: 'media_player.cast' },
            'remote.tv': { entity_id: 'remote.tv', device_id: 'dtv', platform: 'androidtv_remote' },
        },
        devices: { dtv: { id: 'dtv', area_id: 'lr' } },
        areas: { lr: { area_id: 'lr', name: 'Living Room' } },
        states: {
            'media_player.tv': {
                state: 'playing',
                attributes: { friendly_name: 'TV', is_volume_muted: false, source_list: ['HDMI1', 'TV'], source: 'TV' },
            },
            'media_player.cast': { state: 'off', attributes: {} },
        },
        callService: vi.fn(async () => undefined),
        ...overrides,
    } as unknown as HomeAssistant;
}

function makeCard(hass: HomeAssistant): RemoteCard {
    const card = new RemoteCard();
    card.setConfig({ type: 'custom:ll-remote-card' });
    card.hass = hass;
    return card;
}

async function mount(card: RemoteCard): Promise<RemoteCard> {
    document.body.appendChild(card);
    await (card as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    return card;
}

// jsdom here exposes no real localStorage — install an in-memory stub so restore
// + persistence are observable. (Production code already tolerates its absence.)
let storageStore: Map<string, string>;
beforeEach(() => {
    storageStore = new Map();
    Object.defineProperty(globalThis, 'localStorage', {
        value: {
            getItem: (k: string) => (storageStore.has(k) ? storageStore.get(k)! : null),
            setItem: (k: string, v: string) => void storageStore.set(k, String(v)),
            removeItem: (k: string) => void storageStore.delete(k),
            clear: () => storageStore.clear(),
        },
        configurable: true,
        writable: true,
    });
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});

describe('setConfig / getStubConfig', () => {
    it('accepts an empty remote config', () => {
        expect(() => new RemoteCard().setConfig({ type: 'custom:ll-remote-card' })).not.toThrow();
        expect(RemoteCard.getStubConfig()).toEqual({ type: 'custom:ll-remote-card' });
    });
});

describe('localStorage restore', () => {
    it('restores a remembered player and its room', () => {
        localStorage.setItem(STORAGE_KEY, 'media_player.tv');
        const card = makeCard(baseHass());
        // willUpdate runs the restore as part of the first update cycle.
        (card as unknown as { willUpdate: (c: Map<string, unknown>) => void }).willUpdate(new Map());
        expect((card as unknown as { _player: string })._player).toBe('media_player.tv');
        expect((card as unknown as { _room: string })._room).toBe('lr');
    });

    it('ignores a stale id no longer in hass.states', () => {
        localStorage.setItem(STORAGE_KEY, 'media_player.ghost');
        const card = makeCard(baseHass());
        (card as unknown as { willUpdate: (c: Map<string, unknown>) => void }).willUpdate(new Map());
        expect((card as unknown as { _player: string })._player).toBe('');
        expect((card as unknown as { _room: string })._room).toBe('');
    });
});

describe('picker selection', () => {
    it('filters the room picker to areas that actually contain media players', () => {
        const card = makeCard(baseHass());

        expect(
            (card as unknown as { _areaFilter: (area: { area_id: string }) => boolean })._areaFilter({
                area_id: 'lr',
            } as { area_id: string })
        ).toBe(true);
        expect(
            (card as unknown as { _areaFilter: (area: { area_id: string }) => boolean })._areaFilter({
                area_id: 'kitchen',
            } as { area_id: string })
        ).toBe(false);
    });

    it('renders HA area and device pickers for room/player selection', async () => {
        const card = await mount(makeCard(baseHass()));

        expect(card.shadowRoot?.querySelector('ha-area-picker')).not.toBeNull();
        expect(card.shadowRoot?.querySelector('ha-entity-picker')).not.toBeNull();
    });

    it('ignores a room that has no available media players', () => {
        const card = makeCard(baseHass());

        (card as unknown as { _selectRoom: (id: string) => void })._selectRoom('bedroom');

        expect((card as unknown as { _room: string })._room).toBe('');
    });

    it('selecting a room clears the previously selected player', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _player: string })._player = 'media_player.tv';
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            target: { value: 'lr' },
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('lr');
        expect((card as unknown as { _player: string })._player).toBe('');
    });

    it('resolves the room from ev.detail.value (newer ha-select)', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            detail: { value: 'lr' },
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('lr');
    });

    it('selects the room via the per-item setter (the mwc click path)', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _player: string })._player = 'media_player.tv';
        (card as unknown as { _selectRoom: (id: string) => void })._selectRoom('lr');
        expect((card as unknown as { _room: string })._room).toBe('lr');
        expect((card as unknown as { _player: string })._player).toBe('');
    });

    it('does not act on a selected event that exposes no value (mwc — click path handles it)', () => {
        const card = makeCard(baseHass());
        // mwc fires `selected` with only an index; we deliberately ignore it here
        // so the synchronous mutation does not block the menu from closing.
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            detail: { index: 0 },
            target: {},
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('');
    });

    it('ignores an empty selection (menu re-emitting on open)', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _room: string })._room = 'lr';
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            target: { value: '' },
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('lr');
    });

    it('selecting a player persists it to localStorage', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _onPlayerSelected: (e: Event) => void })._onPlayerSelected({
            target: { value: 'media_player.tv' },
        } as unknown as Event);
        expect((card as unknown as { _player: string })._player).toBe('media_player.tv');
        expect(localStorage.getItem(STORAGE_KEY)).toBe('media_player.tv');
    });
});

describe('media_player service mapping', () => {
    function cardWithPlayer() {
        const hass = baseHass();
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        return { card, hass };
    }

    it('power → media_player.toggle', () => {
        const { card, hass } = cardWithPlayer();
        (card as unknown as { _media: (s: string, d?: object) => void })._media('toggle');
        expect(hass.callService).toHaveBeenCalledWith('media_player', 'toggle', { entity_id: 'media_player.tv' });
    });

    it('mute passes the inverted is_volume_muted flag', () => {
        const { card, hass } = cardWithPlayer();
        (card as unknown as { _media: (s: string, d?: object) => void })._media('volume_mute', {
            is_volume_muted: true,
        });
        expect(hass.callService).toHaveBeenCalledWith('media_player', 'volume_mute', {
            entity_id: 'media_player.tv',
            is_volume_muted: true,
        });
    });

    it('skips volume_mute when the player does not advertise that capability', () => {
        const hass = baseHass({
            states: {
                'media_player.tv': {
                    state: 'playing',
                    attributes: { friendly_name: 'TV', supported_features: 0 },
                },
            },
        });
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';

        (card as unknown as { _media: (s: string, d?: object) => void })._media('volume_mute', {
            is_volume_muted: false,
        });

        expect(hass.callService).not.toHaveBeenCalled();
    });

    it('source selection calls select_source with the chosen source', () => {
        const { card, hass } = cardWithPlayer();
        (card as unknown as { _onSourceSelected: (e: Event) => void })._onSourceSelected({
            target: { value: 'HDMI1' },
        } as unknown as Event);
        expect(hass.callService).toHaveBeenCalledWith('media_player', 'select_source', {
            entity_id: 'media_player.tv',
            source: 'HDMI1',
        });
    });

    it('does nothing with no player selected', () => {
        const hass = baseHass();
        const card = makeCard(hass);
        (card as unknown as { _media: (s: string) => void })._media('toggle');
        expect(hass.callService).not.toHaveBeenCalled();
    });
});

describe('mute button', () => {
    async function muteLabel(attrs: Record<string, unknown>): Promise<string> {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.tv'] = {
            state: 'playing',
            attributes: { friendly_name: 'TV', ...attrs },
        };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        const buttons = Array.from(card.shadowRoot?.querySelectorAll('.volume .btn') ?? []);
        const mute = buttons.find((b) => /mute/i.test(b.getAttribute('aria-label') ?? ''));
        return mute?.getAttribute('aria-label') ?? '';
    }

    it('shows Mute when not muted and volume is up', async () => {
        expect(await muteLabel({ is_volume_muted: false, volume_level: 0.4 })).toBe('Mute');
    });

    it('shows Unmute when the mute flag is set', async () => {
        expect(await muteLabel({ is_volume_muted: true, volume_level: 0.4 })).toBe('Unmute');
    });

    it('shows Unmute when the volume is 0 even without the mute flag', async () => {
        expect(await muteLabel({ is_volume_muted: false, volume_level: 0 })).toBe('Unmute');
    });
});

describe('now playing header', () => {
    async function renderWith(attrs: Record<string, unknown>): Promise<RemoteCard> {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.tv'] = { state: 'playing', attributes: attrs };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        return card;
    }

    it('renders cover art, title, subtitle and a progress bar', async () => {
        const card = await renderWith({
            entity_picture: '/api/media_player_proxy/x',
            media_title: 'Song',
            media_artist: 'Artist',
            media_position: 30,
            media_duration: 120,
        });
        const art = card.shadowRoot?.querySelector('.art') as HTMLImageElement | null;
        expect(art?.getAttribute('src')).toBe('/api/media_player_proxy/x');
        expect(card.shadowRoot?.querySelector('.np-title')?.textContent).toContain('Song');
        expect(card.shadowRoot?.querySelector('.np-sub')?.textContent).toContain('Artist');
        const bar = card.shadowRoot?.querySelector('.progress .bar') as HTMLElement | null;
        // the browser normalises "25.00%" → "25%"
        expect(bar?.style.width).toBe('25%');
    });

    it('omits the now-playing block when nothing is playing', async () => {
        const card = await renderWith({ friendly_name: 'TV' });
        expect(card.shadowRoot?.querySelector('.nowplaying')).toBeNull();
        expect(card.shadowRoot?.querySelector('.progress')).toBeNull();
    });
});

describe('browse media button', () => {
    async function cardWithFeatures(supported: number): Promise<RemoteCard> {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.tv'] = {
            state: 'playing',
            attributes: { friendly_name: 'TV', supported_features: supported },
        };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        return card;
    }

    it('renders a Browse button and fires hass-more-info when browsing is supported', async () => {
        const card = await cardWithFeatures(131072);
        const browse = card.shadowRoot?.querySelector('.btn[aria-label="Browse media"]') as HTMLButtonElement | null;
        expect(browse).not.toBeNull();

        let fired: CustomEvent | undefined;
        card.addEventListener('hass-more-info', (ev) => (fired = ev as CustomEvent));
        browse?.click();
        expect(fired?.detail).toEqual({ entityId: 'media_player.tv' });
        expect(fired?.composed).toBe(true);
    });

    it('hides the Browse button when browsing is unsupported', async () => {
        const card = await cardWithFeatures(0);
        expect(card.shadowRoot?.querySelector('.btn[aria-label="Browse media"]')).toBeNull();
    });
});

describe('input selection UI', () => {
    it('does not render the Inputs fallback button when source_list is unavailable', async () => {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.tv'] = {
            state: 'on',
            attributes: { friendly_name: 'TV' }, // no source_list
        };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);

        expect(card.shadowRoot?.querySelector('.textbtn')).toBeNull();
    });

    it('prefers the Source dropdown over the Inputs button when source_list exists', async () => {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.tv'] = {
            state: 'on',
            attributes: { friendly_name: 'TV', source_list: ['HDMI1'], source: 'HDMI1' },
        };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        expect(card.shadowRoot?.querySelector('.source')).not.toBeNull();
        expect(card.shadowRoot?.querySelector('.textbtn')).toBeNull();
    });
});

describe('d-pad gating', () => {
    it('renders the d-pad for a mapped platform and sends the platform keycode', async () => {
        const card = makeCard(baseHass());
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        expect(card.shadowRoot?.querySelector('.dpad')).not.toBeNull();

        // androidtv_remote maps "up" → "DPAD_UP", not the generic "UP".
        const up = card.shadowRoot?.querySelector('.cell.up .btn') as HTMLButtonElement | null;
        up?.click();
        expect(card.hass.callService as ReturnType<typeof vi.fn>).toHaveBeenCalledWith('remote', 'send_command', {
            entity_id: 'remote.tv',
            command: 'DPAD_UP',
        });
    });

    it('hides the d-pad when the companion remote platform is unmapped', async () => {
        const hass = baseHass();
        (hass.entities as Record<string, unknown>)['remote.tv'] = {
            entity_id: 'remote.tv',
            device_id: 'dtv',
            platform: 'some_unknown_remote',
        };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        expect(card.shadowRoot?.querySelector('.dpad')).toBeNull();
    });

    it('hides the d-pad and sends nothing when there is no companion remote', async () => {
        const hass = baseHass();
        // media_player.cast has no device → no companion remote
        (hass.states as Record<string, unknown>)['media_player.cast'] = {
            state: 'idle',
            attributes: {},
        };
        const card = makeCard(hass);
        (card as unknown as { _player: string })._player = 'media_player.cast';
        await mount(card);
        expect(card.shadowRoot?.querySelector('.dpad')).toBeNull();

        (card as unknown as { _command: (c: string | undefined) => void })._command('DPAD_UP');
        expect(hass.callService).not.toHaveBeenCalled();
    });
});

describe('shouldUpdate', () => {
    function shouldUpdate(card: RemoteCard, changed: Map<string, unknown>): boolean {
        return (card as unknown as { shouldUpdate: (c: unknown) => boolean }).shouldUpdate(changed);
    }

    it('re-renders on selection changes', () => {
        const card = makeCard(baseHass());
        expect(shouldUpdate(card, new Map([['_player', '']]))).toBe(true);
        expect(shouldUpdate(card, new Map([['_room', '']]))).toBe(true);
    });

    it('skips a hass tick that does not touch the selected player or its remote', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _restored: boolean })._restored = true;
        (card as unknown as { _player: string })._player = 'media_player.tv';
        const tvState = card.hass.states!['media_player.tv'];
        const remoteState = { state: 'on', attributes: {} };
        const old = {
            ...card.hass,
            states: {
                'media_player.tv': tvState,
                'remote.tv': remoteState,
                'light.x': { state: 'on', attributes: {} },
            },
        } as unknown as HomeAssistant;
        card.hass = {
            ...card.hass,
            states: {
                'media_player.tv': tvState,
                'remote.tv': remoteState,
                'light.x': { state: 'off', attributes: {} },
            },
        } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', old]]))).toBe(false);
    });

    it('re-renders when the selected player state reference changes', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _restored: boolean })._restored = true;
        (card as unknown as { _player: string })._player = 'media_player.tv';
        const old = {
            ...card.hass,
            states: { 'media_player.tv': { state: 'paused', attributes: {} } },
        } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', old]]))).toBe(true);
    });
});
