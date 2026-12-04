// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { ContextMenuHandler } from '../src/ui/components/NodeList/handlers/ContextMenuHandler';
import { ActionRunner } from '../src/interaction/ActionRunner';
import { VFSStore } from '../src/services/VFSStore';
import { makeVFSNodeUI } from './helpers/fixtures';

it('does not let menus restore forbidden default mutations or bulk writes', async () => {
    const store = new VFSStore();
    const node = makeVFSNodeUI(); node.metadata.custom._readOnly = true;
    store.dispatch({ type: 'ITEM_SELECTION_UPDATE', payload: { ids: [node.id], mode: 'replace' } });
    const called = vi.fn();
    const menu = new ContextMenuHandler(store, { execute: called }, {
        items: () => [{ id: 'delete', label: 'Delete' }],
        bulkItems: () => [{ id: 'bulk-delete', label: 'Delete' }],
    }, { findItemById: () => node, showTagEditor: vi.fn() });
    expect(menu.allows('delete', node)).toBe(false);
    expect(menu.allows('bulk-delete')).toBe(false);
    await menu.run('delete', node); await menu.run('bulk-delete');
    expect(called).not.toHaveBeenCalled();
});

it('rechecks the latest node before a queued menu action runs', async () => {
    const store = new VFSStore();
    const original = makeVFSNodeUI(); let current = original;
    const called = vi.fn();
    const runner = new ActionRunner(vi.fn());
    const menu = new ContextMenuHandler(store, { execute: called }, {
        items: () => [{ id: 'delete', label: 'Delete' }],
    }, { findItemById: () => current, showTagEditor: vi.fn() }, 'File', true, runner);
    const pending = menu.run('delete', original);
    current = { ...original, metadata: { ...original.metadata, custom: { _readOnly: true } } };
    await pending;
    expect(called).not.toHaveBeenCalled(); runner.destroy();
});

it('delegates explicitly supplied lifecycle actions for read-only projections to the host', async () => {
    const store = new VFSStore();
    const node = makeVFSNodeUI({ kind: 'group', type: 'directory' }); node.metadata.custom._readOnly = true;
    const remove = vi.fn(async () => {}), commands = vi.fn();
    const runner = new ActionRunner(vi.fn());
    const menu = new ContextMenuHandler(store, { execute: commands }, {
        items: () => [{ id: 'delete', label: 'Delete', onClick: remove }],
    }, { findItemById: () => node, showTagEditor: vi.fn() }, 'File', true, runner);
    await menu.run('delete', node);
    expect(remove).toHaveBeenCalledWith(node);
    expect(commands).not.toHaveBeenCalled(); runner.destroy();
});

it('rechecks an unloaded resource and declines a deleted or newly read-only target', async () => {
    const node = makeVFSNodeUI(), calls = vi.fn(); let current: typeof node | null = node;
    const runner = new ActionRunner(vi.fn());
    const menu = new ContextMenuHandler(new VFSStore(), {execute: calls}, {items: () => [{id: 'delete', label: 'Delete'}]},
        {findItemById: () => null, readItem: async () => current, showTagEditor: vi.fn()}, 'File', true, runner);
    try {
        const queued = menu.run('delete', node);
        current = {...node, metadata: {...node.metadata, custom: {_readOnly: true}}}; await queued;
        expect(calls).not.toHaveBeenCalled();
        current = null; await menu.run('delete', node); expect(calls).not.toHaveBeenCalled();
    } finally {runner.destroy();}
});

it('dismisses an open context menu on outside pointer press and Escape', () => {
    const node = makeVFSNodeUI();
    const menu = new ContextMenuHandler(new VFSStore(), {execute: vi.fn()}, {
        items: () => [{id: 'inspect', label: 'Inspect', onClick: vi.fn()}],
    }, {findItemById: () => node, showTagEditor: vi.fn()});
    const row = document.createElement('div'); row.dataset.itemId = node.id;
    const open = () => menu.show(new MouseEvent('contextmenu'), row, true, node);
    const visible = () => document.querySelector('.vfs-context-menu');
    try {
        open();
        visible()!.dispatchEvent(new Event('pointerdown', {bubbles: true}));
        expect(visible()).not.toBeNull();
        document.body.dispatchEvent(new Event('pointerdown', {bubbles: true}));
        expect(visible()).toBeNull();
        open();
        document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
        expect(visible()).toBeNull();
    } finally {menu.hide();}
});
