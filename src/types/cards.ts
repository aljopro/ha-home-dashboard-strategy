/**
 * Lovelace card and view type definitions for better type safety
 * Based on Home Assistant Lovelace card structure
 * Reference: https://github.com/home-assistant/frontend/blob/dev/src/panels/lovelace/types.ts
 */

import { EntityRegistry, DeviceRegistry, AreaRegistry, HassStates, Floor } from "./core";

// ============================================================================
// Action & Navigation Types
// ============================================================================

/**
 * Action configuration for tap, hold, and double-tap interactions.
 * Aligns with HA frontend ActionConfig pattern.
 */
export interface ActionConfig {
    action: 'navigate' | 'call-service' | 'toggle' | 'more-info' | 'url' | 'none';
    navigation_path?: string;
    service?: string;
    service_data?: Record<string, unknown>;
    target?: HassServiceTarget;
    url?: string;
}

/**
 * Service target for service calls (entities, devices, areas, etc.)
 * Follows home-assistant-js-websocket HassServiceTarget pattern.
 */
export interface HassServiceTarget {
    entity_id?: string | string[];
    device_id?: string | string[];
    area_id?: string | string[];
    label_id?: string | string[];
}

// Base types for common properties
export interface GridOptions {
    columns?: number;
    rows?: number;
}

/**
 * @deprecated Use ActionConfig instead for consistency with HA frontend
 */
export type TapAction = ActionConfig;

/**
 * Heading card for section titles and subtitles.
 */
export interface HeadingCard extends LovelaceCardConfig {
    type: 'heading';
    heading: string;
    heading_style?: 'title' | 'subtitle';
    icon?: string;
    tap_action?: ActionConfig;
}

// ============================================================================
// Card Type Definitions
// ============================================================================

/**
 * Base card configuration interface.
 * All cards must extend this interface.
 * Aligns with HA frontend LovelaceCardConfig.
 */
export interface LovelaceCardConfig {
    type: string;
    view_layout?: Record<string, unknown>;
    layout_options?: Record<string, unknown>;
}

/**
 * Area card displaying a room/zone with entity controls.
 * References HA frontend AreaCardConfig.
 */
export interface AreaCard extends LovelaceCardConfig {
    type: 'area';
    title: string;
    area: string;
    features_position?: 'bottom' | 'top';
    display_type?: 'picture' | 'compact' | 'icon' | 'camera';
    grid_options?: GridOptions;
    features?: LovelaceCardFeatureConfig[];
    navigation_path: string;
    exclude_entities?: string[];
}

export interface LovelaceCardFeatureConfig {
    type: string;
    [key: string]: unknown;
}

/**
 * Entities card for displaying multiple entity controls.
 * References HA frontend EntitiesCardConfig.
 */
export interface EntitiesCard extends LovelaceCardConfig {
    type: 'entities';
    title?: string;
    entities: (string | EntitiesCardEntityConfig)[];
    show_header_toggle?: boolean;
    state_color?: boolean;
    theme?: string;
    icon?: string;
    show_empty?: boolean;
}

export interface EntitiesCardEntityConfig {
    entity: string;
    name?: string;
    icon?: string;
    show_name?: boolean;
    show_icon?: boolean;
    show_state?: boolean;
    state_color?: boolean;
}

/**
 * Media control card for media player entities.
 * References HA frontend MediaControlCardConfig.
 */
export interface MediaControlCard extends LovelaceCardConfig {
    type: 'media-control';
    entity: string;
    name?: string;
    theme?: string;
}

/**
 * Domain summary card showing aggregate status for a domain (or pseudo-domain
 * like `security`). Rendered by our own `ll-domain-summary-card` LitElement
 * (see src/strategies/cards/domainSummaryCard.ts) — never HA's internal
 * `home-summary` card type. Tapping navigates to our own subview.
 */
export interface DomainSummaryCard extends LovelaceCardConfig {
    type: 'custom:ll-domain-summary-card';
    /** HA domain (e.g. `light`) or pseudo-domain (e.g. `security`) to summarize. */
    domain: string;
    /**
     * Single entity to summarize instead of a whole domain (entity mode, used by
     * Weather). When set, the subtitle is derived from this entity rather than a
     * domain aggregate, and the default tap opens its more-info.
     */
    entity?: string;
    /** Display label, e.g. "Lights". Falls back to `domain` when omitted. */
    label?: string;
    /** mdi icon name, e.g. "mdi:lightbulb-group". */
    icon?: string;
    /** Optional accent color for the icon (CSS color or theme var). */
    color?: string;
    /**
     * Static subtitle override. When set, it is rendered verbatim instead of the
     * computed domain aggregate / entity summary — used by the Remote entry card,
     * which has no meaningful domain aggregate of its own. Avoids coupling the
     * summary card to the remote's localStorage selection (see FEATURES "Remote").
     */
    subtitle?: string;
    /** Dashboard path navigated to on tap, e.g. "/lovelace/lights". */
    navigation_path?: string;
    /**
     * Tap behaviour (more-info / navigate / url). Takes precedence over
     * navigation_path. When neither is set and `entity` is present, tap opens the
     * entity's more-info.
     */
    tap_action?: ActionConfig;
    grid_options?: GridOptions;
}

/**
 * A tile card feature (the control rows below a tile, e.g. `fan-speed`). HA hides
 * any feature the entity doesn't support, so several can be listed safely.
 * Aligns with HA frontend LovelaceCardFeatureConfig.
 */
export interface TileCardFeature {
    type: string;
    [key: string]: unknown;
}

/**
 * Tile card for displaying a single entity with optional picture.
 * Aligns with HA frontend TileCardConfig.
 */
export interface TileCard extends LovelaceCardConfig {
    type: 'tile';
    entity: string;
    show_entity_picture?: boolean;
    name?: string;
    icon?: string;
    color?: string;
    vertical?: boolean;
    hide_state?: boolean;
    features?: TileCardFeature[];
    tap_action?: ActionConfig;
    grid_options?: GridOptions;
    /**
     * What the state line shows. Each entry is an attribute name (rendered with
     * units, e.g. weather `temperature` → "90 °F") or a special key like
     * `state`. Multiple entries are joined by `·`. Omitted → the entity state.
     */
    state_content?: string | string[];
}

/**
 * Thermostat card for controlling a single climate entity (temperature dial +
 * HVAC modes). References HA frontend ThermostatCardConfig.
 */
export interface ThermostatCard extends LovelaceCardConfig {
    type: 'thermostat';
    entity: string;
    name?: string;
    theme?: string;
}

/**
 * Picture-entity card for showing a camera's image. For a camera entity the
 * built-in card polls the still image and keeps it current on its own (no custom
 * refresh timer needed). References HA frontend PictureEntityCardConfig.
 */
export interface PictureEntityCard extends LovelaceCardConfig {
    type: 'picture-entity';
    entity: string;
    /** 'auto' shows auto-updating stills; 'live' streams when supported. */
    camera_view?: 'auto' | 'live';
    name?: string;
    show_name?: boolean;
    show_state?: boolean;
}

/**
 * Extra Lovelace cards to inject into the remote view when a specific media
 * player is active. Keyed by `entity_id`; the value is an array of arbitrary
 * card configs (anything HA can render).
 *
 * Example (in strategy config, passed through to ll-remote-view):
 *   extra_cards_for_media_player:
 *     media_player.living_room_sony_xr_65x90k:
 *       cards:
 *         - type: tile
 *           entity: select.ai_sync_box_strip_hdmi_source
 *           features:
 *             - type: select-options
 */
export interface ExtraCardsForPlayer {
    cards: LovelaceCardConfig[];
}

export type ExtraCardsByPlayer = Record<string, ExtraCardsForPlayer>;

/**
 * Remote-control card. Rendered by our own `ll-remote-card` LitElement (see
 * src/strategies/cards/remoteCard.ts). Controls a single known media player
 * entity — no picker logic. The entity is supplied via config (set by the
 * strategy or hand-authored YAML); when omitted the card renders an empty
 * state prompting the user to select a device via the companion picker card.
 */
export interface RemoteCard extends LovelaceCardConfig {
    type: 'custom:ll-remote-card';
    /** The media_player entity_id this card controls. */
    entity?: string;
    grid_options?: GridOptions;
}

/**
 * Remote view element config. Rendered by our own `ll-remote-view` LitElement.
 * Combines a picker card + remote card and dynamically injects extra cards
 * for the active player from `extra_cards_for_media_player`.
 */
export interface RemoteViewConfig {
    extra_cards_for_media_player?: ExtraCardsByPlayer;
}

/**
 * Card shell for `ll-remote-view`. Used by `buildRemoteView` to embed the
 * view element inside a sections grid — not intended for hand-authoring.
 */
export interface RemoteViewCard extends LovelaceCardConfig {
    type: 'custom:ll-remote-view';
    extra_cards_for_media_player?: ExtraCardsByPlayer;
}

/**
 * Union type of all supported card types in this strategy.
 */
export type StrategyCard =
    | HeadingCard
    | AreaCard
    | EntitiesCard
    | MediaControlCard
    | DomainSummaryCard
    | RemoteCard
    | RemoteViewCard
    | TileCard
    | ThermostatCard
    | PictureEntityCard;

// ============================================================================
// Section & View Types
// ============================================================================

/**
 * Grid section for organizing cards.
 * Aligns with HA frontend grid layout patterns.
 */
export interface GridSection {
    type: 'grid';
    column_span?: number;
    columns?: number;
    cards: StrategyCard[];
    title?: string;
}

export type LovelaceSection = GridSection;

/**
 * Sections view with multiple card grids.
 * Aligns with HA frontend SectionsViewConfig pattern.
 */
export interface SectionsView {
    type: 'sections';
    title: string;
    path: string;
    subview?: boolean;
    icon?: string;
    max_columns?: number;
    sections?: LovelaceSection[];
    header?: Record<string, unknown>;
    badges?: unknown[];
    theme?: string;
}

export interface StragegyView {
    title: string;
    path: string;
    subview: boolean;
    strategy: {
        type: string
    },
}

export type LovelaceView = SectionsView | StragegyView;

/**
 * Complete Lovelace configuration output.
 * Aligns with HA frontend LovelaceConfig pattern.
 */
export interface LovelaceConfig {
    views: LovelaceView[];
}



/**
 * Minimal Home Assistant object type for strategy generation.
 * This is the interface passed to strategy generate() methods.
 * Aligns with partial HomeAssistant interface from HA frontend.
 */
export interface HomeAssistant {
    entities?: EntityRegistry;
    devices?: DeviceRegistry;
    areas?: AreaRegistry;
    floors?: Record<string, Floor>;
    states?: HassStates;
    panelUrl?: string;
    localize?: (key: string, options?: Record<string, unknown>) => string;
    /** Send a WebSocket command and await the response. Used for usage_prediction etc. */
    callWS?: <T>(message: Record<string, unknown>) => Promise<T>;
    /**
     * Call a Home Assistant service. Mirrors the frontend's `hass.callService`
     * signature; `serviceData` may carry `entity_id`. Used by interactive cards
     * (e.g. ll-remote-card) to drive media_player / remote services.
     */
    callService?: (
        domain: string,
        service: string,
        serviceData?: Record<string, unknown>,
        target?: HassServiceTarget
    ) => Promise<unknown>;
    /** HA core config, including the list of loaded integration components. */
    config?: {
        components?: string[];
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

// ============================================================================
// Strategy Configuration & Pattern
// ============================================================================

/**
 * Strategy configuration passed to generate() method.
 * Base interface for all strategy configs.
 */
export interface LovelaceStrategyConfig {
    type: string;
    [key: string]: unknown;
}

/**
 * Header configuration for the home view.
 * Editable via the graphical config editor (toggle + custom title text).
 */
export interface StrategyHeaderConfig {
    /** Whether to show the header at all. Defaults to shown when omitted. */
    show?: boolean;
    /** Custom heading text rendered at the top of the home view. */
    title?: string;
}

/**
 * Dashboard strategy configuration.
 * Extended with custom strategy-specific options.
 * All fields are optional and defaulted — a bare `{ type }` config must still
 * generate a valid dashboard. See docs/Strategy_API_Guidelines.md §6.
 */
export interface DashboardStrategyConfig extends LovelaceStrategyConfig {
    type: string;
    /** entity_ids omitted from the dashboard entirely. */
    excluded_entities?: string[];
    /** entity_ids pinned to the top "Favorites" section. */
    favorite_entities?: string[];
    /** Show frequently-used ("suggested") entities alongside favorites. */
    suggested?: boolean;
    /** Home-view header config (graphical editor: toggle + title). */
    header?: StrategyHeaderConfig;
    /**
     * Weather summary card. Rendered in the Summaries section as a tile (no
     * subview of our own). Shown only when the resolved weather entity exists in
     * `hass.states`.
     */
    weather?: {
        /** entity_id to read from. Defaults to the first `weather.*` in hass.states. */
        entity?: string;
        /**
         * What happens on tap. Set by the editor's action picker (more-info /
         * navigate / url). When omitted, the tile's default action applies —
         * opening the weather entity's own more-info view.
         */
        tap_action?: ActionConfig;
    };
    /**
     * Badges rendered at the top of the home view.
     * Accepts either full badge config objects (hand-authored YAML) or plain
     * entity_id strings (written by the graphical editor's entity picker).
     * `buildViewBadges` normalises strings to `{ type: 'entity', entity }`;
     * objects are passed through unchanged.
     */
    badges?: (string | Record<string, unknown>)[];
    /**
     * Config passed through verbatim to the `ll-remote-view` element, which
     * renders the Remote subview. See `RemoteViewConfig` for the shape.
     */
    remote?: RemoteViewConfig;
}

/**
 * Lovelace strategy interface.
 * Aligns with HA frontend LovelaceStrategy pattern.
 * Used for dashboard, view, and section strategies.
 */
export interface LovelaceStrategy {
    /**
     * Generate configuration based on strategy config and Home Assistant state.
     * Must return the generated configuration (typically LovelaceConfig for dashboard strategies).
     */
    generate(config: LovelaceStrategyConfig, hass: HomeAssistant): Promise<LovelaceConfig>;

    /**
     * Optional editor element for configuring the strategy.
     */
    getConfigElement?: () => HTMLElement;

    /**
     * Disable editor UI if true.
     */
    noEditor?: boolean;

    /**
     * Require configuration (don't auto-generate with empty config).
     */
    configRequired?: boolean;
}

/**
 * Dashboard strategy - generates complete LovelaceConfig.
 */
export interface LoveLaceDashboardStrategy extends LovelaceStrategy {
    generate(config: DashboardStrategyConfig, hass: HomeAssistant): Promise<LovelaceConfig>;
}
