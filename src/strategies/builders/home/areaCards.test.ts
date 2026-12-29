/**
 * Unit tests for areaCards.ts
 * Tests pure functions for building area card sections.
 */

import { describe, it, expect } from 'vitest';
import { buildAreaCard, buildAreaCardsSection, getAreaIdsFromCards } from './areaCards.js';
import type { AreaCard, StrategyCard } from '../../../types/cards.js';
import { Area } from '../../../types/core.js';

describe('areaCards', () => {
    describe('buildAreaCard', () => {
        it('creates area card with correct properties', () => {
            const area: Area = {
                area_id: 'living_room',
                name: 'Living Room',
            };

            const result = buildAreaCard(area, '') as AreaCard;

            expect(result.type).toBe('area');
            expect(result.area).toBe('living_room');
            expect(result.title).toBe('Living Room');
            expect(result.display_type).toBe('picture');
            expect(result.features_position).toBe('bottom');
            expect(result.navigation_path).toBe('/living_room');
            expect(result.grid_options).toEqual({ columns: 6, rows: 3 });
        });

        it('includes area-controls feature', () => {
            const area: Area = {
                area_id: 'kitchen',
                name: 'Kitchen',
            };

            const result = buildAreaCard(area, '') as AreaCard;

            expect(result.features).toBeDefined();
            expect(result.features?.[0]).toMatchObject({
                type: 'area-controls',
                controls: expect.arrayContaining(['light', 'switch', 'fan']),
            });
        });

        it('prepends basePath to navigation_path', () => {
            const area: Area = {
                area_id: 'bedroom',
                name: 'Bedroom',
            };

            const result = buildAreaCard(area, 'my-dashboard') as AreaCard;

            expect(result.navigation_path).toBe('/my-dashboard/bedroom');
        });
    });

    describe('buildAreaCardsSection', () => {
        it('returns heading followed by area cards', () => {
            const areas: Area[] = [
                { area_id: 'living_room', name: 'Living Room' },
                { area_id: 'bedroom', name: 'Bedroom' },
            ];

            const result = buildAreaCardsSection(areas, '', []);

            expect(result[0]).toMatchObject({
                type: 'heading',
                heading: 'Areas',
                heading_style: 'title',
            });
            expect(result.length).toBe(3); // heading + 2 area cards
            expect(result[1]).toMatchObject({ type: 'area', area: 'living_room' });
            expect(result[2]).toMatchObject({ type: 'area', area: 'bedroom' });
        });

        it('filters out default area', () => {
            const areas: Area[] = [
                { area_id: 'default', name: 'Default' },
                { area_id: 'living_room', name: 'Living Room' },
            ];

            const result = buildAreaCardsSection(areas, '', []);

            const areaCards = result.filter((c) => 'area' in c);
            expect(areaCards).toHaveLength(1);
            expect(areaCards[0]).toMatchObject({ area: 'living_room' });
        });

        it('filters out areas with empty names', () => {
            const areas: Area[] = [
                { area_id: 'empty', name: '   ' },
                { area_id: 'valid', name: 'Valid Area' },
            ];

            const result = buildAreaCardsSection(areas, '', []);

            const areaCards = result.filter((c) => 'area' in c);
            expect(areaCards).toHaveLength(1);
            expect(areaCards[0]).toMatchObject({ area: 'valid' });
        });

        it('groups floors and areas in registry order and keeps unassigned and orphaned areas', () => {
            const areas: Area[] = [
                { area_id: 'z', name: 'Zebra', floor_id: 'lower' },
                { area_id: 'b', name: 'Banana', floor_id: 'upper' },
                { area_id: 'a', name: 'Apple', floor_id: 'upper' },
                { area_id: 'orphan', name: 'Orphan', floor_id: 'missing' },
                { area_id: 'free', name: 'Free' },
            ];
            const result = buildAreaCardsSection(areas, '', [
                { floor_id: 'upper', name: 'Upper', icon: 'mdi:home' },
                { floor_id: 'lower', name: 'Lower' },
                { floor_id: 'empty', name: 'Empty' },
            ]);

            expect(result.map((card) => 'heading' in card ? card.heading : 'area' in card ? card.area : null))
                .toEqual(['Upper', 'b', 'a', 'Lower', 'z', 'Areas', 'orphan', 'free']);
            expect(result[0]).toMatchObject({ icon: 'mdi:home' });
        });
    });

    describe('getAreaIdsFromCards', () => {
        it('extracts area IDs from area cards', () => {
            const cards: StrategyCard[] = [
                {
                    type: 'heading',
                    heading: 'Areas',
                    heading_style: 'title',
                } as const,
                {
                    type: 'area' as const,
                    area: 'living_room',
                    title: 'Living Room',
                    navigation_path: '/living_room',
                },
                {
                    type: 'area' as const,
                    area: 'bedroom',
                    title: 'Bedroom',
                    navigation_path: '/bedroom',
                },
            ];

            const result = getAreaIdsFromCards(cards);

            expect(result).toEqual(['living_room', 'bedroom']);
        });

        it('filters out non-area cards', () => {
            const cards: StrategyCard[] = [
                {
                    type: 'heading',
                    heading: 'Areas',
                    heading_style: 'title',
                } as const,
                { type: 'entities', title: 'Entities', entities: [] } as const,
            ];

            const result = getAreaIdsFromCards(cards);

            expect(result).toHaveLength(0);
        });

        it('returns empty array for empty input', () => {
            const result = getAreaIdsFromCards([]);

            expect(result).toHaveLength(0);
        });
    });
});
