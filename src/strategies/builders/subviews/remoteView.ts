/**
 * Pure builder for the Remote subview.
 *
 * Returns a sections view containing a single `custom:ll-remote-view` card.
 * The view element owns the picker + remote card + any extra cards for the
 * active player — this builder just wraps it in the subview shell and threads
 * the strategy's `remote` config through as card config. No side effects.
 */

import type { RemoteViewConfig, SectionsView } from '../../../types/cards.js';

/** Build the Remote subview shell, passing `remoteConfig` into `ll-remote-view`. */
export function buildRemoteView(remoteConfig: RemoteViewConfig = {}): SectionsView {
    return {
        title: 'Remote',
        path: 'remote',
        subview: true,
        icon: 'mdi:remote',
        type: 'sections',
        max_columns: 1,
        sections: [
            {
                type: 'grid',
                column_span: 1,
                cards: [
                    {
                        type: 'custom:ll-remote-view' as const,
                        ...remoteConfig,
                    },
                ],
            },
        ],
    };
}
