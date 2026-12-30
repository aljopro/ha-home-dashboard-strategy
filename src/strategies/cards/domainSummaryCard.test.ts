/**
 * Unit tests for the DomainSummaryCard element.
 *
 * Scope: setConfig validation, getStubConfig, the shouldUpdate change-detection
 * gate, the navigation event, and the state-driven icon coloring. ha-card /
 * ha-tile-* are core HA elements that do not upgrade under jsdom, but Lit still
 * renders them as plain nodes, so we can assert ha-card's inline style for
 * --tile-color. The subtitle wording is covered by domainSummary.test.ts.
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DomainSummaryCard } from './domainSummaryCard.js';
import type { DomainSummaryCard as DomainSummaryCardConfig, HomeAssistant } from '../../types/cards.js';

beforeAll(() => {
    expect(customElements.get('ll-domain-summary-card')).toBeDefined();
});

function makeCard(config: Partial<DomainSummaryCardConfig>): DomainSummaryCard {
    const card = new DomainSummaryCard();
    card.setConfig(config as DomainSummaryCardConfig);
    return card;
}

describe('setConfig', () => {
    it('accepts a config with a domain', () => {
        expect(() => makeCard({ domain: 'light', label: 'Lights' })).not.toThrow();
    });

    it('throws when domain is missing', () => {
        expect(() => new DomainSummaryCard().setConfig({} as DomainSummaryCardConfig)).toThrow(/domain/);
    });
});

describe('getStubConfig', () => {
    it('returns a usable default config', () => {
        expect(DomainSummaryCard.getStubConfig()).toMatchObject({ domain: 'light' });
    });
});

describe('shouldUpdate', () => {
    function shouldUpdate(card: DomainSummaryCard, changed: Map<string, unknown>): boolean {
        return (card as unknown as { shouldUpdate: (c: unknown) => boolean }).shouldUpdate(changed);
    }

    it('re-renders when config changes', () => {
        const card = makeCard({ domain: 'light' });
        expect(shouldUpdate(card, new Map([['_config', undefined]]))).toBe(true);
    });

    it('re-renders when a watched entity state reference changes', () => {
        const card = makeCard({ domain: 'light' });
        const onState = { state: 'on', attributes: {} };
        const oldHass = { states: { 'light.a': onState } } as unknown as HomeAssistant;
        card.hass = { states: { 'light.a': { state: 'off', attributes: {} } } } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', oldHass]]))).toBe(true);
    });

    it('skips re-render when no watched entity changed', () => {
        const card = makeCard({ domain: 'light' });
        const lightState = { state: 'on', attributes: {} };
        // a climate entity changes, but the lights card does not watch climate
        const oldHass = {
            states: { 'light.a': lightState, 'climate.b': { state: 'off', attributes: {} } },
        } as unknown as HomeAssistant;
        card.hass = {
            states: { 'light.a': lightState, 'climate.b': { state: 'heat', attributes: {} } },
        } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', oldHass]]))).toBe(false);
    });

    it('watches switches for the lights domain (light-like switches)', () => {
        const card = makeCard({ domain: 'light' });
        const lightState = { state: 'on', attributes: {} };
        const oldHass = {
            states: { 'light.a': lightState, 'switch.b': { state: 'off', attributes: {} } },
        } as unknown as HomeAssistant;
        card.hass = {
            states: { 'light.a': lightState, 'switch.b': { state: 'on', attributes: {} } },
        } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', oldHass]]))).toBe(true);
    });

    it('watches all contributing domains for the security pseudo-domain', () => {
        const card = makeCard({ domain: 'security' });
        const lockState = { state: 'locked', attributes: {} };
        const oldHass = { states: { 'lock.front': lockState } } as unknown as HomeAssistant;
        card.hass = { states: { 'lock.front': { state: 'unlocked', attributes: {} } } } as unknown as HomeAssistant;
        expect(shouldUpdate(card, new Map([['hass', oldHass]]))).toBe(true);
    });
});

describe('tap behaviour', () => {
    function tap(card: DomainSummaryCard): void {
        (card as unknown as { _handleTap: () => void })._handleTap();
    }

    it('pushes history and fires location-changed for a navigation_path', () => {
        const card = makeCard({ domain: 'light', navigation_path: '/lovelace/lights' });
        const pushSpy = vi.spyOn(history, 'pushState');
        let fired: CustomEvent | undefined;
        card.addEventListener('location-changed', (ev) => {
            fired = ev as CustomEvent;
        });

        tap(card);

        expect(pushSpy).toHaveBeenCalledWith(null, '', '/lovelace/lights');
        expect(fired).toBeDefined();
        expect(fired?.bubbles).toBe(true);
        expect(fired?.composed).toBe(true);
        pushSpy.mockRestore();
    });

    it('does nothing when neither navigation_path, tap_action nor entity is set', () => {
        const card = makeCard({ domain: 'light' });
        const pushSpy = vi.spyOn(history, 'pushState');
        let fired = false;
        card.addEventListener('location-changed', () => {
            fired = true;
        });

        tap(card);

        expect(pushSpy).not.toHaveBeenCalled();
        expect(fired).toBe(false);
        pushSpy.mockRestore();
    });

    it('fires hass-more-info for an entity card with no tap_action (weather default)', () => {
        const card = makeCard({ domain: 'weather', entity: 'weather.home' });
        let fired: CustomEvent | undefined;
        card.addEventListener('hass-more-info', (ev) => {
            fired = ev as CustomEvent;
        });

        tap(card);

        expect(fired?.detail).toEqual({ entityId: 'weather.home' });
        expect(fired?.composed).toBe(true);
    });

    it('honours a more-info tap_action', () => {
        const card = makeCard({ domain: 'weather', entity: 'weather.home', tap_action: { action: 'more-info' } });
        let fired: CustomEvent | undefined;
        card.addEventListener('hass-more-info', (ev) => {
            fired = ev as CustomEvent;
        });

        tap(card);

        expect(fired?.detail).toEqual({ entityId: 'weather.home' });
    });

    it('honours a navigate tap_action over more-info', () => {
        const card = makeCard({
            domain: 'weather',
            entity: 'weather.home',
            tap_action: { action: 'navigate', navigation_path: '/dashboard-weather/0' },
        });
        const pushSpy = vi.spyOn(history, 'pushState');
        tap(card);
        expect(pushSpy).toHaveBeenCalledWith(null, '', '/dashboard-weather/0');
        pushSpy.mockRestore();
    });

    it('honours a url tap_action', () => {
        const card = makeCard({ domain: 'weather', entity: 'weather.home', tap_action: { action: 'url', url: 'https://w.example' } });
        const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
        tap(card);
        expect(openSpy).toHaveBeenCalledWith('https://w.example');
        openSpy.mockRestore();
    });
});

describe('state-driven icon color', () => {
    async function renderCard(config: Partial<DomainSummaryCardConfig>, states: Record<string, { state: string }>) {
        const card = makeCard(config);
        card.hass = {
            states: Object.fromEntries(
                Object.entries(states).map(([id, { state }]) => [id, { state, attributes: {} }])
            ),
        } as unknown as HomeAssistant;
        document.body.appendChild(card);
        await (card as unknown as { updateComplete: Promise<unknown> }).updateComplete;
        const cardStyle = card.shadowRoot?.querySelector('ha-card')?.getAttribute('style') ?? '';
        card.remove();
        return cardStyle;
    }

    it('applies the accent color as --tile-color on ha-card when the domain is active', async () => {
        const style = await renderCard(
            { domain: 'light', icon: 'mdi:lightbulb-group', color: 'var(--amber-color, #ffc107)' },
            { 'light.a': { state: 'on' } }
        );
        expect(style).toContain('--tile-color: var(--amber-color, #ffc107)');
    });

    it('omits --tile-color when the domain is inactive', async () => {
        const style = await renderCard(
            { domain: 'light', icon: 'mdi:lightbulb-group', color: 'var(--amber-color, #ffc107)' },
            { 'light.a': { state: 'off' } }
        );
        expect(style).not.toContain('amber');
    });
});

describe('static subtitle override (Remote entry card)', () => {
    it('renders the literal subtitle instead of a domain aggregate', async () => {
        const card = makeCard({ domain: 'media_player', label: 'Remote', subtitle: 'Tap to pick a device' });
        card.hass = {
            states: { 'media_player.tv': { state: 'playing', attributes: {} } },
        } as unknown as HomeAssistant;
        document.body.appendChild(card);
        await (card as unknown as { updateComplete: Promise<unknown> }).updateComplete;
        const subtitle = card.shadowRoot?.querySelector('.secondary')?.textContent?.trim();
        card.remove();
        expect(subtitle).toBe('Tap to pick a device');
    });
});
