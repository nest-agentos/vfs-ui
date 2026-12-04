import type { BrowserAction } from '../browser/actions';
import type { BrowserSelectionPort } from '../contracts/source';
import { directorySelectionActions } from './directory-actions';
import { observeDirectory, type DirectoryObservation } from './directory-observation';
import { directoryTreeRows } from './directory-tree';
import { FILE_BROWSER_ICONS } from '../utils/icons';
import {formatCalendarDate, formatDateTime} from '@nestos/ui-common';
import { DirectoryToolbar } from './directory-toolbar';
import { installColumnResize } from './column-resize';
import { resolveDirectoryPresentation, type DirectoryPresentation, type DirectoryPresentationOptions } from './presentation';
import { decorateButton } from './controls';
import { formatDisplayLabel } from '../utils/display-label';
import { formatFileSize } from '../utils/file-size';
import { recentActivityTime } from '../utils/helpers';
import { DirectorySelection, type DirectoryBulkAction } from './directory-selection';
import { FSError, matchesKeywords, searchKeywords } from '@nestos/vfs-core';
import { createDirectoryBreadcrumbs, type DirectoryBreadcrumb } from './directory-breadcrumbs';

export interface DirectoryEntry {
    id: string; name: string; type: string; created?: string | number; modified?: string | number;
    /** Optional visual parent in the current entries and label when nested. */
    parentId?: string; nestedName?: string;
    actionCapabilities?: readonly string[];
    size?: number; icon?: string; disabled?: boolean; description?: string; priority?: number; typeLabel?: string;
}
export type DirectorySortKey = 'name' | 'size' | 'modified' | 'type' | 'created';
interface DirectoryEntryFilter {
    matches(entry: DirectoryEntry): boolean;
    searchLocally?: boolean;
}
export interface DirectoryListOptions {
    title: string; path: string; entries: DirectoryEntry[];
    presentation?: DirectoryPresentationOptions;
    breadcrumbs?: DirectoryBreadcrumb[];
    openDirectory?(id: string): void;
    initialSort?: {key: DirectorySortKey; ascending: boolean};
    compactActivity?: {icon?: string};
    compactToolbar?: boolean;
    filterControls?: HTMLElement;
    entryFilter?: DirectoryEntryFilter;
    open(id: string): void; activateEntry?(entry: DirectoryEntry): void; parent?: () => void;
    refresh?: (path: string, signal: AbortSignal) => Promise<DirectoryEntry[]>;
    actions?: { id?: string; primary?: boolean; label: string; run(): void; disabled?: boolean; disabledReason?: string; icon?: string; iconOnly?: boolean }[];
    menu?: (event: MouseEvent) => void;
    contextMenu?: (event: MouseEvent, id: string) => void;
    favorite?: { state(id: string): boolean | undefined; toggle(id: string): Promise<void> };
    select?: (ids: string[]) => void;
    selectedIds?: () => readonly string[];
    bulkActions?: DirectoryBulkAction[];
    /** The host invalidates its read model after committed commands. */
    selectionActions?: readonly BrowserAction[];
    search?: {element: HTMLElement; controls?: HTMLElement; setQuery(query: string, apply?: (query: string) => void): void; refresh(): void};
}
export interface DirectoryViewOptions extends DirectoryListOptions {
    selection?: BrowserSelectionPort;
    observation?: DirectoryObservation;
}

export interface DirectoryView {
    readonly element: HTMLElement;
    refresh(): Promise<void>;
    setEntries(entries: DirectoryEntry[]): void;
    setEntryFilter(filter?: DirectoryEntryFilter): void;
    destroy(): void;
}

export type ResolvedDirectoryListOptions = Omit<DirectoryListOptions, 'presentation'> & {presentation: DirectoryPresentation};
const refreshers = new WeakMap<HTMLElement, () => Promise<void>>();
const selectionRefreshers = new WeakMap<HTMLElement, () => void>();
const relocators = new WeakMap<HTMLElement, (path: string, title: string, breadcrumbs: DirectoryBreadcrumb[]) => void>();
export function relocateDirectoryList(panel: HTMLElement, path: string, title: string, breadcrumbs: DirectoryBreadcrumb[]): void {
    const list = panel.matches('.workbench-directory') ? panel : panel.querySelector<HTMLElement>('.workbench-directory');
    if (list) relocators.get(list)?.(path, title, breadcrumbs);
}
export function refreshDirectorySelection(panel: HTMLElement): void {
    const list = panel.matches('.workbench-directory') ? panel : panel.querySelector<HTMLElement>('.workbench-directory');
    if (list) selectionRefreshers.get(list)?.();
}
export async function refreshDirectoryList(panel: HTMLElement): Promise<void> {
    const list = panel.matches('.workbench-directory') ? panel : panel.querySelector<HTMLElement>('.workbench-directory');
    if (list) await refreshers.get(list)?.();
}
function timestamp(presentation: DirectoryPresentation, value?: string | number) {
    const date = value === undefined ? undefined : new Date(value);
    if (!date || !Number.isFinite(date.getTime())) return {text: '—', title: '—'};
    if (presentation.formatTimestamp) return presentation.formatTimestamp(date);
    const text = formatDateTime(date, presentation.locale);
    return {text, title: text};
}

/** Display labels are bounded; full names and creation time remain in the tooltip. */
export function createDirectoryList(input: DirectoryListOptions): HTMLElement {
    return createDirectoryView(input).element;
}

export function createDirectoryView(input: DirectoryViewOptions): DirectoryView {
    const lifetime = new AbortController(), signal = lifetime.signal;
    const shared = input.selection;
    const options: ResolvedDirectoryListOptions = {...input, presentation: resolveDirectoryPresentation(input.presentation),
        select: shared ? ids => shared.set(ids) : input.select, selectedIds: shared ? () => shared.get() : input.selectedIds};
    const layout = createDirectoryLayout(options);
    const fail = (error: unknown) => {if (!signal.aborted) layout.fail(error);};
    const loads = directoryRefresh(options, signal, (entries, absent) => {
        options.entries = entries;
        layout.missing.hidden = !absent;
        for (const button of toolbar.element.querySelectorAll<HTMLButtonElement>('[data-directory-action]'))
            button.disabled = absent || button.dataset.directoryAction === 'disabled';
        render();
        options.search?.refresh();
    });
    const refresh = options.refresh ? loads.refresh : async () => {if (!signal.aborted) options.search?.refresh();};
    const toolbar = new DirectoryToolbar(options, () => { void refresh().catch(fail); }, () => render());
    const render = mountDirectoryTable(layout, options, toolbar, refresh, fail, signal);
    bindDirectoryRelocation(options, layout.panel, layout.heading, layout.path, render);
    render();
    const release = bindDirectoryView(layout.panel, input, refresh, render, fail);
    return {element: layout.panel, refresh, setEntries: loads.setEntries, setEntryFilter(filter) {
        options.entryFilter = filter;
        toolbar.updateSearch();
    }, destroy: () => {
        if (signal.aborted) return;
        lifetime.abort();
        loads.cancel(); toolbar.destroy(); release();
    }};
}

function bindDirectoryView(panel: HTMLElement, input: DirectoryViewOptions, refresh: () => Promise<void>,
    render: () => void, fail: (error: unknown) => void): () => void {
    refreshers.set(panel, refresh);
    selectionRefreshers.set(panel, render);
    const stopSelection = input.selection && observeSelection(input.selection, render);
    const observation = input.observation;
    const stopChanges = observation && observeDirectory(panel, {...observation, onError: observation.onError ?? fail}, refresh);
    return () => {
        stopSelection?.(); stopChanges?.();
        refreshers.delete(panel); selectionRefreshers.delete(panel); relocators.delete(panel);
    };
}

function mountDirectoryTable(layout: ReturnType<typeof createDirectoryLayout>, options: ResolvedDirectoryListOptions,
    toolbar: DirectoryToolbar, refresh: () => Promise<void>, fail: (error: unknown) => void, signal: AbortSignal): () => void {
    const {panel, header, path, missing} = layout;
    const {scroll, table, head, body} = createTable(panel, !!options.compactActivity);
    let sort: DirectorySortKey = options.initialSort?.key ?? 'name', ascending = options.initialSort?.ascending ?? true;
    const bulkActions = [...options.bulkActions ?? [], ...directorySelectionActions(options, signal)];
    const select = options.select ?? (bulkActions.length ? () => {} : undefined);
    const selection = select ? new DirectorySelection(select, () => render(), bulkActions, refresh, fail, options.presentation) : undefined;
    addHeaders(head, selection, options.presentation, key => { ascending = sort === key ? !ascending : true; sort = key; render(); });
    const collapsed = new Set<string>();
    const render = () => {
        if (signal.aborted) return;
        if (options.selectedIds) selection?.restore(options.selectedIds(), options.entries.map(entry => entry.id));
        const searching = toolbar.filtering;
        toolbar.sync(); panel.dataset.searching = String(toolbar.searching);
        table.hidden = searching; scroll.hidden = searching;
        if (selection) selection.bar.hidden = searching;
        const filter = options.entryFilter;
        const entries = filter ? options.entries.filter(entry => filter.matches(entry)) : options.entries;
        if (!searching) renderEntries(body, {...options, entries}, toolbar.query, {sort, ascending, collapsed, render, selection});
    };
    panel.append(header, path, toolbar.element, missing);
    if (options.filterControls) toolbar.element.after(options.filterControls);
    if (selection) panel.append(selection.bar);
    if (options.search) panel.append(options.search.element);
    panel.append(scroll);
    return render;
}

function createTable(panel: HTMLElement, compactActivity: boolean) {
    const scroll = document.createElement('div'); scroll.className = 'workbench-directory__table-scroll';
    const table = document.createElement('table'); scroll.append(table); table.className = 'workbench-directory__table';
    const head = table.createTHead().insertRow(), body = table.createTBody();
    if (compactActivity) {
        panel.dataset.compactActivity = '';
        table.setAttribute('role', 'table');
        head.parentElement!.setAttribute('role', 'rowgroup'); body.setAttribute('role', 'rowgroup');
        head.setAttribute('role', 'row');
    }
    return {scroll, table, head, body};
}

function observeSelection(selection: BrowserSelectionPort, render: () => void): () => void {
    let previous = selection.get();
    return selection.subscribe(ids => {
        if (ids.length === previous.length && ids.every((id, index) => id === previous[index])) return;
        previous = ids;
        render();
    });
}
function createDirectoryLayout(options: ResolvedDirectoryListOptions) {
    const presentation = options.presentation;
    const panel = document.createElement('section'); panel.className = 'workbench-directory';
    const heading = document.createElement('h2'); heading.textContent = options.title;
    const header = document.createElement('div'); header.className = 'workbench-directory__heading'; header.append(heading); header.hidden = !!options.breadcrumbs; panel.setAttribute('aria-label', options.title);
    const path = options.breadcrumbs ? createDirectoryBreadcrumbs(options.breadcrumbs, options.openDirectory ?? options.open, presentation)
        : document.createElement('p');
    if (!options.breadcrumbs) { path.className = 'workbench-directory__path'; path.textContent = options.path; }
    const fail = (error: unknown) => { const notice = document.createElement('p'); notice.setAttribute('role', 'alert'); notice.textContent = error instanceof Error ? error.message : String(error); panel.append(notice); };
    const missing = document.createElement('p'); missing.setAttribute('role', 'status'); missing.hidden = true;
    missing.textContent = presentation.t('directoryMissing');
    return {panel, heading, header, path, missing, fail};
}
function bindDirectoryRelocation(options: ResolvedDirectoryListOptions, panel: HTMLElement, heading: HTMLElement, path: HTMLElement, render: () => void): void {
    const presentation = options.presentation;
    relocators.set(panel, (next, title, breadcrumbs) => {
        const previous = options.path;
        const relocate = (id: string) => next + id.slice(previous.length);
        options.entries = options.entries.map(entry => ({...entry, id: relocate(entry.id),
            parentId: entry.parentId && relocate(entry.parentId)}));
        options.path = next; options.title = title; options.breadcrumbs = breadcrumbs;
        heading.textContent = title; panel.setAttribute('aria-label', title);
        const replacement = createDirectoryBreadcrumbs(breadcrumbs, options.openDirectory ?? options.open, presentation);
        path.replaceWith(replacement); path = replacement; render();
    });
}
function directoryRefresh(options: ResolvedDirectoryListOptions, lifetime: AbortSignal,
    publish: (entries: DirectoryEntry[], missing: boolean) => void) {
    let pending: AbortController | undefined;
    const cancel = () => { pending?.abort(); pending = undefined; };
    const refresh = async (): Promise<void> => {
        const read = options.refresh;
        if (!read || lifetime.aborted) return;
        cancel();
        const request = pending = new AbortController();
        const path = options.path;
        try {
            const entries = await options.presentation.trace('directory.refresh', () => read(path, request.signal));
            if (request.signal.aborted) return;
            if (options.path !== path) return refresh();
            publish(entries, false);
        } catch (error) {
            if (request.signal.aborted) return;
            if (options.path !== path) return refresh();
            if (!isMissingDirectory(error)) throw error;
            publish([], true);
        } finally {
            if (pending === request) pending = undefined;
        }
    };
    return {refresh, cancel, setEntries(entries: DirectoryEntry[]) {
        if (lifetime.aborted) return;
        cancel();
        publish(entries, false);
    }};
}
function isMissingDirectory(error: unknown): boolean {
    const seen = new Set<unknown>();
    while (error instanceof Error && !seen.has(error)) {
        seen.add(error);
        if (error instanceof FSError && error.code === 'ENOENT') return true;
        error = error.cause;
    }
    return false;
}
function addHeaders(head: HTMLTableRowElement, selection: DirectorySelection | undefined, presentation: DirectoryPresentation, sort: (key: DirectorySortKey) => void): void {
    for (const key of ['name', 'size', 'modified', 'type', 'created'] as const) {
        const cell = document.createElement('th'); cell.scope = 'col'; cell.dataset.column = key;
        if (key === 'name' && selection) cell.append(selection.all);
        const icon = key === 'created' || key === 'modified' ? presentation.columnIcons?.[key] : undefined;
        const button = action(presentation.t(key), () => sort(key), icon);
        if (icon) button.classList.add('workbench-directory__column-icon');
        cell.append(button);
        installColumnResize(cell, presentation); head.append(cell);
    }
}
function action(label: string, callback: () => void, icon?: string, iconOnly = false): HTMLButtonElement {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.onclick = callback;
    return icon ? decorateButton(button, icon, label, iconOnly) : button;
}
interface DirectoryRenderState {
    sort: DirectorySortKey;
    ascending: boolean;
    collapsed: Set<string>;
    render(): void;
    selection?: DirectorySelection;
}

function renderEntries(body: HTMLTableSectionElement, options: ResolvedDirectoryListOptions, query: string, state: DirectoryRenderState): void {
    const {sort, ascending, selection, collapsed, render} = state;
    body.replaceChildren();
    for (const cell of body.parentElement!.querySelectorAll('th')) cell.setAttribute('aria-sort', cell.dataset.column === sort ? ascending ? 'ascending' : 'descending' : 'none');
    const keywords = searchKeywords(query);
    const entries = options.entries.filter(entry => matchesKeywords(`${entry.name} ${entry.nestedName ?? ''} ${entry.description ?? ''}`, keywords))
        .sort((a, b) => compareEntries(a, b, sort, ascending, options.presentation));
    const rows = directoryTreeRows(entries, collapsed);
    selection?.show(rows.filter(({entry}) => !entry.disabled).map(({entry}) => entry.id), options.entries.map(entry => entry.id));
    for (const {entry, depth, expanded} of rows) {
        const row = renderEntry(body, entry, options, render, selection, depth ? entry.nestedName : undefined);
        if (depth || expanded !== undefined) addTreeControl(row.cells[0], depth, expanded, entry, options, state);
    }
    if (!entries.length) { const cell = body.insertRow().insertCell(); cell.colSpan = 5; cell.textContent = options.presentation.t('empty'); }
}

function addTreeControl(cell: HTMLTableCellElement, depth: number, expanded: boolean | undefined, entry: DirectoryEntry,
    options: ResolvedDirectoryListOptions, {collapsed, render}: DirectoryRenderState): void {
    const name = cell.querySelector('.workbench-directory__name')!;
    const indent = document.createElement('span');
    indent.className = 'workbench-directory__indent';
    indent.style.setProperty('--directory-depth', String(depth));
    indent.setAttribute('aria-hidden', 'true');
    name.before(indent);
    if (expanded === undefined) return;
    const label = options.presentation.t(expanded ? 'collapseChildren' : 'expandChildren', {name: depth ? entry.nestedName ?? entry.name : entry.name});
    const body = cell.parentElement!.parentElement as HTMLTableSectionElement;
    const toggle = action(label, () => {
        if (expanded) collapsed.add(entry.id);
        else collapsed.delete(entry.id);
        render();
        for (const row of body.rows) {
            if (row.dataset.resourceId === entry.id) row.querySelector<HTMLButtonElement>('.workbench-directory__tree-toggle')?.focus();
        }
    }, FILE_BROWSER_ICONS.chevron, true);
    toggle.className = 'workbench-directory__tree-toggle';
    toggle.setAttribute('aria-expanded', String(expanded));
    name.before(toggle);
}

function compareEntries(a: DirectoryEntry, b: DirectoryEntry, sort: DirectorySortKey, ascending: boolean, presentation: DirectoryPresentation): number {
    if (a.priority !== undefined || b.priority !== undefined) {
        const order = (a.priority ?? 0) - (b.priority ?? 0); if (order) return order;
    }
    const directoryOrder = Number(b.type === 'directory') - Number(a.type === 'directory');
    if (directoryOrder) return directoryOrder;
    let comparison: number;
    if (sort === 'size') comparison = (a.size ?? -1) - (b.size ?? -1);
    else if (sort === 'modified' || sort === 'created') comparison = (new Date(a[sort] ?? 0).getTime() || 0) - (new Date(b[sort] ?? 0).getTime() || 0);
    else comparison = String(a[sort] ?? '').localeCompare(String(b[sort] ?? ''), presentation.locale, { numeric: true });
    return comparison * (ascending ? 1 : -1) || a.id.localeCompare(b.id);
}
function renderEntry(body: HTMLTableSectionElement, entry: DirectoryEntry, options: ResolvedDirectoryListOptions, render: () => void, selection?: DirectorySelection, nestedName?: string): HTMLTableRowElement {
    const presentation = options.presentation;
    const row = body.insertRow(); row.dataset.resourceId = entry.id;
    row.classList.toggle('is-selected', !!selection?.ids.has(entry.id));
    const created = timestamp(presentation, entry.created), modified = timestamp(presentation, entry.modified);
    const displayName = nestedName ?? entry.name;
    const activate = () => options.activateEntry ? options.activateEntry(entry) : options.open(entry.id);
    const open = action(displayName, activate, entry.icon ?? presentation.fileIcon(entry.name, entry.type === 'directory'));
    open.className = 'workbench-directory__name'; open.disabled = !!entry.disabled;
    open.title = entryDetails(entry, presentation, created.title, modified.title);
    const label = open.lastElementChild!;
    label.textContent = options.compactActivity ? displayName : formatDisplayLabel(displayName);
    if (options.compactActivity) {
        row.setAttribute('role', 'row');
        addActivityTime(label, entry.modified, modified.title, presentation, options.compactActivity.icon);
    }
    open.querySelector('.workbench-icon')!.classList.add('file-type-icon');
    const name = row.insertCell(); name.append(open);
    if (options.compactActivity) name.setAttribute('role', 'cell');
    if (selection) { const checkbox = selection.checkbox(entry.id, entry.name); checkbox.disabled = !!entry.disabled; name.prepend(checkbox); }
    addContextMenu(row, name, entry.id, options.contextMenu, options.presentation);
    addFavorite(name, entry.id, options.favorite, render, options.presentation);
    const size = row.insertCell(); size.textContent = formatFileSize(entry.size); size.dataset.column = 'size';
    if (entry.size !== undefined && Number.isFinite(entry.size) && entry.size >= 0) size.title = `${entry.size.toLocaleString(presentation.locale)} B`;
    addTimestampCell(row, 'modified', modified, options.compactActivity && presentation, entry.modified);
    const type = row.insertCell(); type.textContent = entryType(entry, presentation); type.dataset.column = 'type';
    addTimestampCell(row, 'created', created, options.compactActivity && presentation);
    return row;
}
function addTimestampCell(row: HTMLTableRowElement, column: 'created' | 'modified', time: {text: string; title: string}, presentation?: DirectoryPresentation, value?: DirectoryEntry['modified']): void {
    const cell = row.insertCell();
    cell.dataset.column = column;
    cell.title = presentation ? `${presentation.t(column)}: ${time.title}` : time.title;
    const icon = presentation?.columnIcons?.[column];
    if (icon && time.text !== '—') {
        const graphic = document.createElement('span');
        graphic.className = 'workbench-icon'; graphic.setAttribute('aria-hidden', 'true');
        graphic.innerHTML = icon; cell.append(graphic);
        cell.setAttribute('aria-label', cell.title);
    }
    const recent = presentation && recentActivityTime(value, presentation.locale);
    if (recent) {
        const relative = document.createElement('span'); relative.className = 'workbench-directory__recent-activity';
        relative.textContent = recent; cell.append(relative);
    } else cell.append(time.text);
}
function addActivityTime(label: Element, value: DirectoryEntry['modified'], fullTime: string, presentation: DirectoryPresentation, icon?: string): void {
    if (value === undefined) return;
    const at = new Date(value);
    if (!Number.isFinite(at.getTime())) return;
    const today = new Date();
    const format: Intl.DateTimeFormatOptions = at.toDateString() === today.toDateString()
        ? {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}
        : {month: 'short', day: 'numeric', ...(at.getFullYear() === today.getFullYear() ? {} : {year: 'numeric'})};
    const time = document.createElement('time'); time.className = 'workbench-directory__activity-time';
    time.dateTime = at.toISOString(); time.title = `${presentation.t('modified')}: ${fullTime}`;
    if (icon) {
        const graphic = document.createElement('span'); graphic.setAttribute('aria-hidden', 'true');
        graphic.innerHTML = icon; time.append(graphic);
    }
    time.append(formatCalendarDate(at, presentation.locale, format));
    label.append(time);
}
function entryDetails(entry: DirectoryEntry, presentation: DirectoryPresentation, created: string, modified: string): string {
    return [entry.name, entry.description,
        `${presentation.t('created')}: ${created}`,
        `${presentation.t('modified')}: ${modified}`,
    ].filter(Boolean).join('\n');
}
function entryType(entry: DirectoryEntry, presentation: DirectoryPresentation): string {
    if (entry.typeLabel) return entry.typeLabel;
    if (entry.type === 'directory') return presentation.t('folder');
    if (presentation.entryType) return presentation.entryType(entry);
    return entry.name.split('.').slice(1).pop()?.toUpperCase() || presentation.t('file');
}
function addContextMenu(row: HTMLTableRowElement, name: HTMLTableCellElement, id: string, contextMenu: DirectoryListOptions['contextMenu'], presentation: DirectoryPresentation): void {
    if (!contextMenu) return;
    row.oncontextmenu = event => contextMenu(event, id);
    const menu = action(presentation.t('actions'), () => {
        const bounds = menu.getBoundingClientRect(); contextMenu(new MouseEvent('contextmenu', { clientX: bounds.left, clientY: bounds.bottom }), id);
    }, presentation.icons.more, true); menu.className = 'workbench-directory__row-action'; name.append(menu);
}
function addFavorite(name: HTMLTableCellElement, id: string, favorite: DirectoryListOptions['favorite'], render: () => void, presentation: DirectoryPresentation): void {
    const state = favorite?.state(id); if (state === undefined || !favorite) return;
    const toggle = action(presentation.t(state ? 'unfavorite' : 'favorite'), () => {
        void presentation.trace('directory.favorite', () => favorite.toggle(id)).then(render).catch(error => {
            const notice = document.createElement('span'); notice.textContent = String(error); notice.setAttribute('role', 'alert'); name.append(notice);
        });
    }, presentation.icons.favorite, true); toggle.className = 'workbench-directory__row-action';
    toggle.dataset.action = 'favorite-toggle'; toggle.setAttribute('aria-pressed', String(state)); name.append(toggle);
}
