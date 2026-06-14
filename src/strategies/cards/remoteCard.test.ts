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
            'remote.tv': { entity_id: 'remote.tv', device_id: 'dtv' },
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
    it('selecting a room clears the previously selected player', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _player: string })._player = 'media_player.tv';
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            target: { value: 'kitchen' },
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('kitchen');
        expect((card as unknown as { _player: string })._player).toBe('');
    });

    it('resolves the room from ev.detail.value (newer ha-select)', () => {
        const card = makeCard(baseHass());
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            detail: { value: 'lr' },
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('lr');
    });

    it('resolves the room from ev.detail.index when no value is exposed (mwc ha-select)', () => {
        const card = makeCard(baseHass());
        // populate the cached option lists the index maps into
        (card as unknown as { willUpdate: (c: Map<string, unknown>) => void }).willUpdate(new Map());
        // index 0 is the first room option (Living Room / 'lr')
        (card as unknown as { _onRoomSelected: (e: Event) => void })._onRoomSelected({
            detail: { index: 0 },
            target: {},
        } as unknown as Event);
        expect((card as unknown as { _room: string })._room).toBe('lr');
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

describe('d-pad gating', () => {
    it('renders the d-pad and routes send_command when a companion remote exists', async () => {
        const card = makeCard(baseHass());
        (card as unknown as { _player: string })._player = 'media_player.tv';
        await mount(card);
        expect(card.shadowRoot?.querySelector('.dpad')).not.toBeNull();

        (card as unknown as { _command: (c: string) => void })._command('UP');
        expect(card.hass.callService as ReturnType<typeof vi.fn>).toHaveBeenCalledWith('remote', 'send_command', {
            entity_id: 'remote.tv',
            command: 'UP',
        });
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

        (card as unknown as { _command: (c: string) => void })._command('UP');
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
