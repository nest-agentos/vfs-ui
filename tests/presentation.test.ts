// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createVFSUI, createVFSBrowser, type BrowserSource } from '../src';
import { createVFS, MemoryBackend } from '@nestos/vfs-core';

const close: Array<() => void | Promise<void>> = [];
afterEach(async () => { for (const cleanup of close.splice(0).reverse()) await cleanup(); document.body.replaceChildren(); });
function container() { const root = document.createElement('div'); document.body.append(root); return root; }

it('keeps translations and action icons local to each browser instance', async () => {
    const { manager } = await createVFS({ rootBackend: new MemoryBackend() }); close.push(() => manager.dispose());
    const fs = await manager.openFileSystem('/'); await fs.driver.createFile({ name: 'hello.md', content: '' });
    const english = container(), chinese = container(), trace = vi.fn(async (_label: string, work: () => Promise<unknown>) => work());
    const first = createVFSUI({ sessionListContainer: english, autoSelectFirst: false,
        presentation: { locale: 'en', icons: { export: '<svg data-custom-export="true"></svg>',
            addFile: '<svg data-custom-add-file="true"></svg>', addFolder: '<svg data-custom-add-folder="true"></svg>' }, trace } }, fs);
    const second = createVFSUI({ sessionListContainer: chinese, autoSelectFirst: false }, fs);
    close.push(() => first.destroy(), () => second.destroy()); await first.start(); await second.start();
    expect(english.querySelector('[data-action="create-directory"]')!.textContent).toContain('Folder');
    expect(chinese.querySelector('[data-action="create-directory"]')!.textContent).toContain('目录');
    expect(english.querySelector('[data-custom-export]')).not.toBeNull();
    expect(english.querySelector('[data-action="create-file"] [data-custom-add-file]')).not.toBeNull();
    expect(english.querySelector('[data-action="create-directory"] [data-custom-add-folder]')).not.toBeNull();
    expect(chinese.querySelector('[data-custom-export]')).toBeNull();
    expect(chinese.querySelector('[data-custom-add-file]')).toBeNull();
    expect(chinese.querySelector('[data-custom-add-folder]')).toBeNull();
    expect(trace.mock.calls.map(call => call[0])).toEqual(['vfsUi.loadData', 'vfsUi.restoreExpansion']);
});

it('accepts a user data source and presentation without host packages or a filesystem', async () => {
    const source: BrowserSource = {
        get: async () => undefined,
        children: async () => [{ id: 'opaque', parentId: null, kind: 'file', label: 'Example' }],
        subscribe: () => () => {},
    };
    const root = container(), browser = createVFSBrowser({ container: root, source,
        presentation: { translate: key => `host:${key}`, fileIcon: () => '<svg data-user-file="true"></svg>' } });
    close.push(() => browser.destroy()); await browser.start();
    expect(root.querySelector('[data-user-file]')).not.toBeNull();
    expect(root.querySelector('[data-action="item-menu"]')!.getAttribute('aria-label')).toBe('host:vfs.columns.more');
});

it('renders icon-only menu actions with accessible labels and falls back to text when no icon exists', async () => {
    const {createContextMenuHTML} = await import('../src/ui/components/NodeList/templates');
    const host = document.createElement('div'); host.innerHTML = createContextMenuHTML([{id: 'create', label: 'Create "file"', iconHTML: '<svg></svg>', iconOnly: true}]);
    const button = host.querySelector('button')!;
    expect(button.textContent).toBe(''); expect(button.getAttribute('aria-label')).toBe('Create "file"'); expect(button.title).toBe('Create "file"'); expect(button.querySelector('svg')).not.toBeNull();
    expect(host.querySelector('.vfs-context-menu--icons')).not.toBeNull();
    host.innerHTML = createContextMenuHTML([{id: 'fallback', label: 'Fallback', iconOnly: true}]);
    expect(host.querySelector('button')?.textContent).toBe('Fallback');
});

it('shows host semantic icons even with badges and tags hidden, and escapes labels and icon text', async () => {
    const {createFileItemHTML} = await import('../src/ui/components/NodeList/items/itemTemplates');
    const markup = createFileItemHTML({id: '/c', type: 'file', icon: '', version: '1',
        metadata: {title: 'Connection', path: '/c', tags: [], parentPath: '/', createdAt: '', lastModified: '', custom: {}},
        presentation: {indicators: [{icon: '<unsafe>', label: 'Image "generation"'}]}},
        {uiSettings: {showTags: false, showBadges: false}, searchQueries: []} as never, {readOnly: false} as never);
    const root = container(); root.innerHTML = markup;
    expect(root.querySelector('.vfs-node-item__semantic-icon')?.textContent).toBe('<unsafe>');
    expect(root.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('Image "generation"');
    expect(root.querySelector('unsafe')).toBeNull();
});

it('puts semantic icons after the subtitle and keeps a muted resource selectable', async () => {
    const {createFileItemHTML} = await import('../src/ui/components/NodeList/items/itemTemplates');
    const markup = createFileItemHTML({id: '/connection', type: 'file', icon: '', version: '1',
        metadata: {title: 'Connection', path: '/connection', tags: [], parentPath: '/', createdAt: '', lastModified: '', custom: {}},
        presentation: {subtitle: 'Model <primary>', indicatorPlacement: 'subtitle', muted: true, indicators: [{icon: '<image>', label: 'Image "generation"'}]}},
        {uiSettings: {showTags: false, showBadges: false}, searchQueries: []} as never, {readOnly: false} as never);
    const root = container(); root.innerHTML = markup;
    expect(root.querySelector('.vfs-node-item--muted')).not.toBeNull();
    expect(root.querySelector('.vfs-node-item__row-primary [role=img]')).toBeNull();
    expect(root.querySelector('.vfs-node-item__conn-label')?.textContent).toBe('Model <primary>·<image>');
    expect(root.querySelector('.vfs-node-item__conn-label [role=img]')?.getAttribute('aria-label')).toBe('Image "generation"');
    expect(root.querySelector('[aria-disabled=true]')).toBeNull();
    expect(root.querySelector('primary, image')).toBeNull();
    expect(root.querySelector('[data-action=select-and-open]')).not.toBeNull();
});

it('bounds resource labels while retaining full escaped names for accessibility and tooltips', async () => {
    const {createFileItemHTML} = await import('../src/ui/components/NodeList/items/itemTemplates');
    const title = '长会话名称'.repeat(30) + '<tail>';
    const node = {id: '/stable', type: 'file' as const, icon: '', version: '1',
        metadata: {title, path: '/stable', tags: [], parentPath: '/', createdAt: '', lastModified: '', custom: {}}};
    const root = container(); root.innerHTML = createFileItemHTML(node,
        {uiSettings: {showTags: false, showBadges: false}, searchQueries: []} as never, {readOnly: false} as never);
    const label = root.querySelector<HTMLElement>('.vfs-node-item__title')!;
    expect(Array.from(label.textContent!).length).toBe(40); expect(label.textContent).toMatch(/…$/);
    expect(label.title).toBe(title); expect(label.getAttribute('aria-label')).toBe(title);
    expect(root.querySelector('tail')).toBeNull(); expect(node.metadata.title).toBe(title);
});

it('keeps status and actions on the title line and replaces the modification time for today', async () => {
    const {createFileItemHTML} = await import('../src/ui/components/NodeList/items/itemTemplates');
    const {createPresentation} = await import('../src/contracts/presentation');
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date(2026, 11, 2, 12));
        const root = container();
        root.innerHTML = createFileItemHTML({id: '/s', type: 'file', icon: '', version: '1',
            metadata: {title: 'Session', path: '/s', tags: [], parentPath: '/', createdAt: '', lastModified: new Date(2026, 11, 2, 11, 55).toISOString(), custom: {}},
            presentation: {rowStatus: {kind: 'blocked', tooltip: 'Waiting for approval'}, attention: 'legacy dot',
                subtitleDetails: [{label: 'Modified', text: '11:55', title: 'Dec 2, 11:55:00', icon: '', relative: true}]}},
        {uiSettings: {showTags: false, showBadges: false}, searchQueries: [], presentation: createPresentation({locale: 'en'})} as never,
        {readOnly: false, inlineDelete: true} as never);
        const status = root.querySelector('.vfs-node-item__row-primary > [data-state="blocked"]');
        expect(status?.getAttribute('aria-label')).toBe('Waiting for approval');
        expect(status?.nextElementSibling?.classList.contains('vfs-node-item__actions')).toBe(true);
        expect(root.querySelector('.vfs-node-item__indicator')).toBeNull();
        const time = root.querySelector<HTMLElement>('.vfs-node-item__time-details')!;
        expect(time.textContent).toBe('Modified5 minutes ago');
        expect(time.querySelector<HTMLElement>('[title]')?.title).toContain('11:55:00');
    } finally {
        vi.useRealTimers();
    }
});
