/**
 * `custom:home-remote` view strategy → element `ll-strategy-view-home-remote`.
 *
 * Generates the Remote subview containing a single `custom:ll-remote-view`
 * card. The strategy's `remote` config (extra_cards_for_media_player etc.) is
 * passed through verbatim so the view element can inject player-specific cards.
 * Also side-effect imports the card elements so their custom element tags are
 * registered wherever this view is reachable.
 */

import type { DashboardStrategyConfig } from '../../types/cards.js';
import { buildRemoteView } from '../builders/subviews/remoteView.js';
import { registerViewStrategy } from './registerViewStrategy.js';

// Side-effect imports: register ll-remote-view, ll-remote-card, ll-remote-picker-card.
import '../cards/remoteView.js';

registerViewStrategy('home-remote', async (config: DashboardStrategyConfig) =>
    buildRemoteView(config.remote ?? {})
);
