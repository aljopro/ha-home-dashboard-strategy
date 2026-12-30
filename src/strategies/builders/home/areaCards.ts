/**
 * Pure functions for building area cards.
 * Takes config + entities + areas, returns array of area cards (no side effects).
 */

import type { StrategyCard } from '../../../types/cards.js';
import { Area, Floor } from '../../../types/core.js';

/**
 * Build a single area card with heading, area controls, and navigation.
 */
export function buildAreaCard(area: Area, basePath: string): StrategyCard {
    const pathPrefix = basePath ? `/${basePath}` : '';
    return {
        title: area.name,
        type: 'area',
        area: area.area_id,
        features_position: 'bottom',
        display_type: 'picture',
        grid_options: { columns: 6, rows: 3 },
        features: [
            {
                type: 'area-controls',
                controls: ['light', 'switch', 'fan', 'cover-shade', 'cover-blind', 'cover-garage', 'cover-door'],
            },
        ],
        navigation_path: `${pathPrefix}/${area.area_id}`,
    };
}

/**
 * Build floor headings and area cards in registry order.
 */
export function buildAreaCardsSection(areas: Area[], basePath: string, floors: Floor[]): StrategyCard[] {
    const validAreas = areas.filter((area) => area.area_id !== 'default' && area.name?.trim());
    const floorIds = new Set(floors.map((floor) => floor.floor_id));
    const cards: StrategyCard[] = [];

    const addGroup = (name: string, group: Area[], icon?: string | null) => {
        if (!group.length) return;
        cards.push({ type: 'heading', heading: name, heading_style: 'title', ...(icon ? { icon } : {}) });
        cards.push(...group.map((area) => buildAreaCard(area, basePath)));
    };

    for (const floor of floors) {
        addGroup(floor.name, validAreas.filter((area) => area.floor_id === floor.floor_id), floor.icon);
    }
    addGroup('Areas', validAreas.filter((area) => !area.floor_id || !floorIds.has(area.floor_id)));

    return cards;
}

/**
 * Extract area IDs from area cards (for filtering).
 */
export function getAreaIdsFromCards(cards: StrategyCard[]): string[] {
    return cards
        .filter((card): card is any & { area?: string } => 'area' in card)
        .map((card) => card.area!)
        .filter(Boolean);
}
