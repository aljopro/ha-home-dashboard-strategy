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

/** A minimal state shape for the now-playing helpers. */
interface PlayerState {
    state?: string;
    attributes?: Record<string, unknown>;
}

/** Now-playing summary derived from a media player's attributes. */
export interface NowPlaying {
    /** Album / cover art URL (HA proxies it onto `entity_picture`), or null. */
    image: string | null;
    /** Primary line — the track / episode / app, or null when nothing is set. */
    title: string | null;
    /** Secondary line — artist / series+episode / album / channel, or null. */
    subtitle: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/**
 * Derive the now-playing image/title/subtitle from a player state, mirroring the
 * built-in media-control card's header: title is the track/episode (falling back
 * to the app), subtitle stitches the most useful context (artist, series+S/E,
 * album, channel). All fields are independently nullable.
 */
export function nowPlaying(state: PlayerState | undefined): NowPlaying {
    const a = state?.attributes ?? {};
    const title = str(a.media_title) ?? str(a.app_name);

    const parts: string[] = [];
    const artist = str(a.media_artist) ?? str(a.media_album_artist);
    if (artist) parts.push(artist);

    const series = str(a.media_series_title);
    if (series) {
        const season = a.media_season;
        const episode = a.media_episode;
        parts.push(season && episode ? `${series} · S${season}E${episode}` : series);
    }

    const album = str(a.media_album_name);
    if (album && album !== title) parts.push(album);

    const channel = str(a.media_channel);
    if (channel && channel !== title) parts.push(channel);

    // Fall back to app_name as context when it isn't already the title.
    const app = str(a.app_name);
    if (parts.length === 0 && app && app !== title) parts.push(app);

    return {
        image: str(a.entity_picture),
        title,
        subtitle: parts.length ? parts.join(' · ') : null,
    };
}

/**
 * Playback progress as a fraction 0..1, or null when there is no duration.
 * While playing, the position is interpolated from `media_position_updated_at`
 * so the bar advances between state updates (same approach as the built-in card).
 */
export function mediaProgress(state: PlayerState | undefined, now: number = Date.now()): number | null {
    const a = state?.attributes ?? {};
    const duration = Number(a.media_duration);
    if (!duration || duration <= 0) return null;

    let position = Number(a.media_position ?? 0);
    if (state?.state === 'playing' && typeof a.media_position_updated_at === 'string') {
        const updated = Date.parse(a.media_position_updated_at);
        if (!Number.isNaN(updated)) position += (now - updated) / 1000;
    }
    return Math.max(0, Math.min(1, position / duration));
}

/** `MediaPlayerEntityFeature.BROWSE_MEDIA` bit in `attributes.supported_features`. */
export const MEDIA_FEATURE_BROWSE = 131072;
/** `MediaPlayerEntityFeature.VOLUME_SET` bit in `attributes.supported_features`. */
export const MEDIA_FEATURE_VOLUME_SET = 4;
/** `MediaPlayerEntityFeature.VOLUME_MUTE` bit in `attributes.supported_features`. */
export const MEDIA_FEATURE_VOLUME_MUTE = 8;
/** `MediaPlayerEntityFeature.SELECT_SOURCE` bit in `attributes.supported_features`. */
export const MEDIA_FEATURE_SELECT_SOURCE = 4096;

/**
 * Whether a media player advertises a given HA feature bit.
 * Home Assistant exposes these flags in `attributes.supported_features`.
 */
export function supportsFeature(state: { attributes?: Record<string, unknown> } | undefined, feature: number): boolean {
    const features = Number(state?.attributes?.supported_features ?? 0);
    return (features & feature) !== 0;
}

/** Whether a media player advertises media browsing support. */
export function supportsBrowseMedia(state: { attributes?: Record<string, unknown> } | undefined): boolean {
    return supportsFeature(state, MEDIA_FEATURE_BROWSE);
}

/** Whether the player supports volume-up / volume-down / volume-set actions. */
export function supportsVolumeSet(state: { attributes?: Record<string, unknown> } | undefined): boolean {
    return supportsFeature(state, MEDIA_FEATURE_VOLUME_SET);
}

/** Whether the player supports the mute/unmute action. */
export function supportsVolumeMute(state: { attributes?: Record<string, unknown> } | undefined): boolean {
    return supportsFeature(state, MEDIA_FEATURE_VOLUME_MUTE);
}

/** Whether the player supports source selection. */
export function supportsSelectSource(state: { attributes?: Record<string, unknown> } | undefined): boolean {
    return supportsFeature(state, MEDIA_FEATURE_SELECT_SOURCE);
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

/**
 * Directional / navigation key names for `remote.send_command`, per the remote
 * entity's integration. The command strings are integration-specific — e.g.
 * `androidtv_remote` validates each command against its `RemoteKeyCode` enum, so
 * a generic "UP" throws ("no value defined for name 'KEYCODE_UP'"); it needs
 * "DPAD_UP". A key omitted from a platform's map means that integration has no
 * defined code for it, so the button is hidden rather than sent (and would fail).
 */
export interface RemoteKeyMap {
    up?: string;
    down?: string;
    left?: string;
    right?: string;
    ok?: string;
    back?: string;
    home?: string;
    menu?: string;
    /**
     * Opens the TV's native input/source overlay. Used for players that don't
     * expose `source_list` (e.g. Android TV Remote, which has no SELECT_SOURCE)
     * — the card shows an "Inputs" button that fires this key instead.
     */
    input?: string;
}

export const REMOTE_KEY_MAPS: Record<string, RemoteKeyMap> = {
    // Android TV / Google TV — commands map to RemoteKeyCode KEYCODE_<command>.
    androidtv_remote: {
        up: 'DPAD_UP',
        down: 'DPAD_DOWN',
        left: 'DPAD_LEFT',
        right: 'DPAD_RIGHT',
        ok: 'DPAD_CENTER',
        back: 'BACK',
        home: 'HOME',
        menu: 'MENU',
        // KEYCODE_TV_INPUT — opens the TV's input-selector overlay (the integration
        // exposes no SELECT_SOURCE / source_list, so this is how inputs are reached).
        input: 'TV_INPUT',
    },
    // Apple TV (pyatv) — lower-case command names; "menu" is the back button.
    apple_tv: {
        up: 'up',
        down: 'down',
        left: 'left',
        right: 'right',
        ok: 'select',
        back: 'menu',
        home: 'home',
    },
    // Sony Bravia (braviatv / pybravia) — PascalCase IRCC command names.
    braviatv: {
        up: 'Up',
        down: 'Down',
        left: 'Left',
        right: 'Right',
        ok: 'Confirm',
        back: 'Return',
        home: 'Home',
        menu: 'Options',
    },
    // LG webOS (webostv / aiowebostv) — upper-case button names.
    webostv: {
        up: 'UP',
        down: 'DOWN',
        left: 'LEFT',
        right: 'RIGHT',
        ok: 'ENTER',
        back: 'BACK',
        home: 'HOME',
        menu: 'MENU',
    },
    // Roku (roku integration) — ECP keypress names (PascalCase). No dedicated
    // "menu" key; Info (the * button) is the closest. Untested locally.
    roku: {
        up: 'Up',
        down: 'Down',
        left: 'Left',
        right: 'Right',
        ok: 'Select',
        back: 'Back',
        home: 'Home',
        menu: 'Info',
    },
    // Amazon Fire TV (androidtv integration, ADB) — named key events. Best-effort
    // and untested; this integration's remote support varies by version, and many
    // Fire TVs expose no `remote.*` entity at all (in which case the d-pad simply
    // never shows). Correct these if a real Fire TV key misfires.
    androidtv: {
        up: 'UP',
        down: 'DOWN',
        left: 'LEFT',
        right: 'RIGHT',
        ok: 'CENTER',
        back: 'BACK',
        home: 'HOME',
        menu: 'MENU',
    },
};

/**
 * The key map for a companion remote, resolved from its integration `platform`.
 * Returns `null` when the platform is unknown/unmapped — the caller hides the
 * d-pad entirely rather than sending commands that the integration will reject.
 */
export function getRemoteKeyMap(hass: HomeAssistant, remoteEntityId: string): RemoteKeyMap | null {
    const platform = hass.entities?.[remoteEntityId]?.platform;
    return (platform && REMOTE_KEY_MAPS[platform]) || null;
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
