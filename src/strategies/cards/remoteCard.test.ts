/**
 * Unit tests for the RemoteCard element.
 *
 * Scope: entity-driven rendering, media_player service mapping, source
 * selection, companion-remote d-pad gating, shouldUpdate gate, now-playing
 * header, browse media button, and the progress timer.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { RemoteCard } from './remoteCard.js';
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

function makeCard(hass: HomeAssistant, entity = ''): RemoteCard {
    const card = new RemoteCard();
    card.setConfig({ type: 'custom:ll-remote-card' });
    card.hass = hass;
    card.entity = entity;
    return card;
}

async function mount(card: RemoteCard): Promise<RemoteCard> {
    document.body.appendChild(card);
    await (card as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    return card;
}

beforeEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});

describe('setConfig / getStubConfig', () => {
    it('accepts an empty remote config', () => {
        expect(() => new RemoteCard().setConfig({ type: 'custom:ll-remote-card' })).not.toThrow();
        expect(RemoteCard.getStubConfig()).toEqual({ type: 'custom:ll-remote-card' });
    });

    it('reads entity from config when not set on the property', () => {
        const card = new RemoteCard();
        card.setConfig({ type: 'custom:ll-remote-card', entity: 'media_player.tv' });
        expect(card.entity).toBe('media_player.tv');
    });
});

describe('entity-driven rendering', () => {
    it('renders empty prompt when no entity is set', async () => {
        const card = await mount(makeCard(baseHass()));
        expect(card.shadowRoot?.querySelector('.empty')).not.toBeNull();
    });

    it('renders the control pad when an entity is set', async () => {
        const card = await mount(makeCard(baseHass(), 'media_player.tv'));
        expect(card.shadowRoot?.querySelector('.topline')).not.toBeNull();
        expect(card.shadowRoot?.querySelector('.transport')).not.toBeNull();
    });

    it('does not render pickers', async () => {
        const card = await mount(makeCard(baseHass(), 'media_player.tv'));
        expect(card.shadowRoot?.querySelector('ha-area-picker')).toBeNull();
        expect(card.shadowRoot?.querySelector('ha-entity-picker')).toBeNull();
    });
});

describe('media_player service mapping', () => {
    function cardWithPlayer() {
        const hass = baseHass();
        const card = makeCard(hass, 'media_player.tv');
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
        const card = makeCard(hass, 'media_player.tv');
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

    it('does nothing with no entity set', () => {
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
        const card = await mount(makeCard(hass, 'media_player.tv'));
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
        return mount(makeCard(hass, 'media_player.tv'));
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
        return mount(makeCard(hass, 'media_player.tv'));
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
    it('does not render source dropdown when source_list is unavailable', async () => {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.tv'] = {
            state: 'on',
            attributes: { friendly_name: 'TV' },
        };
        const card = await mount(makeCard(hass, 'media_player.tv'));
        expect(card.shadowRoot?.querySelector('.source')).toBeNull();
    });

    it('renders the source dropdown when source_list exists', async () => {
        const card = await mount(makeCard(baseHass(), 'media_player.tv'));
        expect(card.shadowRoot?.querySelector('.source')).not.toBeNull();
    });
});

describe('d-pad gating', () => {
    it('renders the d-pad for a mapped platform and sends the platform keycode', async () => {
        const card = await mount(makeCard(baseHass(), 'media_player.tv'));
        expect(card.shadowRoot?.querySelector('.dpad')).not.toBeNull();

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
        const card = await mount(makeCard(hass, 'media_player.tv'));
        expect(card.shadowRoot?.querySelector('.dpad')).toBeNull();
    });

    it('hides the d-pad and sends nothing when there is no companion remote', async () => {
        const hass = baseHass();
        (hass.states as Record<string, unknown>)['media_player.cast'] = {
            state: 'idle',
            attributes: {},
        };
        const card = await mount(makeCard(hass, 'media_player.cast'));
        expect(card.shadowRoot?.querySelector('.dpad')).toBeNull();

        (card as unknown as { _command: (c: string | undefined) => void })._command('DPAD_UP');
        expect(hass.callService).not.toHaveBeenCalled();
    });
});

describe('shouldUpdate', () => {
    function shouldUpdate(card: RemoteCard, changed: Map<string, unknown>): boolean {
        return (card as unknown as { shouldUpdate: (c: unknown) => boolean }).shouldUpdate(changed);
    }

    it('re-renders on entity change', () => {
        const card = makeCard(baseHass());
        expect(shouldUpdate(card, new Map([['entity', '']]))).toBe(true);
    });

    it('skips a hass tick that does not touch the selected player or its remote', () => {
        const card = makeCard(baseHass(), 'media_player.tv');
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
        const card = makeCard(baseHass(), 'media_player.tv');
        const old = {
            ...card.hass,
            states: { 'media_player.tv': { state: 'paused', attributes: {} } },
        } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', old]]))).toBe(true);
    });
});
