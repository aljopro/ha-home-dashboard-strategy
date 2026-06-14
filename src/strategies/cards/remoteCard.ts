/**
 * `ll-remote-card` — our own interactive remote-control LitElement.
 *
 * Unlike the summary/subview cards (which only assemble config), this is a
 * single stateful card: the user picks a room, then a media player in that room,
 * and the button pad targets that player. The chosen player is remembered in
 * `localStorage` and restored (and validated against `hass.states`) on load.
 *
 * Buttons map to universal `media_player.*` services so they work for any
 * player. A directional d-pad is rendered only when a companion `remote.*`
 * entity resolves for the player's device (media_player has no native d-pad);
 * those buttons dispatch `remote.send_command`.
 *
 * Conventions (docs/UI_and_Lit_Standards.md): no experimental decorators —
 * reactive members via static `properties` + `declare`, defaults set in the
 * constructor; guarded registration; theme tokens only; `shouldUpdate` gates the
 * hot `hass` path; all derivation lives in remoteControls.ts so render stays pure.
 */

import { LitElement, html, css, nothing } from 'lit';
import type { PropertyValues, TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { HomeAssistant, RemoteCard as RemoteCardConfig } from '../../types/cards.js';
import {
    OTHER_AREA,
    areaOfPlayer,
    buildRoomOptions,
    entityName,
    getPlayersInRoom,
    getRemoteKeyMap,
    mediaProgress,
    nowPlaying,
    readLastPlayer,
    resolveCompanionRemote,
    supportsBrowseMedia,
    writeLastPlayer,
} from './remoteControls.js';
import type { PickerOption, RemoteKeyMap } from './remoteControls.js';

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
        _room: { state: true },
        _player: { state: true },
    };

    declare hass: HomeAssistant;
    private declare _config: RemoteCardConfig;
    private declare _room: string;
    private declare _player: string;

    /** True once we've attempted the one-time localStorage restore. */
    private _restored = false;

    /**
     * Derived picker options, recomputed in `willUpdate` (not render). Cached so
     * the change handlers can resolve a selection by index — `ha-select` versions
     * differ in whether they expose the value via `ev.detail.value`, the select's
     * `.value`, or only `ev.detail.index`, so we fall back through all three.
     */
    private _rooms: PickerOption[] = [];
    private _players: PickerOption[] = [];

    /** Ticks the progress bar forward while media is playing. */
    private _progressTimer?: ReturnType<typeof setInterval>;

    constructor() {
        super();
        this._room = '';
        this._player = '';
    }

    disconnectedCallback(): void {
        super.disconnectedCallback();
        this._stopProgressTimer();
    }

    /**
     * Run a 1s timer only while the selected player is playing timed media, so
     * the progress bar advances between state pushes. Started/stopped from
     * `updated` based on the current state.
     */
    private _syncProgressTimer(): void {
        const state = this._player ? this.hass?.states?.[this._player] : undefined;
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

    /** Lovelace calls this with the card config. The remote card takes none. */
    setConfig(config: RemoteCardConfig): void {
        this._config = config ?? { type: 'custom:ll-remote-card' };
    }

    static getStubConfig(): RemoteCardConfig {
        return { type: 'custom:ll-remote-card' };
    }

    /**
     * Runs before render (so it can mutate reactive state and keep render pure):
     *  1. one-time restore of the remembered player, validated against
     *     `hass.states` — a stale id (player removed) falls back to the empty
     *     picker;
     *  2. recompute the cached room/player option lists when hass or the chosen
     *     room changes.
     */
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

    /**
     * Gate the hot `hass` path. Re-render on config/selection changes; on a hass
     * tick only when the selected player or its companion remote changed
     * reference (§4.3). Before restore, or with no player chosen, the picker may
     * need to reflect newly-available players, so we allow the render.
     */
    protected shouldUpdate(changed: PropertyValues): boolean {
        if (changed.has('_config') || changed.has('_room') || changed.has('_player')) return true;
        if (changed.has('hass')) {
            const old = changed.get('hass') as HomeAssistant | undefined;
            if (!old || !this._restored || !this._player) return true;
            const watched = [this._player, resolveCompanionRemote(this.hass, this._player)].filter((id): id is string =>
                Boolean(id)
            );
            return watched.some((id) => old.states?.[id] !== this.hass.states?.[id]);
        }
        return true;
    }

    protected render() {
        if (!this.hass) return nothing;

        const rooms = this._rooms;
        const players = this._players;
        const state = this._player ? this.hass.states?.[this._player] : undefined;

        return html`
            <ha-card>
                <div class="pickers">
                    <ha-select
                        class="picker"
                        label="Room"
                        naturalMenuWidth
                        fixedMenuPosition
                        .value=${this._room}
                        @selected=${this._onRoomSelected}
                        @closed=${stopBubble}
                    >
                        ${repeat(
                            rooms,
                            (r) => r.id,
                            (r) =>
                                html`<ha-list-item
                                    .value=${r.id}
                                    @click=${() => this._pick(() => this._selectRoom(r.id))}
                                    >${r.name}</ha-list-item
                                >`
                        )}
                    </ha-select>
                    <ha-select
                        class="picker"
                        label="Device"
                        naturalMenuWidth
                        fixedMenuPosition
                        .value=${this._player}
                        ?disabled=${!this._room}
                        @selected=${this._onPlayerSelected}
                        @closed=${stopBubble}
                    >
                        ${repeat(
                            players,
                            (p) => p.id,
                            (p) =>
                                html`<ha-list-item
                                    .value=${p.id}
                                    @click=${() => this._pick(() => this._selectPlayer(p.id))}
                                    >${p.name}</ha-list-item
                                >`
                        )}
                    </ha-select>
                </div>
                ${state ? this._renderPad(state) : this._renderEmpty()}
            </ha-card>
        `;
    }

    private _renderEmpty() {
        return html`<div class="empty">Pick a room and a device to start controlling it.</div>`;
    }

    private _renderPad(state: { state: string; attributes: Record<string, unknown> }) {
        const isPlaying = state.state === 'playing';
        const isOff = state.state === 'off' || state.state === 'standby' || state.state === 'unavailable';
        // The real mute flag drives the toggle; the icon also reads as muted when
        // the volume is at 0, since that is silent in practice.
        const mutedFlag = Boolean(state.attributes.is_volume_muted);
        const showMuted = mutedFlag || state.attributes.volume_level === 0;
        const sources = (state.attributes.source_list as string[] | undefined) ?? [];
        const currentSource = (state.attributes.source as string | undefined) ?? '';
        const companion = resolveCompanionRemote(this.hass, this._player);
        // Only show the d-pad when we have a defined key map for the companion
        // remote's integration; otherwise its commands would be rejected.
        const keyMap = companion ? getRemoteKeyMap(this.hass, companion) : null;

        return html`
            <div class="topline">
                ${this._iconButton('mdi:power', 'Power', () => this._media('toggle'), {
                    active: !isOff,
                })}
                <span class="name" title=${entityName(this.hass, this._player)}>
                    ${entityName(this.hass, this._player)}
                </span>
                ${supportsBrowseMedia(state)
                    ? this._iconButton('mdi:play-box-multiple', 'Browse media', () => this._fireMoreInfo(this._player))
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

            ${sources.length > 0
                ? html`
                      <ha-select
                          class="source"
                          label="Source"
                          naturalMenuWidth
                          fixedMenuPosition
                          .value=${currentSource}
                          @selected=${this._onSourceSelected}
                          @closed=${stopBubble}
                      >
                          ${repeat(
                              sources,
                              (s) => s,
                              (s) =>
                                  html`<ha-list-item .value=${s} @click=${() => this._pick(() => this._selectSource(s))}
                                      >${s}</ha-list-item
                                  >`
                          )}
                      </ha-select>
                  `
                : keyMap?.input
                ? html`<button
                      class="textbtn"
                      type="button"
                      @click=${() => this._command(keyMap.input)}
                      title="Open the TV's input selector"
                  >
                      <ha-icon .icon=${'mdi:video-input-hdmi'}></ha-icon><span>Inputs</span>
                  </button>`
                : nothing}
            ${keyMap ? this._renderDpad(keyMap) : nothing}
        `;
    }

    /**
     * Now-playing header: cover art + title/subtitle + a progress bar — mirroring
     * the built-in media-control card so the remote shows what's playing. Renders
     * nothing when there is no media (no art and no title).
     */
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

    /** A focusable, keyboard-operable icon button. */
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

    /**
     * Resolve the chosen value from an `ha-select` `selected` event for builds
     * that surface it directly (`ev.detail.value` or the element's `.value`). The
     * mwc-era select exposes neither here — that path is covered by the per-item
     * `@click` (see `_pick`), so we deliberately do NOT index-map here: doing so
     * would mutate state synchronously on mwc and prevent the menu from closing.
     */
    private _selectValue(ev: Event): string {
        const detail = (ev as CustomEvent).detail as { value?: unknown } | undefined;
        if (typeof detail?.value === 'string' && detail.value) return detail.value;
        const target = ev.target as { value?: unknown } | null;
        return typeof target?.value === 'string' ? target.value : '';
    }

    /**
     * Run a selection one tick later. Selecting from an `ha-select` menu mutates
     * our reactive state, which re-renders the select's light-DOM children; doing
     * that synchronously inside the item's click interrupts mwc-select's own
     * close cycle and leaves the menu open. Deferring lets the menu finish
     * closing before we re-render.
     */
    private _pick(fn: () => void): void {
        window.setTimeout(fn, 0);
    }

    // Direct setters are the reliable selection path: each `ha-list-item` calls
    // these from its own `@click` (via `_pick`) with the value in closure, so we
    // never depend on how a given `ha-select` version surfaces the selection. The
    // select-level `selected` handlers feed the same idempotent setters for the
    // builds that do expose a value.

    private _selectRoom(id: string): void {
        if (!id || id === this._room) return;
        this._room = id;
        this._player = '';
    }

    private _selectPlayer(id: string): void {
        if (!id || id === this._player) return;
        this._player = id;
        writeLastPlayer(id);
    }

    private _selectSource(source: string): void {
        if (!source) return;
        const current = this.hass.states?.[this._player]?.attributes?.source;
        if (source === current) return;
        this._media('select_source', { source });
    }

    private _onRoomSelected = (ev: Event): void => {
        this._selectRoom(this._selectValue(ev));
    };

    private _onPlayerSelected = (ev: Event): void => {
        this._selectPlayer(this._selectValue(ev));
    };

    private _onSourceSelected = (ev: Event): void => {
        this._selectSource(this._selectValue(ev));
    };

    // --- service calls -----------------------------------------------------

    /** Call a `media_player.*` service against the selected player. */
    private _media(service: string, data: Record<string, unknown> = {}): void {
        if (!this._player) return;
        this.hass.callService?.('media_player', service, { entity_id: this._player, ...data });
    }

    /** Send a platform-specific key via the companion remote's `remote.send_command`. */
    private _command(command: string | undefined): void {
        if (!command) return;
        const companion = resolveCompanionRemote(this.hass, this._player);
        if (!companion) return;
        this.hass.callService?.('remote', 'send_command', { entity_id: companion, command });
    }

    /**
     * Open the player's more-info dialog — HA's media browser and the full
     * source/controls live there. HA convention: a composed, bubbling
     * `hass-more-info` event with the entity id.
     */
    private _fireMoreInfo(entityId: string): void {
        this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
    }

    static styles = css`
        :host {
            display: block;
        }
        ha-card {
            /* A remote is a tall, narrow control — constrain and center it in the
               wide subview rather than stretching across the full width. */
            max-width: 420px;
            margin: 0 auto;
            padding: 16px;
            display: flex;
            flex-direction: column;
            gap: 16px;
        }
        .pickers {
            display: flex;
            gap: 12px;
            flex-wrap: wrap;
        }
        .picker {
            flex: 1 1 160px;
            min-width: 0;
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
        /* Balances the topline (power left, name centred, browse right) when the
           player does not support browsing and the browse button is absent. */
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
        .textbtn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            align-self: center;
            padding: 8px 16px;
            border: none;
            border-radius: 20px;
            cursor: pointer;
            font: inherit;
            color: var(--primary-text-color, #212121);
            background: var(--secondary-background-color, #e0e0e0);
            outline: none;
        }
        .textbtn:hover {
            background: var(--divider-color, #bdbdbd);
        }
        .textbtn:focus-visible {
            box-shadow: 0 0 0 2px var(--primary-color, #03a9f4);
        }
        .textbtn ha-icon {
            --mdc-icon-size: 20px;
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

/** Keep mwc-select's bubbling `closed` event from escaping the card. */
function stopBubble(ev: Event): void {
    ev.stopPropagation();
}

if (!customElements.get('ll-remote-card')) {
    customElements.define('ll-remote-card', RemoteCard as unknown as CustomElementConstructor);
}
