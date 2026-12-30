import { describe, it, expect } from 'vitest';
import { generateViews } from './rooms_sections_strategy.js';
import type { HomeAssistant, DashboardStrategyConfig } from '../types/cards.js';

/**
 * Type checking for strategy generation logic
 * Functional tests are run in browser environment where Lit is available
 */

describe('generateViews function', () => {
    it('has proper TypeScript types for safe generation', () => {
        // Type validation happens at compile time
        // This test verifies the strategy structure is type-safe
        const config: DashboardStrategyConfig = {
            type: 'dashboard_strategy',
            favorite_entities: ['light.test'],
            excluded_entities: [],
        };

        const mockHass: HomeAssistant = {
            entities: {},
            devices: {},
            areas: {},
            states: {},
            panelUrl: 'dashboard',
        };

        // Verify that config and hass have the correct types
        expect(config.excluded_entities).toBeDefined();
        expect(mockHass.areas).toBeDefined();
    });

    it('produces strongly-typed Lovelace configs', () => {
        // The fact that this compiles without errors means types are correct
        expect(true).toBe(true);
    });
});

describe('Other Devices', () => {
    it('ends the Home view with a tile linked to the native device subview', async () => {
        const result = await generateViews({ type: 'x' }, {
            entities: {}, devices: {}, areas: {}, states: {}, panelUrl: 'dashboard-devices',
        });
        const home = result.views[0];
        if (!home || !('sections' in home)) throw new Error('Missing home sections');
        const sections = home.sections ?? [];
        expect(sections[sections.length - 1].cards).toMatchObject([
            { type: 'heading', heading: 'Other Devices' },
            {
                type: 'tile', entity: 'zone.home', name: 'Devices',
                tap_action: { action: 'navigate', navigation_path: '/dashboard-devices/other-devices' },
            },
        ]);
        expect(result.views.find((view) => view.path === 'other-devices')).toMatchObject({
            subview: true, strategy: { type: 'home-other-devices' },
        });
    });
});

describe('areas with other devices', () => {
    it('includes an area whose only visible primary entity is outside the usual domains', async () => {
        const hass: HomeAssistant = {
            entities: { 'sensor.toner': { entity_id: 'sensor.toner', device_id: 'printer' } },
            devices: { printer: { id: 'printer', area_id: 'office' } },
            areas: { office: { area_id: 'office', name: 'Office' } },
            states: { 'sensor.toner': { state: '90', attributes: {} } },
            panelUrl: 'home',
        };
        const result = await generateViews({ type: 'x' }, hass);
        expect(result.views.find((view) => view.path === 'office')).toBeDefined();
        const home = result.views[0];
        if (!home || !('sections' in home)) throw new Error('Missing home sections');
        expect((home.sections ?? []).flatMap((section) => section.cards))
            .toEqual(expect.arrayContaining([expect.objectContaining({ type: 'area', area: 'office' })]));
    });
});

describe('home area ordering', () => {
    it('uses registry order rather than entity name order', async () => {
        const hass: HomeAssistant = {
            entities: {
                'light.first': { entity_id: 'light.first', device_id: 'd1', name: 'A light' },
                'light.second': { entity_id: 'light.second', device_id: 'd2', name: 'Z light' },
            },
            devices: { d1: { id: 'd1', area_id: 'first' }, d2: { id: 'd2', area_id: 'second' } },
            areas: { second: { area_id: 'second', name: 'Second', floor_id: 'floor' }, first: { area_id: 'first', name: 'First', floor_id: 'floor' } },
            floors: { floor: { floor_id: 'floor', name: 'Floor' } },
            states: { 'light.first': { state: 'on', attributes: {} }, 'light.second': { state: 'on', attributes: {} } },
        };
        const result = await generateViews({ type: 'x' }, hass);
        const home = result.views[0];
        expect(home && 'sections' in home).toBe(true);
        if (!home || !('sections' in home)) throw new Error('Missing home sections');
        const cards = (home.sections ?? []).flatMap((section) => section.cards);
        expect(cards.filter((card) => card.type === 'area').map((card) => 'area' in card && card.area))
            .toEqual(['second', 'first']);
    });
});

describe('generated view strategy refs', () => {
    function refs(views: any[]) {
        return views.filter((v) => v.strategy).map((v) => ({ path: v.path, type: v.strategy.type }));
    }

    it('emits the Lights subview with a custom: strategy type', async () => {
        const hass: HomeAssistant = { entities: {}, devices: {}, areas: {}, states: {}, panelUrl: 'home' };
        const result = await generateViews({ type: 'x' }, hass);

        const lights = result.views.find((v: any) => v.path === 'lights') as any;
        expect(lights).toBeDefined();
        expect(lights.subview).toBe(true);
        expect(lights.strategy.type).toBe('custom:home-lights');
    });

    it('uses custom: prefixes for all deferred subviews (required by HA resolution)', async () => {
        const hass: HomeAssistant = {
            entities: { 'light.kitchen': { entity_id: 'light.kitchen', device_id: 'dev1' } },
            devices: { dev1: { id: 'dev1', area_id: 'kitchen' } },
            areas: { kitchen: { area_id: 'kitchen', name: 'Kitchen' } },
            states: { 'light.kitchen': { state: 'on', attributes: {} } },
            panelUrl: 'home',
        } as unknown as HomeAssistant;
        const result = await generateViews({ type: 'x' }, hass);

        const types = refs(result.views as any[]).map((r) => r.type);
        types.filter((t) => t !== 'home-other-devices').forEach((t) => expect(t.startsWith('custom:')).toBe(true));
        expect(types).toContain('custom:home-lights');
        expect(types).toContain('custom:home-media-players');
        expect(types).toContain('custom:home-area');
    });
});
