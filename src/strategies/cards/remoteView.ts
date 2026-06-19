/**
 * `ll-remote-view` — the Remote subview as a LitElement.
 *
 * Renders the picker card and remote card, then dynamically appends extra
 * cards for the currently-selected player. The active player is read from
 * localStorage (same key the picker card writes) and kept current via the
 * `storage` window event, so the extra cards swap reactively.
 *
 * Config shape (passed by the strategy or hand-authored):
 *   type: custom:ll-remote-view
 *   extra_cards_for_media_player:
 *     media_player.living_room_sony_xr_65x90k:
 *       cards:
 *         - type: tile
 *           entity: select.ai_sync_box_strip_hdmi_source
 *           features:
 *             - type: select-options
 *
 * Extra cards are rendered by HA's own `hui-card` element (the same element
 * the Lovelace renderer uses), so any card type HA supports works here.
 */

import { LitElement, html, nothing } from 'lit';
import type { PropertyValues, TemplateResult } from 'lit';
import type { HomeAssistant, RemoteViewConfig, LovelaceCardConfig } from '../../types/cards.js';
import { STORAGE_KEY } from './remoteControls.js';

// Side-effect imports: register the cards this view assembles.
import './remoteCard.js';
import './remotePickerCard.js';

export class RemoteView extends LitElement {
    static properties = {
        hass: { attribute: false },
        _config: { state: true },
        _player: { state: true },
    };

    declare hass: HomeAssistant;
    private declare _config: RemoteViewConfig;
    private declare _player: string;

    private _onStorage = (ev: StorageEvent): void => {
        if (ev.key === STORAGE_KEY) {
            this._player = ev.newValue ?? '';
        }
    };

    constructor() {
        super();
        this._player = '';
        this._config = {};
    }

    setConfig(config: RemoteViewConfig): void {
        this._config = config ?? {};
    }

    connectedCallback(): void {
        super.connectedCallback();
        try {
            this._player = localStorage.getItem(STORAGE_KEY) ?? '';
        } catch {
            /* storage unavailable */
        }
        window.addEventListener('storage', this._onStorage);
    }

    disconnectedCallback(): void {
        super.disconnectedCallback();
        window.removeEventListener('storage', this._onStorage);
    }

    protected shouldUpdate(changed: PropertyValues): boolean {
        // Re-render on config/player changes; skip pure hass ticks — the child
        // cards receive hass directly and manage their own update cycles.
        if (changed.has('_config') || changed.has('_player')) return true;
        if (changed.has('hass')) return false;
        return true;
    }

    protected render(): TemplateResult | typeof nothing {
        if (!this.hass) return nothing;

        const extraCards = this._player
            ? (this._config.extra_cards_for_media_player?.[this._player]?.cards ?? [])
            : [];

        return html`
            <ll-remote-picker-card .hass=${this.hass}></ll-remote-picker-card>
            <ll-remote-card .hass=${this.hass} .entity=${this._player}></ll-remote-card>
            ${extraCards.map((cfg) => this._renderHuiCard(cfg))}
        `;
    }

    /**
     * Render an arbitrary card config via HA's `hui-card` element. `hui-card`
     * is the same element Lovelace's sections renderer uses internally — it
     * resolves the type, calls `setConfig`, and passes `hass` down, so every
     * built-in and custom card type works here without any imports from the HA
     * frontend.
     */
    private _renderHuiCard(config: LovelaceCardConfig): TemplateResult {
        return html`<hui-card .config=${config} .hass=${this.hass}></hui-card>`;
    }
}

if (!customElements.get('ll-remote-view')) {
    customElements.define('ll-remote-view', RemoteView as unknown as CustomElementConstructor);
}
