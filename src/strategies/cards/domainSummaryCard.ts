/**
 * `ll-domain-summary-card` — our own LitElement summary card.
 *
 * Replaces HA's internal `home-summary` card type (which is not public API).
 * Renders a domain's aggregate state (icon + bold label + subtitle) and
 * navigates to one of our own subviews on tap. The aggregate string is computed
 * from `hass.states` at render time by the pure `computeDomainSummary` helper.
 *
 * No experimental decorators (see docs/UI_and_Lit_Standards.md §1.1): reactive
 * members are declared via the static `properties` getter and `declare`d fields.
 * Registration is guarded (§2). Styling consumes HA theme tokens only (§3).
 */

import { LitElement, html, css, nothing } from 'lit';
import type { PropertyValues } from 'lit';
import type { DomainSummaryCard as DomainSummaryCardConfig, HomeAssistant } from '../../types/cards.js';
import { computeDomainSummary, domainHasActivity, summaryDomains } from './domainSummary.js';
import { weatherSummaryText } from '../builders/home/weatherCard.js';

export class DomainSummaryCard extends LitElement {
    static properties = {
        hass: { attribute: false },
        _config: { state: true },
    };

    // `declare` so TS emits no class field that would shadow Lit's reactive
    // accessor (see UI_and_Lit_Standards §1.1 / §4.1).
    declare hass: HomeAssistant;
    declare private _config: DomainSummaryCardConfig;

    /** Lovelace calls this with the card config; validate and store it. */
    setConfig(config: DomainSummaryCardConfig): void {
        if (!config || !config.domain) {
            throw new Error('ll-domain-summary-card: "domain" is required');
        }
        this._config = config;
    }

    /** Stub config used by the card picker / preview. */
    static getStubConfig(): Partial<DomainSummaryCardConfig> {
        return { domain: 'light', label: 'Lights', icon: 'mdi:lightbulb-group' };
    }

    /**
     * Gate re-renders to ticks where an entity this card actually summarizes
     * changed. HA swaps a state's object reference only when that entity changes,
     * so reference inequality is a correct and cheap test (§4.3).
     */
    protected shouldUpdate(changed: PropertyValues): boolean {
        if (changed.has('_config')) return true;
        if (changed.has('hass')) {
            const old = changed.get('hass') as HomeAssistant | undefined;
            if (!old || !this._config) return true;
            const domains = new Set(summaryDomains(this._config.domain));
            const oldStates = old.states ?? {};
            const newStates = this.hass.states ?? {};
            const ids = new Set([...Object.keys(oldStates), ...Object.keys(newStates)]);
            for (const id of ids) {
                if (!domains.has(id.split('.')[0])) continue;
                if (oldStates[id] !== newStates[id]) return true;
            }
            return false;
        }
        return true;
    }

    protected render() {
        if (!this._config || !this.hass) return nothing;

        const { domain, entity, label, icon, color } = this._config;

        // A static `subtitle` (Remote entry card) wins over any computed text.
        // Otherwise — entity mode (Weather): subtitle comes from the single
        // entity and there is no domain "activity" coloring. Domain mode:
        // aggregate + accent color while active (e.g. a light is on); otherwise
        // the default state color.
        const subtitle = this._config.subtitle
            ? this._config.subtitle
            : entity
              ? weatherSummaryText(this.hass, entity)
              : computeDomainSummary(domain, this.hass);
        const active = entity ? false : domainHasActivity(domain, this.hass);
        const tileColor = active && color ? color : undefined;
        const cardStyle = tileColor ? `--tile-color: ${tileColor}` : '';

        return html`
            <ha-card
                style=${cardStyle}
                class=${active ? 'active' : ''}
                @click=${this._handleTap}
            >
                <div class="content">
                    ${icon
                        ? html`<div class="icon-circle">
                                <div class="icon-bg"></div>
                                <ha-icon .icon=${icon}></ha-icon>
                            </div>`
                        : nothing}
                    <div class="info">
                        <span class="primary">${label ?? domain}</span>
                        <span class="secondary">${subtitle}</span>
                    </div>
                </div>
            </ha-card>
        `;
    }

    /**
     * Resolve the tap behaviour. `tap_action` (more-info / navigate / url) wins;
     * otherwise a `navigation_path` navigates (domain summary cards); otherwise,
     * for an entity card (Weather), the default is the entity's more-info.
     */
    private _handleTap = (): void => {
        const action = this._config?.tap_action;
        if (action) {
            switch (action.action) {
                case 'none':
                    return;
                case 'url':
                    if (action.url) window.open(action.url);
                    return;
                case 'navigate':
                    if (action.navigation_path) this._navigateTo(action.navigation_path);
                    return;
                case 'more-info':
                    if (this._config?.entity) this._fireMoreInfo(this._config.entity);
                    return;
            }
        }
        if (this._config?.navigation_path) {
            this._navigateTo(this._config.navigation_path);
        } else if (this._config?.entity) {
            this._fireMoreInfo(this._config.entity);
        }
    };

    /** HA navigation convention: push history then fire `location-changed`. */
    private _navigateTo(path: string): void {
        history.pushState(null, '', path);
        this.dispatchEvent(
            new CustomEvent('location-changed', {
                bubbles: true,
                composed: true,
                detail: { replace: false },
            })
        );
    }

    /** HA convention: open the entity's more-info dialog. */
    private _fireMoreInfo(entityId: string): void {
        this.dispatchEvent(
            new CustomEvent('hass-more-info', {
                bubbles: true,
                composed: true,
                detail: { entityId },
            })
        );
    }

    static styles = css`
        :host {
            --tile-color: var(--state-inactive-color);
        }
        ha-card {
            cursor: pointer;
            height: 100%;
        }
        ha-card.active {
            --tile-color: var(--state-icon-color);
        }
        .content {
            display: flex;
            flex-direction: row;
            align-items: center;
            padding: 0 10px;
            min-height: var(--row-height, 56px);
            gap: 10px;
            box-sizing: border-box;
        }
        .icon-circle {
            flex: 0 0 auto;
            position: relative;
            width: 36px;
            height: 36px;
            border-radius: var(--ha-border-radius-pill, 9999px);
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .icon-bg {
            position: absolute;
            inset: 0;
            border-radius: inherit;
            background-color: var(--tile-color);
            opacity: 0.2;
            transition: background-color 180ms ease-in-out;
        }
        ha-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            color: var(--tile-color);
            --mdc-icon-size: 24px;
            transition: color 180ms ease-in-out;
            position: relative;
            z-index: 1;
        }
        .info {
            display: flex;
            flex-direction: column;
            min-width: 0;
        }
        .primary {
            font-weight: 500;
            color: var(--primary-text-color, #212121);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .secondary {
            font-size: var(--ha-font-size-s, 0.75rem);
            color: var(--secondary-text-color, #727272);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
    `;
}

if (!customElements.get('ll-domain-summary-card')) {
    customElements.define('ll-domain-summary-card', DomainSummaryCard as unknown as CustomElementConstructor);
}
