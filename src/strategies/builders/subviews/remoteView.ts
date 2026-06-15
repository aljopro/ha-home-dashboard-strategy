/**
 * Pure builder for the Remote subview.
 *
 * Unlike the other domain subviews (which list every entity), the Remote view is
 * a single interactive card: `custom:ll-remote-card` handles the room→player
 * picker, persistence, and button pad. This builder just wraps that one card in
 * a subview shell — see remoteCard.ts for the behavior. No side effects.
 */

import type { RemoteCard, SectionsView } from '../../../types/cards.js';

/** Build the Remote subview: one full-width `ll-remote-card`. */
export function buildRemoteView(): SectionsView {
    const card: RemoteCard = { type: 'custom:ll-remote-card' };

    return {
        title: 'Remote',
        path: 'remote',
        subview: true,
        icon: 'mdi:remote',
        type: 'sections',
        max_columns: 2,
        sections: [
            {
                type: 'grid',
                column_span: 1,
                cards: [card],
            },
        ],
    };
}
