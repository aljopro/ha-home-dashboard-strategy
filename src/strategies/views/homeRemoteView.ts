/**
 * `custom:home-remote` view strategy → element `ll-strategy-view-home-remote`.
 *
 * Generates the Remote subview, a single `custom:ll-remote-card`. Delegates to
 * the pure buildRemoteView builder; also side-effect imports the card element so
 * the `custom:ll-remote-card` tag is registered wherever this view is reachable.
 */

import { buildRemoteView } from '../builders/subviews/remoteView.js';
import { registerViewStrategy } from './registerViewStrategy.js';

// Side-effect import: registers the ll-remote-card custom element.
import '../cards/remoteCard.js';

registerViewStrategy('home-remote', async () => buildRemoteView());
