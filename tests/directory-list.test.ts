import {formatDateTime} from '@nestos/ui-common';
// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest';
import {FSError} from '@nestos/vfs-core';
import {createDirectoryList, createDirectoryView, refreshDirectoryList, relocateDirectoryList} from '../src/index';

afterEach(() => document.body.replaceChildren());

it('shows creation time last, sorts timestamps chronologically and keeps missing values readable', () => {
    const list = createDirectoryList({title: 'Resources', path: '/', open() {}, entries: [
        {id: '/a', name: 'A', type: 'file', created: '2026-02-01T00:00:00Z'},
        {id: '/b', name: 'B', type: 'file', created: 1700000000000},
        {id: '/c', name: 'C', type: 'file', created: 'invalid'},
        {id: '/d', name: 'D', type: 'file'},
    ], presentation: {locale: 'en-US'}});
    expect([...list.querySelectorAll('th')].map(cell => cell.dataset.column)).toEqual(['name', 'size', 'modified', 'type', 'created']);
    expect(list.querySelector('[data-resource-id="/b"] td:last-child')?.textContent).toBe(formatDateTime(1700000000000,'en-US'));
    expect(list.querySelector('[data-resource-id="/c"] td:last-child')?.textContent).toBe('—');
    expect(list.querySelector('[data-resource-id="/d"] td:last-child')?.textContent).toBe('—');
    const sort = list.querySelector<HTMLButtonElement>('th[data-column="created"] button')!;
    sort.click(); expect([...list.querySelectorAll('tbody tr')].map(row => (row as HTMLElement).dataset.resourceId)).toEqual(['/c', '/d', '/b', '/a']);
    sort.click(); expect(list.querySelector('tbody tr')?.getAttribute('data-resource-id')).toBe('/a');
});

it('provides a compact last-activity line without repeating the creation date', () => {
    const created = '2024-01-01T00:00:00Z', modified = '2026-02-01T01:23:45Z';
    const list = createDirectoryList({title: 'Sessions', path: '/', open() {}, compactActivity: {icon: '<svg></svg>'},
        entries: [{id: '/session', name: 'Long session title', type: 'session', created, modified},
            {id: '/unknown', name: 'Unknown activity', type: 'session'}], presentation: {locale: 'en-US'}});
    const open = list.querySelector<HTMLButtonElement>('[data-resource-id="/session"] .workbench-directory__name')!;
    const time = open.querySelector('time')!;
    expect(list.hasAttribute('data-compact-activity')).toBe(true);
    expect(open.title).toContain(formatDateTime(created, 'en-US'));
    expect(time.dateTime).toBe(modified.replace('45Z', '45.000Z'));
    expect(time.title).toContain(formatDateTime(modified, 'en-US'));
    expect(time.textContent).not.toContain('01:23:45');
    expect(list.querySelectorAll('time')).toHaveLength(1);
});
it('shows relative activity only on the local calendar day and keeps long session titles intact', () => {
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date(2026, 11, 2, 12));
        const title = 'Long session title '.repeat(5).trim();
        const list = createDirectoryList({title: 'Sessions', path: '/', open() {}, compactActivity: {},
            entries: [
                {id: '/recent', name: title, type: 'session', modified: new Date(2026, 11, 2, 11, 55).getTime()},
                {id: '/hours', name: 'Hours', type: 'session', modified: new Date(2026, 11, 2, 9).getTime()},
                {id: '/earlier', name: 'Earlier', type: 'session', modified: new Date(2026, 11, 1, 23).getTime()},
            ], presentation: {locale: 'en-US'}});
        expect(list.querySelector('[data-resource-id="/recent"] button[title]')?.textContent).toContain(title);
        expect([...list.querySelectorAll('.workbench-directory__recent-activity')].map(node => node.textContent))
            .toEqual(expect.arrayContaining(['5 minutes ago', '3 hours ago']));
        expect(list.querySelectorAll('.workbench-directory__recent-activity')).toHaveLength(2);
        expect(list.querySelector('[data-resource-id="/earlier"] td[data-column="modified"]')?.textContent).not.toBe('—');
    } finally {
        vi.useRealTimers();
    }
});

it('keeps timestamp sorting accessible with icon headers and formatted cells', () => {
    const list = createDirectoryList({title: 'Sessions', path: '/', open() {}, entries: [
        {id: '/a', name: 'A', type: 'session', created: 2000}, {id: '/b', name: 'B', type: 'session', created: 1000},
    ], presentation: {columnIcons: {created: '<svg/>', modified: '<svg/>'},
        formatTimestamp: () => ({text: '14:35', title: 'December 2, 2026 14:35'})}});
    const created = list.querySelector<HTMLButtonElement>('th[data-column="created"] button')!;
    expect(created.getAttribute('aria-label')).toBe('Created');
    expect(created.querySelector('svg')).not.toBeNull();
    expect(list.querySelector('td[data-column="created"]')).toMatchObject({textContent: '14:35', title: 'December 2, 2026 14:35'});
    created.click();
    expect(list.querySelector('tbody tr')?.getAttribute('data-resource-id')).toBe('/b');
});
it('injects presentation and business actions independently for each instance', async () => {
    const open = vi.fn(), toggle = vi.fn(async () => {}), trace = vi.fn(async (_name, work) => work());
    const make = (prefix: string) => createDirectoryList({title: prefix, path: '/', open, entries: [{id: 'resource', name: '<script>', type: 'custom'}],
        favorite: {state: () => false, toggle}, presentation: {t: key => `${prefix}:${key}`, entryType: () => `${prefix}:custom`,
            fileIcon: () => '<svg data-custom-icon="yes"></svg>', trace}});
    const first = make('first'), second = make('second');
    expect(first.querySelector('th')?.textContent).toBe('first:name'); expect(second.querySelector('th')?.textContent).toBe('second:name');
    expect(first.querySelector('td:nth-child(4)')?.textContent).toBe('first:custom');
    expect(first.querySelector('script')).toBeNull(); expect(first.querySelector('[data-custom-icon]')).not.toBeNull();
    first.querySelector<HTMLButtonElement>('.workbench-directory__name')!.click(); expect(open).toHaveBeenCalledWith('resource');
    first.querySelector<HTMLButtonElement>('[data-action="favorite-toggle"]')!.click();
    await vi.waitFor(() => expect(toggle).toHaveBeenCalledWith('resource'));
    expect(trace).toHaveBeenCalledWith('directory.favorite', expect.any(Function));
});

it('exposes refresh failures to the host trace, handles missing directories and retains five-column empty state', async () => {
    const trace = vi.fn(async (_name, work) => work());
    const refresh = vi.fn(async () => {throw new FSError('ENOENT', 'Gone', 'list', '/');});
    const list = createDirectoryList({title: 'Resources', path: '/', entries: [], open() {}, refresh, presentation: {trace}});
    await refreshDirectoryList(list);
    expect(list.querySelector('[role="status"]')?.hasAttribute('hidden')).toBe(false);
    expect(list.querySelector('tbody td')?.colSpan).toBe(5);
    expect(trace).toHaveBeenCalledWith('directory.refresh', expect.any(Function));
    refresh.mockRejectedValueOnce(new FSError('EACCES', 'Access denied', 'list', '/'));
    await expect(refreshDirectoryList(list)).rejects.toMatchObject({code: 'EACCES'});
});

it('keeps compact list refresh available while filtering snapshots and searching a local category', async () => {
    const entries = [{id: '/session', name: 'Review', type: 'session'}, {id: '/swarm', name: 'Planning', type: 'room'}];
    const refresh = vi.fn(async () => entries), setQuery = vi.fn(), filterControls = document.createElement('nav');
    const view = createDirectoryView({title: 'Resources', path: '/', entries, compactToolbar: true, filterControls,
        open() {}, refresh, entryFilter: {matches: entry => entry.type === 'session'},
        search: {element: document.createElement('div'), controls: document.createElement('div'), setQuery, refresh() {}}});
    const rows = () => [...view.element.querySelectorAll('tr[data-resource-id]')].map(row => row.getAttribute('data-resource-id'));
    try {
        expect(rows()).toEqual(['/session']);
        expect(view.element.contains(filterControls)).toBe(true);
        expect(view.element.querySelector('.workbench-directory__toolbar > button')).toBeNull();
        view.setEntryFilter({matches: entry => entry.type === 'room', searchLocally: true});
        await view.refresh();
        expect(refresh).toHaveBeenCalledOnce();
        expect(rows()).toEqual(['/swarm']);
        const input = view.element.querySelector('input[type=search]') as HTMLInputElement;
        input.value = 'missing'; input.dispatchEvent(new Event('input'));
        expect(rows()).toEqual([]);
        expect(setQuery).toHaveBeenLastCalledWith('', expect.any(Function));
    } finally {view.destroy();}
});

it('discards a refresh from the previous directory after relocation', async () => {
    let finish!: (entries: never[]) => void;
    const refresh = vi.fn().mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}))
        .mockResolvedValue([{id: '/new/note.md', name: 'note.md', type: 'file'}]);
    const list = createDirectoryList({title: 'old', path: '/old', entries: [], open() {}, refresh});
    const pending = refreshDirectoryList(list);
    relocateDirectoryList(list, '/new', 'new', [{id: '/new', label: 'new'}]); finish([]); await pending;
    expect(refresh).toHaveBeenCalledTimes(2); expect(list.querySelector('tbody tr')?.getAttribute('data-resource-id')).toBe('/new/note.md');
});

it('keeps descendants beside their parent after sorting and uses the full label for a child without a loaded parent', () => {
    const open = vi.fn(), select = vi.fn();
    const list = createDirectoryList({title: 'Sessions', path: '/', open, select, entries: [
        {id: '/parent', name: 'Parent', type: 'session', modified: 2000},
        {id: '/child', parentId: '/parent', name: 'Parent · Child', nestedName: 'Child', type: 'session', modified: 4000},
        {id: '/other', name: 'Other', type: 'session', modified: 3000},
        {id: '/orphan', parentId: '/other-page', name: 'Other page · Orphan', nestedName: 'Orphan', type: 'session', modified: 1000},
    ]});
    document.body.append(list);
    const ids = () => Array.from(list.querySelectorAll<HTMLTableRowElement>('tbody tr'), row => row.dataset.resourceId);
    const sort = list.querySelector<HTMLButtonElement>('th[data-column="modified"] button')!;
    sort.click();
    sort.click();
    expect(ids()).toEqual(['/other', '/parent', '/child', '/orphan']);
    expect(list.querySelector('[data-resource-id="/orphan"] .workbench-directory__name')?.textContent).toBe('Other page · Orphan');
    list.querySelector<HTMLButtonElement>('[data-resource-id="/child"] .workbench-directory__name')!.click();
    expect(open).toHaveBeenCalledWith('/child');

    list.querySelector<HTMLButtonElement>('[aria-label="Collapse Parent"]')!.click();
    expect(ids()).toEqual(['/other', '/parent', '/orphan']);
    expect(document.activeElement).toBe(list.querySelector('[aria-label="Expand Parent"]'));
    list.querySelector<HTMLInputElement>('[aria-label="Select all"]')!.click();
    expect(select).toHaveBeenLastCalledWith(['/other', '/parent', '/orphan']);
    list.querySelector<HTMLButtonElement>('[aria-label="Expand Parent"]')!.click();
    expect(ids()).toEqual(['/other', '/parent', '/child', '/orphan']);
});

it('shares selection through a port and evaluates actions against the current directory snapshot', async () => {
    let selected: readonly string[] = [];
    let notify!: (ids: readonly string[]) => void;
    const stop = vi.fn(), run = vi.fn(async () => {});
    const set = (ids: string[]) => {selected = ids; notify(ids);};
    const row = {id: 'entry', name: 'Entry', type: 'session', actionCapabilities: ['archive']};
    const view = createDirectoryView({title: 'Directory', path: 'directory', open() {}, entries: [row],
        selection: {get: () => selected, set, subscribe: listener => {notify = listener; return stop;}},
        selectionActions: [{id: 'archive', label: 'Archive', placements: ['selection'],
            state: ({selection}) => ({enabled: !!selection[0]?.actionCapabilities?.includes('archive'), visible: true}), run}],
    });
    const button = view.element.querySelector<HTMLButtonElement>('[data-action="bulk-archive"]')!;
    set(['entry', 'elsewhere']);
    expect(view.element.querySelector<HTMLInputElement>('[data-selection-id="entry"]')?.checked).toBe(true);
    expect(selected).toEqual(['entry', 'elsewhere']);
    button.click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith({target: null, parent: expect.objectContaining({id: 'directory'}),
        selection: [expect.objectContaining({id: 'entry'})]}, expect.any(AbortSignal)));
    view.setEntries([{...row, actionCapabilities: []}]);
    expect(button.disabled).toBe(true);
    view.destroy();
    expect(stop).toHaveBeenCalledOnce();
});

it('keeps the latest read and cancels late responses and observations when the view is destroyed', async () => {
    vi.useFakeTimers();
    const pending: Array<{signal: AbortSignal; resolve(entries: {id: string; name: string; type: string}[]): void}> = [];
    const stop = vi.fn(), error = vi.fn();
    let invalidate!: () => void;
    const view = createDirectoryView({title: 'Directory', path: '/', open() {}, entries: [],
        refresh: (_path, signal) => new Promise(resolve => pending.push({signal, resolve})),
        observation: {subscribe: listener => {invalidate = listener; return stop;}, onError: error}});
    const entry = (id: string) => [{id, name: id, type: 'file'}];
    document.body.append(view.element);
    try {
        const old = view.refresh(), latest = view.refresh();
        expect(pending[0].signal.aborted).toBe(true);
        pending[1].resolve(entry('latest')); await latest;
        pending[0].resolve(entry('stale')); await old;
        expect(view.element.querySelector('[data-resource-id]')?.getAttribute('data-resource-id')).toBe('latest');
        invalidate(); invalidate(); await vi.advanceTimersByTimeAsync(30);
        expect(pending).toHaveLength(3);
        invalidate(); view.destroy(); await vi.runAllTimersAsync();
        expect(pending[2].signal.aborted).toBe(true);
        pending[2].resolve(entry('closed'));
        expect(pending).toHaveLength(3);
        expect(view.element.querySelector('[data-resource-id]')?.getAttribute('data-resource-id')).toBe('latest');
        expect(stop).toHaveBeenCalledOnce();
        expect(error).not.toHaveBeenCalled();
    } finally {view.destroy(); vi.useRealTimers();}
});
