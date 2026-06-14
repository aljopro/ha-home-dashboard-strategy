/**
 * Pure helpers for the Remote card (`ll-remote-card`).
 *
 * One input, one output, no side effects (except the explicitly-isolated,
 * try/catch-wrapped `localStorage` accessors at the bottom). The Lit element in
 * remoteCard.ts is kept thin by delegating all registry/state derivation here,
 * which also makes this logic unit-testable without mounting the element —
 * mirroring the domainSummary.ts / domainSummaryCard.ts split.
 */

import type { HomeAssistant } from '../../types/cards.js';
import type { Entity } from '../../types/core.js';
import { getEntityAreaId, isEntityVisible } from '../builders/entities/entityFilters.js';
import { groupMediaPlayersByArea } from '../builders/subviews/mediaPlayersView.js';

/** Sentinel area id for players that belong to no area (the "Other" group). */
export const OTHER_AREA = '__other__';

/** localStorage key holding the last-selected player entity_id (per browser). */
export const STORAGE_KEY = 'll-remote-card:last-player';

/** A picker option: a stable id plus the label shown to the user. */
export interface PickerOption {
    id: string;
    name: string;
}

/** Visible `media_player.*` entities from the registry. */
export function getRemoteMediaPlayers(hass: HomeAssistant): Entity[] {
    return (Object.values(hass.entities ?? {}) as Entity[])
        .filter((e) => e.entity_id.startsWith('media_player.'))
        .filter((e) => isEntityVisible(e));
}

/** Friendly name for an entity: registry name → friendly_name → entity_id. */
export function entityName(hass: HomeAssistant, entityId: string): string {
    const registryName = hass.entities?.[entityId]?.name;
    if (registryName) return registryName;
    const friendly = hass.states?.[entityId]?.attributes?.friendly_name;
    return typeof friendly === 'string' && friendly ? friendly : entityId;
}

/** The area id a media player resolves to, or `null` when it has none. */
export function areaOfPlayer(hass: HomeAssistant, entityId: string): string | null {
    const entity = hass.entities?.[entityId];
    if (!entity) return null;
    return getEntityAreaId(entity, hass.devices);
}

/**
 * Room picker options: every area that contains at least one visible media
 * player (sorted by name), plus an "Other" group when any player has no area.
 */
export function buildRoomOptions(hass: HomeAssistant): PickerOption[] {
    const { mediaByArea, unassignedMedia } = groupMediaPlayersByArea(getRemoteMediaPlayers(hass), hass.devices);

    const options: PickerOption[] = [...mediaByArea.keys()]
        .map((areaId) => ({ id: areaId, name: hass.areas?.[areaId]?.name || areaId }))
        .sort((a, b) => a.name.localeCompare(b.name));

    if (unassignedMedia.length > 0) {
        options.push({ id: OTHER_AREA, name: 'Other' });
    }
    return options;
}

/** Player picker options for the chosen room, sorted by name. */
export function getPlayersInRoom(hass: HomeAssistant, roomId: string): PickerOption[] {
    if (!roomId) return [];
    return getRemoteMediaPlayers(hass)
        .filter((e) => {
            const area = getEntityAreaId(e, hass.devices);
            return roomId === OTHER_AREA ? area === null : area === roomId;
        })
        .map((e) => ({ id: e.entity_id, name: entityName(hass, e.entity_id) }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The companion `remote.*` entity for a media player — a visible remote entity
 * sharing the player's `device_id`. media_player has no native d-pad, so the
 * navigation pad only renders when this resolves. Returns `null` otherwise.
 */
export function resolveCompanionRemote(hass: HomeAssistant, playerEntityId: string): string | null {
    const deviceId = hass.entities?.[playerEntityId]?.device_id;
    if (!deviceId) return null;
    const match = (Object.values(hass.entities ?? {}) as Entity[]).find(
        (e) => e.entity_id.startsWith('remote.') && e.device_id === deviceId && isEntityVisible(e)
    );
    return match?.entity_id ?? null;
}

// ---------------------------------------------------------------------------
// localStorage — the only side-effecting helpers. Every access is wrapped so a
// private-mode / disabled-storage browser (where `localStorage` throws on touch)
// degrades to "no remembered device" instead of breaking the card.
// ---------------------------------------------------------------------------

/** Read the remembered player entity_id, or `null` if unset/unavailable. */
export function readLastPlayer(): string | null {
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

/** Persist the chosen player entity_id; silently no-ops if storage is blocked. */
export function writeLastPlayer(entityId: string): void {
    try {
        localStorage.setItem(STORAGE_KEY, entityId);
    } catch {
        /* storage unavailable — selection simply won't persist */
    }
}
