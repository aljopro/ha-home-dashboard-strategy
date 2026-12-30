/**
 * Visual editor for `extra_cards_for_media_player` inside the Remote section
 * of the dashboard strategy config.
 *
 * Renders a list of configured media players. Each row can be expanded to show
 * an `ha-yaml-editor` for the player's cards array. Players can be added via
 * an entity picker (filtered to `media_player`) and removed individually.
 *
 * Emits `remote-cards-changed` (bubbles, composed) with
 * `detail: { extraCards: ExtraCardsByPlayer }` whenever the config changes.
 */

import { LitElement, html, nothing, css } from 'lit';
import type { TemplateResult, CSSResultGroup } from 'lit';
import type { HomeAssistant, ExtraCardsByPlayer, LovelaceCardConfig } from '../../types/cards.js';

const MDI_CHEVRON_DOWN =
    'M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z';
const MDI_CHEVRON_UP =
    'M7.41,15.41L12,10.83L16.59,15.41L18,14L12,8L6,14L7.41,15.41Z';
const MDI_DELETE =
    'M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z';

export class RemoteCardsEditor extends LitElement {
    static styles: CSSResultGroup = css`
        :host {
            display: block;
        }
        .section-header {
            display: flex;
            align-items: center;
            padding: 16px 0 4px;
            font-weight: 500;
            font-size: 14px;
            color: var(--primary-text-color);
        }
        .player-row {
            display: flex;
            align-items: center;
            padding: 2px 8px;
            border-radius: 4px;
            cursor: pointer;
        }
        .player-row:hover {
            background: var(--secondary-background-color);
        }
        .player-label {
            flex: 1;
            font-size: 14px;
            padding: 8px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            color: var(--primary-text-color);
        }
        .player-label.empty {
            color: var(--secondary-text-color);
            font-style: italic;
        }
        .editor-area {
            padding: 0 16px 12px;
        }
        .editor-label {
            font-size: 12px;
            color: var(--secondary-text-color);
            margin-bottom: 4px;
        }
        .add-row {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 4px 0 8px;
        }
        .add-picker {
            flex: 1;
        }
        .divider {
            height: 1px;
            background: var(--divider-color);
            margin: 4px 0 8px;
        }
    `;

    static properties = {
        hass: { attribute: false },
        extraCards: { attribute: false },
        _expandedEntityId: { state: true },
        _pendingEntityId: { state: true },
    };

    declare hass?: HomeAssistant;
    declare extraCards: ExtraCardsByPlayer;
    declare private _expandedEntityId: string | null;
    declare private _pendingEntityId: string;

    constructor() {
        super();
        this.extraCards = {};
        this._expandedEntityId = null;
        this._pendingEntityId = '';
    }

    render(): TemplateResult {
        const entries = Object.entries(this.extraCards ?? {});
        return html`
            <div class="section-header">Remote — extra cards per player</div>
            ${entries.map(([entityId, cfg]) => this._renderPlayerRow(entityId, cfg.cards))}
            <div class="divider"></div>
            <div class="add-row">
                <ha-entity-picker
                    class="add-picker"
                    .hass=${this.hass}
                    .value=${this._pendingEntityId}
                    .includeDomains=${['media_player']}
                    allow-custom-entity
                    @value-changed=${this._pendingEntityChanged}
                ></ha-entity-picker>
                <ha-button
                    @click=${this._addPlayer}
                    .disabled=${!this._pendingEntityId}
                >Add player</ha-button>
            </div>
        `;
    }

    private _renderPlayerRow(entityId: string, cards: LovelaceCardConfig[]): TemplateResult {
        const expanded = this._expandedEntityId === entityId;
        const friendlyName = this.hass?.states?.[entityId]?.attributes?.friendly_name ?? entityId;
        const chevron = expanded ? MDI_CHEVRON_UP : MDI_CHEVRON_DOWN;

        return html`
            <div class="player-row" @click=${() => this._toggleExpand(entityId)}>
                <span class="player-label">${friendlyName}</span>
                <ha-icon-button
                    .label=${'Remove'}
                    @click=${(ev: Event) => { ev.stopPropagation(); this._removePlayer(entityId); }}
                >
                    <ha-svg-icon .path=${MDI_DELETE}></ha-svg-icon>
                </ha-icon-button>
                <ha-icon-button
                    .label=${expanded ? 'Collapse' : 'Expand'}
                    @click=${(ev: Event) => { ev.stopPropagation(); this._toggleExpand(entityId); }}
                >
                    <ha-svg-icon .path=${chevron}></ha-svg-icon>
                </ha-icon-button>
            </div>
            ${expanded ? html`
                <div class="editor-area">
                    <div class="editor-label">Cards (YAML list)</div>
                    <ha-yaml-editor
                        .hass=${this.hass}
                        .defaultValue=${cards ?? []}
                        @value-changed=${(ev: CustomEvent) => this._yamlChanged(ev, entityId)}
                    ></ha-yaml-editor>
                </div>
            ` : nothing}
        `;
    }

    private _toggleExpand(entityId: string): void {
        this._expandedEntityId = this._expandedEntityId === entityId ? null : entityId;
    }

    private _pendingEntityChanged(ev: CustomEvent): void {
        ev.stopPropagation();
        this._pendingEntityId = ev.detail.value ?? '';
    }

    private _addPlayer(): void {
        const id = this._pendingEntityId;
        if (!id || this.extraCards?.[id]) return;
        const updated: ExtraCardsByPlayer = { ...(this.extraCards ?? {}), [id]: { cards: [] } };
        this._pendingEntityId = '';
        this._expandedEntityId = id;
        this._emit(updated);
    }

    private _removePlayer(entityId: string): void {
        if (this._expandedEntityId === entityId) this._expandedEntityId = null;
        const updated = { ...(this.extraCards ?? {}) };
        delete updated[entityId];
        this._emit(updated);
    }

    private _yamlChanged(ev: CustomEvent, entityId: string): void {
        ev.stopPropagation();
        if (!ev.detail.isValid) return;
        const cards = ev.detail.value as LovelaceCardConfig[];
        const updated: ExtraCardsByPlayer = {
            ...(this.extraCards ?? {}),
            [entityId]: { cards },
        };
        this._emit(updated);
    }

    private _emit(extraCards: ExtraCardsByPlayer): void {
        this.dispatchEvent(
            new CustomEvent('remote-cards-changed', {
                bubbles: true,
                composed: true,
                detail: { extraCards },
            })
        );
    }
}

if (!customElements.get('ll-strategy-remote-cards-editor')) {
    customElements.define('ll-strategy-remote-cards-editor', RemoteCardsEditor);
}
