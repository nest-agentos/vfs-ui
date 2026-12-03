// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createVFSBrowser, createVFSNavigation, createVFSUI, fromVFS, type ActionContext, type BrowserAction, type BrowserNode, type BrowserSource } from '../src';
import { createVFS, MemoryBackend } from '@nestos/vfs-core';
import { ActionRunner } from '../src/interaction/ActionRunner';
import { CommandBus } from '../src/interaction/CommandBus';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function container(): HTMLElement { const node = document.createElement('div'); document.body.append(node); return node; }
const entries: BrowserNode[] = [
  { id: 'drawer', parentId: null, kind: 'group', label: 'Drawer', presentation: 'drawer' },
  { id: 'resource:one', parentId: 'drawer', kind: 'file', label: 'One', resource: { viewId: 'private', path: '/real/one' }, tags: ['example'], modifiedAt: 1000, expandable: false },
];
it('supports explicit touch selection from zero items, batch actions, cancel and normal activation', async () => {
  const root = container(), activate = vi.fn(), remove = vi.fn(async () => {});
  const nodes: BrowserNode[] = ['one', 'two'].map(id => ({id, parentId: null, kind: 'file', label: id}));
  const browser = createVFSBrowser({container: root, source: source(nodes), onActivate: activate,
    actions: [{id: 'bulk-delete', label: 'Delete', placements: ['selection'],
      state: ({selection}) => ({visible: true, enabled: selection.length > 0}), run: remove}]});
  cleanups.push(() => browser.destroy()); await browser.start();
  expect(root.querySelector('[data-action="delete-init"]')).toBeNull();
  browser.setSelectionMode(true);
  expect(root.querySelectorAll('input[data-action="toggle-selection"]')).toHaveLength(2);
  expect(root.querySelector<HTMLButtonElement>('.vfs-node-list__footer [data-action="bulk-delete"]')!.hidden).toBe(true);
  root.querySelector<HTMLElement>('[data-item-id="one"]')!.click();
  root.querySelector<HTMLElement>('[data-item-id="two"]')!.click();
  expect(browser.getSelection().map(node => node.id)).toEqual(['one', 'two']); expect(activate).not.toHaveBeenCalled();
  root.querySelector<HTMLButtonElement>('.vfs-node-list__footer [data-action="bulk-delete"]')!.click();
  await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce());
  expect(remove.mock.calls[0][0].selection.map((node: BrowserNode) => node.id)).toEqual(['one', 'two']);
  root.querySelector<HTMLButtonElement>('[data-action="deselect-all"]')!.click();
  expect(browser.getSelectionMode()).toBe(false); expect(browser.getSelection()).toEqual([]);
  root.querySelector<HTMLElement>('[data-item-id="one"]')!.click(); expect(activate).toHaveBeenCalledOnce();
});
function source(nodes = entries): BrowserSource {
  return { get: async id => nodes.find(node => node.id === id), children: async parent => nodes.filter(node => node.parentId === parent), subscribe: () => () => {} };
}
it('refreshes projected navigation without losing expansion, stable selection, or the host current row', async () => {
  const root = container(), open = vi.fn();
  const child: BrowserNode = {...entries[1]!, display: {current: true, rowStatus: {kind: 'running', tooltip: 'In progress'},
    subtitleDetails: [{label: 'Created', text: 'Today', title: 'Today', icon: '', dateTime: '2026-12-03'}]}};
  const flat: BrowserNode = {id: 'other', parentId: null, kind: 'file', label: 'Other'};
  const navigation = createVFSNavigation({container: root, items: [entries[0]!, child, flat], onActivate: open});
  cleanups.push(() => navigation.destroy());
  await navigation.start();
  await navigation.reveal(child.id);
  open.mockClear();
  navigation.select([child.id, flat.id]);
  await navigation.setItems([entries[0]!, {...child, label: 'Updated'}]);
  expect(navigation.getSnapshot().expandedIds).toContain('drawer');
  expect(navigation.getSnapshot().selectedIds).toEqual([child.id]);
  expect(root.querySelector('.vfs-node-item__content.is-active')?.textContent).toContain('Updated');
  expect(root.querySelector('[data-state="running"]')?.getAttribute('aria-label')).toBe('In progress');
  expect(root.querySelector('time')?.dateTime).toBe('2026-12-03');
  expect(open).not.toHaveBeenCalled();
  await expect(navigation.setItems([child, child])).rejects.toThrow('Duplicate navigation item ID');
  expect(root.textContent).toContain('Updated');
});

it('shows window management only with a host callback and releases count subscriptions', async () => {
  const root = container(), open = vi.fn(); let changed = () => {}, count = 2;
  const unsubscribe = vi.fn();
  const browser = createVFSBrowser({container: root, source: source(), windowManagement: {
    open, count: () => count, subscribe: listener => {changed = listener; return unsubscribe;},
  }});
  cleanups.push(() => browser.destroy()); await browser.start();
  const button = root.querySelector<HTMLButtonElement>('.vfs-window-management')!;
  expect(button.getAttribute('aria-label')).toBe('窗口列表 (2)'); expect(button.querySelector('svg')).not.toBeNull();
  button.click(); expect(open).toHaveBeenCalledWith(button);
  count = 4; changed(); expect(button.getAttribute('aria-label')).toBe('窗口列表 (4)');
  await browser.refresh(); expect(root.querySelector('.vfs-window-management')).toBe(button);
  browser.destroy(); expect(unsubscribe).toHaveBeenCalledOnce();
  const plain = createVFSBrowser({container: container(), source: source()}); cleanups.push(() => plain.destroy());
  await plain.start(); expect(document.querySelector('.vfs-window-management')).toBeNull();
});
it('navigates opaque display IDs and passes canonical resources to the host', async () => {
  const open = vi.fn(), root = container(), browser = createVFSBrowser({ container: root, source: source(), onActivate: open });
  cleanups.push(() => browser.destroy()); await browser.start(); await browser.reveal('resource:one');
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'resource:one', resource: { viewId: 'private', path: '/real/one' }, tags: ['example'], modifiedAt: 1000, expandable: false }));
  expect(root.textContent).toContain('One');
  root.querySelector<HTMLButtonElement>('[data-item-id="drawer"] [data-action="item-menu"]')!.click();
  expect(document.querySelector('.vfs-context-menu')).toBeNull();
  expect(root.querySelector('[data-action="create-file"]')).toBeNull();
});
it('uses one async action in the toolbar and menu and honors its disabled state', async () => {
  const root = container(), run = vi.fn(async (_context: ActionContext) => {}), action: BrowserAction = {
    id: 'archive', label: 'Archive', placements: ['toolbar', 'menu'],
    state: context => ({ visible: true, enabled: context.selection.length > 0 }), run,
  };
  const browser = createVFSBrowser({ container: root, source: source(), actions: [action] });
  cleanups.push(() => browser.destroy()); await browser.start();
  expect(root.querySelector<HTMLButtonElement>('[data-action="archive"]')!.disabled).toBe(true);
  await browser.reveal('resource:one'); root.querySelector<HTMLButtonElement>('[data-action="archive"]')!.click();
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-action="archive"]')!.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('[data-item-id="resource:one"] [data-action="item-menu"]')!.click();
  document.querySelector<HTMLButtonElement>('.vfs-context-menu [data-action="archive"]')!.click();
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  expect(run.mock.calls[0][0].selection[0].resource?.path).toBe('/real/one');
});
it('does not let the bulk footer bypass the host menu policy', async () => {
  const { manager } = await createVFS({ rootBackend: new MemoryBackend() }); cleanups.push(() => manager.dispose());
  const fs = await manager.openFileSystem('/'); await fs.driver.createFile({ name: 'safe.md', content: 'Keep' });
  await fs.driver.createFile({ name: 'another.md', content: 'Keep' });
  const root = container(), ui = createVFSUI({ sessionListContainer: root, persistence: false, contextMenu: { bulkItems: () => [] } }, fs);
  cleanups.push(() => ui.destroy()); await ui.start(); ui.setSelection(['/safe.md', '/another.md']);
  expect(root.querySelector<HTMLButtonElement>('.vfs-node-list__footer [data-action="bulk-delete"]')?.hidden).toBe(true);
  root.querySelector<HTMLButtonElement>('.vfs-node-list__footer [data-action="bulk-delete"]')?.click();
  expect(await fs.driver.exists('/safe.md')).toBe(true);
  const snapshot = ui.getSnapshot(); expect(Object.isFrozen(snapshot.selectedIds)).toBe(true);
});
it('keeps a VFS adapter inside its configured root', async () => {
  const { manager } = await createVFS({ rootBackend: new MemoryBackend() }); cleanups.push(() => manager.dispose());
  const fs = await manager.openFileSystem('/'); await fs.driver.createDirectory({ name: 'visible' });
  await fs.driver.createFile({ name: 'inside.md', parentPath: '/visible', content: '' });
  await fs.driver.createFile({ name: 'outside.md', content: '' });
  const data = fromVFS(fs, { root: '/visible' });
  expect((await data.children(null)).map(item => item.parentId)).toEqual([null]);
  expect(await data.get('/outside.md')).toBeUndefined(); expect(await data.children('/')).toEqual([]);
});
it('awaits command failures and prevents duplicate in-flight actions', async () => {
  const error = new Error('failed'), bus = new CommandBus(); vi.spyOn(console, 'error').mockImplementation(() => {});
  bus.on('file:delete', async () => { throw error; });
  await expect(bus.execute('file:delete', { itemIds: ['one'] })).rejects.toBe(error);
  let finish!: () => void; const run = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const runner = new ActionRunner(vi.fn()); cleanups.push(() => runner.destroy());
  const first = runner.run('delete', run), second = runner.run('delete', run);
  expect(first).toBe(second); await Promise.resolve(); expect(run).toHaveBeenCalledTimes(1); finish(); await first;
});
it('keeps host actions beside search through toolbar state refreshes', async () => {
  const root = container(), browser = createVFSBrowser({container: root, source: source(), navigationHeader: {layout: 'inline'},
    toolbarOptions: {variant: 'plain', iconOnlyActions: ['create'], inlineActions: ['create']},
    actions: [{id: 'create', label: 'Create', iconHTML: '<svg></svg>', placements: ['toolbar'], run: vi.fn(async () => {})}]});
  cleanups.push(() => browser.destroy()); await browser.start();
  const header = root.querySelector('.vfs-node-list__header')!;
  expect(header.querySelector('input[type=search]')).not.toBeNull();
  expect(header.querySelector('[data-action=create]')).not.toBeNull();
  browser.select(['resource:one']);
  expect(header.querySelector('[data-action=create]')).not.toBeNull();
  expect(header.querySelector('[data-action=create]')?.closest('details')).toBeNull();
  expect(header.querySelector('[data-action=create]')?.classList.contains('vfs-node-list__new-btn--icon-only')).toBe(true);
});
