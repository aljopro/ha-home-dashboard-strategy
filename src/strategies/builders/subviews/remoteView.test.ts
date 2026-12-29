/**
 * Shape test for the pure buildRemoteView builder.
 */

import { describe, it, expect } from 'vitest';
import { buildRemoteView } from './remoteView.js';

describe('buildRemoteView', () => {
    it('returns a remote subview with one ll-remote-view card', () => {
        const view = buildRemoteView();
        expect(view).toMatchObject({
            type: 'sections',
            path: 'remote',
            subview: true,
            icon: 'mdi:remote',
            max_columns: 1,
        });
        expect(view.sections).toHaveLength(1);
        expect(view.sections?.[0]).toMatchObject({ type: 'grid', column_span: 1 });
        expect(view.sections?.[0].cards[0]).toMatchObject({ type: 'custom:ll-remote-view' });
    });

    it('passes remoteConfig into the ll-remote-view card', () => {
        const config = {
            extra_cards_for_media_player: {
                'media_player.tv': { cards: [{ type: 'tile', entity: 'select.hdmi' }] },
            },
        };
        const view = buildRemoteView(config);
        expect(view.sections?.[0].cards[0]).toMatchObject({
            type: 'custom:ll-remote-view',
            extra_cards_for_media_player: config.extra_cards_for_media_player,
        });
    });

    it('produces an empty ll-remote-view card when no config is supplied', () => {
        const view = buildRemoteView();
        const card = view.sections?.[0].cards[0];
        expect(card).toMatchObject({ type: 'custom:ll-remote-view' });
        expect(card).not.toHaveProperty('extra_cards_for_media_player');
    });
});
