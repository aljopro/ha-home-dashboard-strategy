/**
 * `ll-remote-picker-card` — room and player picker for the Remote subview.
 *
 * Separated from `ll-remote-card` so the remote card itself is purely
 * entity-driven and can be embedded anywhere. This card owns the selection
 * UX: the user picks a room, then a media player in that room. The chosen
 * player is written to localStorage under `STORAGE_KEY` and broadcast via a
 * `ll-remote-player-changed` custom event so `ll-remote-view` (and any other
 * listener) can react without polling.
 *
 * Conventions (docs/UI_and_Lit_Standards.md): no experimental decorators;
 * reactive members via static `properties` + `declare`; guarded registration.
 */

import { LitElement, html, css, nothing } from 'lit';
import type { PropertyValues } from 'lit';
import type { HomeAssistant } from '../../types/cards.js';
import {
    OTHER_AREA,
    areaOfPlayer,
    buildRoomOptions,
    getPlayersInRoom,
    getRemoteMediaPlayers,
    readLastPlayer,
    writeLastPlayer,
} from './remoteControls.js';
import type { PickerOption } from './remoteControls.js';

/** Event detail emitted when the user picks a new player. */
export interface RemotePlayerChangedDetail {
    entityId: string;
}

export class RemotePickerCard extends LitElement {
    static properties = {
        hass: { attribute: false },
        _room: { state: true },
        _player: { state: true },
    };

    declare hass: HomeAssistant;
    private declare _room: string;
    private declare _player: string;

    private _restored = false;
    private _rooms: PickerOption[] = [];
    private _players: PickerOption[] = [];

    constructor() {
        super();
        this._room = '';
        this._player = '';
    }

    setConfig(): void {
        /* no config */
    }

    protected willUpdate(changed: PropertyValues): void {
        if (!this._restored && this.hass) {
            this._restored = true;
            const stored = readLastPlayer();
            if (stored && this.hass.states?.[stored]) {
                this._player = stored;
                this._room = areaOfPlayer(this.hass, stored) ?? OTHER_AREA;
            }
        }
        if (this.hass && (changed.has('hass') || changed.has('_room') || this._rooms.length === 0)) {
            this._rooms = buildRoomOptions(this.hass);
            this._players = getPlayersInRoom(this.hass, this._room);
        }
    }

    protected shouldUpdate(changed: PropertyValues): boolean {
        if (changed.has('_room') || changed.has('_player')) return true;
        if (changed.has('hass')) {
            // Only re-render on hass ticks before restore (picker options may
            // not be ready yet) or when the entity list changes.
            if (!this._restored) return true;
            const old = changed.get('hass') as HomeAssistant | undefined;
            if (!old) return true;
            // Cheap check: re-render only if the set of visible media players changed.
            const oldIds = Object.keys(old.entities ?? {}).filter((id) => id.startsWith('media_player.'));
            const newIds = Object.keys(this.hass.entities ?? {}).filter((id) => id.startsWith('media_player.'));
            return oldIds.length !== newIds.length || oldIds.some((id, i) => id !== newIds[i]);
        }
        return true;
    }

    protected render() {
        if (!this.hass) return nothing;

        return html`
            <ha-card>
                <div class="pickers">
                    <div class="picker-field">
                        <span class="picker-label">Room</span>
                        <ha-area-picker
                            class="picker-control"
                            .label=${''}
                            .hass=${this.hass}
                            .value=${this._room}
                            .areaFilter=${this._areaFilter}
                            @value-changed=${this._onRoomSelected}
                        ></ha-area-picker>
                    </div>
                    <div class="picker-field">
                        <span class="picker-label">Device</span>
                        <ha-entity-picker
                            class="picker-control"
                            .label=${''}
                            .hass=${this.hass}
                            .value=${this._player}
                            .includeEntities=${this._players.map((p) => p.id)}
                            .includeDomains=${['media_player']}
                            ?disabled=${!this._room}
                            @value-changed=${this._onEntitySelected}
                        ></ha-entity-picker>
                    </div>
                </div>
            </ha-card>
        `;
    }

    // --- area filter --------------------------------------------------------

    private _areaFilter = (area: { area_id?: string | null }): boolean => {
        if (!area?.area_id) return false;
        const roomId = area.area_id;
        if (roomId === OTHER_AREA) return false;
        return getRemoteMediaPlayers(this.hass).some((entity) => {
            const entityArea = areaOfPlayer(this.hass, entity.entity_id);
            return entityArea === roomId;
        });
    };

    // --- selection ----------------------------------------------------------

    private _selectRoom(id: string): void {
        if (!id || id === this._room) return;
        const valid = this._areaFilter({ area_id: id });
        if (!valid) {
            this._room = '';
            this._player = '';
            return;
        }
        this._room = id;
        this._player = '';
    }

    private _selectPlayer(id: string): void {
        if (!id || id === this._player) return;
        this._player = id;
        writeLastPlayer(id);
        this.dispatchEvent(
            new CustomEvent<RemotePlayerChangedDetail>('ll-remote-player-changed', {
                bubbles: true,
                composed: true,
                detail: { entityId: id },
            })
        );
    }

    private _pickValue(ev: Event): string {
        const detail = (ev as CustomEvent).detail as { value?: unknown } | undefined;
        if (detail && 'value' in detail) {
            return typeof detail.value === 'string' ? detail.value : '';
        }
        const target = ev.target as { value?: unknown } | null;
        return typeof target?.value === 'string' ? target.value : '';
    }

    private _onRoomSelected = (ev: Event): void => {
        this._selectRoom(this._pickValue(ev));
    };

    private _onEntitySelected = (ev: Event): void => {
        this._selectPlayer(this._pickValue(ev));
    };

    static styles = css`
        :host {
            display: block;
            width: 100%;
        }
        ha-card {
            width: 100%;
            padding: 16px;
        }
        .pickers {
            display: flex;
            gap: 12px;
            flex-wrap: wrap;
        }
        .picker-field {
            flex: 1 1 320px;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .picker-label {
            font-size: 0.875rem;
            font-weight: 500;
            color: var(--primary-text-color, #212121);
        }
        .picker-control {
            width: 100%;
        }
    `;
}

if (!customElements.get('ll-remote-picker-card')) {
    customElements.define('ll-remote-picker-card', RemotePickerCard as unknown as CustomElementConstructor);
}
