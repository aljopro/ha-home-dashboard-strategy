/**
 * `ll-remote-card` — interactive remote-control LitElement for a single
 * media player entity.
 *
 * The card is entity-driven: the player is supplied via the `entity` property
 * (set by `ll-remote-view` from localStorage, or hand-authored in YAML config).
 * When no entity is set the card renders an empty prompt. The companion
 * `remote.*` entity is resolved automatically from the player's device, and
 * the d-pad is shown only when a known key-map exists for that remote's
 * integration.
 *
 * Conventions (docs/UI_and_Lit_Standards.md): no experimental decorators —
 * reactive members via static `properties` + `declare`, defaults in the
 * constructor; guarded registration; theme tokens only; `shouldUpdate` gates
 * the hot `hass` path; all derivation lives in remoteControls.ts.
 */

import { LitElement, html, css, nothing } from 'lit';
import type { PropertyValues, TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { HomeAssistant, RemoteCard as RemoteCardConfig } from '../../types/cards.js';
import {
    entityName,
    getRemoteKeyMap,
    mediaProgress,
    nowPlaying,
    resolveCompanionRemote,
    supportsBrowseMedia,
    supportsSelectSource,
    supportsVolumeMute,
    supportsVolumeSet,
} from './remoteControls.js';
import type { RemoteKeyMap } from './remoteControls.js';

/** D-pad cells keyed by `RemoteKeyMap` slot; a cell renders only when mapped. */
type DpadKey = 'up' | 'down' | 'left' | 'right' | 'ok';
const DPAD: ReadonlyArray<{ key: DpadKey; icon: string; label: string; cell: string }> = [
    { key: 'up', icon: 'mdi:chevron-up', label: 'Up', cell: 'up' },
    { key: 'left', icon: 'mdi:chevron-left', label: 'Left', cell: 'left' },
    { key: 'ok', icon: 'mdi:circle-medium', label: 'OK', cell: 'ok' },
    { key: 'right', icon: 'mdi:chevron-right', label: 'Right', cell: 'right' },
    { key: 'down', icon: 'mdi:chevron-down', label: 'Down', cell: 'down' },
];

/** Bottom navigation row, also keyed by `RemoteKeyMap` slot. */
type NavKey = 'back' | 'home' | 'menu';
const NAV: ReadonlyArray<{ key: NavKey; icon: string; label: string }> = [
    { key: 'back', icon: 'mdi:arrow-left', label: 'Back' },
    { key: 'home', icon: 'mdi:home', label: 'Home' },
    { key: 'menu', icon: 'mdi:menu', label: 'Menu' },
];

export class RemoteCard extends LitElement {
    static properties = {
        hass: { attribute: false },
        _config: { state: true },
        /**
         * The media_player entity_id to control. Set by the parent view from
         * localStorage, or by hand-authored config via `setConfig`. Reactive so
         * the card re-renders when the view swaps the active player.
         */
        entity: { attribute: false },
    };

    declare hass: HomeAssistant;
    private declare _config: RemoteCardConfig;
    declare entity: string;

    /** Ticks the progress bar forward while media is playing. */
    private _progressTimer?: ReturnType<typeof setInterval>;

    constructor() {
        super();
        this.entity = '';
    }

    disconnectedCallback(): void {
        super.disconnectedCallback();
        this._stopProgressTimer();
    }

    private _syncProgressTimer(): void {
        const state = this.entity ? this.hass?.states?.[this.entity] : undefined;
        const ticking = state?.state === 'playing' && Number(state.attributes?.media_duration) > 0;
        if (ticking && !this._progressTimer) {
            this._progressTimer = setInterval(() => this.requestUpdate(), 1000);
        } else if (!ticking && this._progressTimer) {
            this._stopProgressTimer();
        }
    }

    private _stopProgressTimer(): void {
        if (this._progressTimer) {
            clearInterval(this._progressTimer);
            this._progressTimer = undefined;
        }
    }

    protected updated(): void {
        this._syncProgressTimer();
    }

    setConfig(config: RemoteCardConfig): void {
        this._config = config ?? { type: 'custom:ll-remote-card' };
        // Allow entity to be baked into hand-authored YAML config.
        if (config?.entity && !this.entity) {
            this.entity = config.entity;
        }
    }

    static getStubConfig(): RemoteCardConfig {
        return { type: 'custom:ll-remote-card' };
    }

    protected shouldUpdate(changed: PropertyValues): boolean {
        if (changed.has('_config') || changed.has('entity')) return true;
        if (changed.has('hass')) {
            const old = changed.get('hass') as HomeAssistant | undefined;
            if (!old || !this.entity) return true;
            const watched = [this.entity, resolveCompanionRemote(this.hass, this.entity)].filter(
                (id): id is string => Boolean(id)
            );
            return watched.some((id) => old.states?.[id] !== this.hass.states?.[id]);
        }
        return true;
    }

    protected render() {
        if (!this.hass) return nothing;

        const state = this.entity ? this.hass.states?.[this.entity] : undefined;

        return html`
            <ha-card>
                ${state ? this._renderPad(state) : this._renderEmpty()}
            </ha-card>
        `;
    }

    private _renderEmpty() {
        return html`<div class="empty">Select a device to start controlling it.</div>`;
    }

    private _renderPad(state: { state: string; attributes: Record<string, unknown> }) {
        const isPlaying = state.state === 'playing';
        const isOff = state.state === 'off' || state.state === 'standby' || state.state === 'unavailable';
        const mutedFlag = Boolean(state.attributes.is_volume_muted);
        const showMuted = mutedFlag || state.attributes.volume_level === 0;
        const sources = (state.attributes.source_list as string[] | undefined) ?? [];
        const currentSource = (state.attributes.source as string | undefined) ?? '';
        const companion = resolveCompanionRemote(this.hass, this.entity);
        const keyMap = companion ? getRemoteKeyMap(this.hass, companion) : null;

        return html`
            <div class="topline">
                ${this._iconButton('mdi:power', 'Power', () => this._media('toggle'), {
                    active: !isOff,
                })}
                <span class="name" title=${entityName(this.hass, this.entity)}>
                    ${entityName(this.hass, this.entity)}
                </span>
                ${supportsBrowseMedia(state)
                    ? this._iconButton('mdi:play-box-multiple', 'Browse media', () => this._fireMoreInfo(this.entity))
                    : html`<span class="spacer"></span>`}
            </div>

            ${this._renderNowPlaying(state)}

            <div class="transport">
                ${this._iconButton('mdi:skip-previous', 'Previous', () => this._media('media_previous_track'))}
                ${this._iconButton(isPlaying ? 'mdi:pause' : 'mdi:play', isPlaying ? 'Pause' : 'Play', () =>
                    this._media('media_play_pause')
                )}
                ${this._iconButton('mdi:skip-next', 'Next', () => this._media('media_next_track'))}
                ${this._iconButton('mdi:stop', 'Stop', () => this._media('media_stop'))}
            </div>

            <div class="volume">
                ${this._iconButton('mdi:volume-minus', 'Volume down', () => this._media('volume_down'))}
                ${this._iconButton(
                    showMuted ? 'mdi:volume-off' : 'mdi:volume-high',
                    showMuted ? 'Unmute' : 'Mute',
                    () => this._media('volume_mute', { is_volume_muted: !mutedFlag }),
                    { active: showMuted }
                )}
                ${this._iconButton('mdi:volume-plus', 'Volume up', () => this._media('volume_up'))}
            </div>

            ${keyMap ? this._renderDpad(keyMap) : nothing}
            ${sources.length > 0
                ? html`
                      <ha-selector
                          class="source"
                          .hass=${this.hass}
                          .selector=${{
                              select: {
                                  options: sources.map((s) => ({ value: s, label: s })),
                                  mode: 'dropdown',
                              },
                          }}
                          .value=${currentSource}
                          @value-changed=${this._onSourceSelected}
                      ></ha-selector>
                  `
                : nothing}
        `;
    }

    private _renderNowPlaying(state: { state: string; attributes: Record<string, unknown> }) {
        const np = nowPlaying(state);
        if (!np.image && !np.title) return nothing;

        const fraction = mediaProgress(state);

        return html`
            <div class="nowplaying">
                ${np.image ? html`<img class="art" src=${np.image} alt="" referrerpolicy="no-referrer" />` : nothing}
                <div class="meta">
                    ${np.title ? html`<span class="np-title" title=${np.title}>${np.title}</span>` : nothing}
                    ${np.subtitle ? html`<span class="np-sub" title=${np.subtitle}>${np.subtitle}</span>` : nothing}
                </div>
            </div>
            ${fraction !== null
                ? html`<div class="progress">
                      <div class="bar" style="width: ${(fraction * 100).toFixed(2)}%"></div>
                  </div>`
                : nothing}
        `;
    }

    private _renderDpad(keyMap: RemoteKeyMap) {
        const dpadCells = DPAD.filter((b) => keyMap[b.key]);
        const navButtons = NAV.filter((b) => keyMap[b.key]);
        if (dpadCells.length === 0 && navButtons.length === 0) return nothing;

        return html`
            ${dpadCells.length > 0
                ? html`<div class="dpad">
                      ${repeat(
                          dpadCells,
                          (b) => b.key,
                          (b) =>
                              html`<div class="cell ${b.cell}">
                                  ${this._iconButton(b.icon, b.label, () => this._command(keyMap[b.key]))}
                              </div>`
                      )}
                  </div>`
                : nothing}
            ${navButtons.length > 0
                ? html`<div class="navrow">
                      ${repeat(
                          navButtons,
                          (b) => b.key,
                          (b) => this._iconButton(b.icon, b.label, () => this._command(keyMap[b.key]))
                      )}
                  </div>`
                : nothing}
        `;
    }

    private _iconButton(
        icon: string,
        label: string,
        onClick: () => void,
        opts: { active?: boolean } = {}
    ): TemplateResult {
        return html`
            <button
                class="btn ${opts.active ? 'active' : ''}"
                type="button"
                aria-label=${label}
                title=${label}
                @click=${onClick}
            >
                <ha-icon .icon=${icon}></ha-icon>
            </button>
        `;
    }

    // --- selection handlers ------------------------------------------------

    private _pickValue(ev: Event): string {
        const detail = (ev as CustomEvent).detail as { value?: unknown } | undefined;
        if (detail && 'value' in detail) {
            return typeof detail.value === 'string' ? detail.value : '';
        }
        const target = ev.target as { value?: unknown } | null;
        return typeof target?.value === 'string' ? target.value : '';
    }

    private _selectSource(source: string): void {
        if (!source) return;
        const current = this.hass.states?.[this.entity]?.attributes?.source;
        if (source === current) return;
        this._media('select_source', { source });
    }

    private _onSourceSelected = (ev: Event): void => {
        this._selectSource(this._pickValue(ev));
    };

    // --- service calls -----------------------------------------------------

    private _media(service: string, data: Record<string, unknown> = {}): void {
        if (!this.entity) return;

        const state = this.hass.states?.[this.entity];
        const hasFeatureBits = Object.prototype.hasOwnProperty.call(state?.attributes ?? {}, 'supported_features');

        if (service === 'volume_mute' && hasFeatureBits && !supportsVolumeMute(state)) return;
        if ((service === 'volume_up' || service === 'volume_down') && hasFeatureBits && !supportsVolumeSet(state))
            return;
        if (service === 'select_source' && hasFeatureBits && !supportsSelectSource(state)) return;

        this.hass.callService?.('media_player', service, { entity_id: this.entity, ...data });
    }

    private _command(command: string | undefined): void {
        if (!command) return;
        const companion = resolveCompanionRemote(this.hass, this.entity);
        if (!companion) return;
        this.hass.callService?.('remote', 'send_command', { entity_id: companion, command });
    }

    private _fireMoreInfo(entityId: string): void {
        this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
    }

    static styles = css`
        :host {
            display: block;
            width: 100%;
        }
        ha-card {
            width: 100%;
            min-width: 320px;
            margin: 0 auto;
            padding: 16px;
            display: flex;
            flex-direction: column;
            gap: 16px;
        }

        .empty {
            color: var(--secondary-text-color, #727272);
            font-size: 0.9rem;
            text-align: center;
            padding: 16px 0;
        }
        .topline {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 12px;
        }
        .name {
            flex: 1;
            text-align: center;
            font-weight: 600;
            color: var(--primary-text-color, #212121);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .spacer {
            flex: 0 0 44px;
        }
        .nowplaying {
            display: flex;
            align-items: center;
            gap: 12px;
            min-width: 0;
        }
        .art {
            width: 56px;
            height: 56px;
            border-radius: 8px;
            object-fit: cover;
            flex: 0 0 auto;
            background: var(--secondary-background-color, #e0e0e0);
        }
        .meta {
            display: flex;
            flex-direction: column;
            min-width: 0;
        }
        .np-title {
            font-weight: 600;
            color: var(--primary-text-color, #212121);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .np-sub {
            font-size: 0.85rem;
            color: var(--secondary-text-color, #727272);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .progress {
            height: 4px;
            border-radius: 2px;
            background: var(--divider-color, #bdbdbd);
            overflow: hidden;
        }
        .bar {
            height: 100%;
            background: var(--primary-color, #03a9f4);
            transition: width 1s linear;
        }
        .transport,
        .volume,
        .navrow {
            display: flex;
            justify-content: center;
            gap: 8px;
        }
        .source {
            width: 100%;
        }
        .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 44px;
            height: 44px;
            border: none;
            border-radius: 50%;
            cursor: pointer;
            color: var(--primary-text-color, #212121);
            background: var(--secondary-background-color, #e0e0e0);
            outline: none;
        }
        .btn:hover {
            background: var(--divider-color, #bdbdbd);
        }
        .btn:focus-visible {
            box-shadow: 0 0 0 2px var(--primary-color, #03a9f4);
        }
        .btn.active {
            color: var(--primary-color, #03a9f4);
        }
        .btn ha-icon {
            --mdc-icon-size: 24px;
        }
        .dpad {
            display: grid;
            grid-template-columns: repeat(3, 44px);
            grid-template-rows: repeat(3, 44px);
            justify-content: center;
            gap: 8px;
        }
        .cell {
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .cell.up {
            grid-column: 2;
            grid-row: 1;
        }
        .cell.left {
            grid-column: 1;
            grid-row: 2;
        }
        .cell.ok {
            grid-column: 2;
            grid-row: 2;
        }
        .cell.right {
            grid-column: 3;
            grid-row: 2;
        }
        .cell.down {
            grid-column: 2;
            grid-row: 3;
        }
        .cell.ok .btn {
            background: var(--primary-color, #03a9f4);
            color: var(--text-primary-color, #fff);
        }
    `;
}

if (!customElements.get('ll-remote-card')) {
    customElements.define('ll-remote-card', RemoteCard as unknown as CustomElementConstructor);
}
