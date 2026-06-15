/**
 * Shape test for the pure buildRemoteView builder: a Remote subview holding a
 * single custom:ll-remote-card.
 */

import { describe, it, expect } from 'vitest';
import { buildRemoteView } from './remoteView.js';

describe('buildRemoteView', () => {
    it('returns a remote subview with one ll-remote-card', () => {
        const view = buildRemoteView();
        expect(view).toMatchObject({
            type: 'sections',
            path: 'remote',
            subview: true,
            icon: 'mdi:remote',
            max_columns: 2,
        });
        expect(view.sections).toHaveLength(1);
        expect(view.sections?.[0]).toMatchObject({
            type: 'grid',
            column_span: 1,
        });
        expect(view.sections?.[0].cards).toEqual([{ type: 'custom:ll-remote-card' }]);
    });
});
