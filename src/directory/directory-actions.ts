import type { BrowserAction } from '../browser/actions';
import type { BrowserNode } from '../contracts/source';
import type { DirectoryEntry, ResolvedDirectoryListOptions } from './directory-list';
import type { DirectoryBulkAction } from './directory-selection';

function resource(entry: DirectoryEntry, parentId: string): BrowserNode {
    return {id: entry.id, parentId, label: entry.name,
        kind: entry.type === 'directory' ? 'directory' : 'file', actionCapabilities: entry.actionCapabilities,
        description: entry.description, icon: entry.icon,
        modifiedAt: entry.modified === undefined ? undefined : new Date(entry.modified).getTime()};
}

/** Evaluate and execute the same action against the latest displayed directory snapshot. */
export function directorySelectionActions(options: ResolvedDirectoryListOptions, signal: AbortSignal): DirectoryBulkAction[] {
    let indexed: DirectoryEntry[] | undefined;
    let byId = new Map<string, DirectoryEntry>();
    const context = (ids: string[]) => {
        if (indexed !== options.entries) {
            indexed = options.entries;
            byId = new Map(indexed.map(entry => [entry.id, entry]));
        }
        const selection = ids.flatMap(id => {
            const entry = byId.get(id);
            return entry && !entry.disabled ? [resource(entry, options.path)] : [];
        });
        return {target: null, parent: {id: options.path, parentId: null, label: options.title, kind: 'directory' as const}, selection};
    };
    const enabled = (action: BrowserAction, ids: string[], state = context(ids)) => {
        if (signal.aborted || !ids.length || state.selection.length !== ids.length) return false;
        const availability = action.state?.(state);
        return !availability || availability.visible && availability.enabled;
    };
    return (options.selectionActions ?? []).filter(action => action.placements.includes('selection')).map(action => ({
        id: action.id, label: action.label, icon: action.iconHTML, refreshAfterRun: false,
        visible: ids => action.state?.(context(ids)).visible ?? true,
        allows: ids => enabled(action, ids),
        run: async ids => {
            const state = context(ids);
            if (enabled(action, ids, state)) await action.run(state, signal);
        },
    }));
}
