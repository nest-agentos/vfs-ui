import type { VFSNodeUI } from './types';

/** Public component ports; hosts own their implementations and lifetimes. */
export interface Suggestion { id: string; label: string; type?: string; [key: string]: unknown; }
export interface IAutocompleteSource { getSuggestions(query: string): Promise<Suggestion[]>; }
export interface TagEditorOptions { container: HTMLElement; initialTags: string[]; onSave(tags: string[]): void; onCancel(): void; }
export interface TagEditorInstance { destroy?(): void; }
export type TagEditorFactory = (options: TagEditorOptions) => TagEditorInstance | void;
export type MenuItem<T extends object = VFSNodeUI> = { type: 'separator' } | {
    id: string; label: string; iconHTML?: string; iconOnly?: boolean; disabled?: boolean; danger?: boolean; type?: 'item';
    hidden?(item: T): boolean; onClick?(item: T): void | Promise<void>;
};
export type ContextMenuBuilder<T extends object = VFSNodeUI> = (item: T, defaults: MenuItem<T>[]) => MenuItem<T>[];
export interface ContextMenuConfig<T extends object = VFSNodeUI> {
    /** Present individually resolved resources consistently with list projections. */
    mapItem?(item: T): T;
    items?: ContextMenuBuilder<T>; bulkItems?(items: T[], defaults: MenuItem<T>[]): MenuItem<T>[];
    /** Present the declared bulk actions in the selection bar. */
    showBulkActions?: boolean;
}
export interface FileCreationConfig {
    resolveParent?(path: string | null): string | null;
    label?: string; title?: string; content?: string;
    startupFileName?: string; startupContent?: string; instant?: boolean;
}
/** Instance display choices; component markup and responsive styling stay private. */
export interface VFSListAppearance {
    /** Hide the standard title when a surrounding host header already names the list. */
    showTitle?: boolean;
    showTimestamp?: boolean;
    density?: 'comfortable' | 'compact';
    menuVisibility?: 'hover' | 'always';
}
/** Optional slots for a two-row scope/actions and search/filter navigator. */
export interface VFSNavigationHeader {
    /** Place primary and overflow actions beside search instead of in the title row. */
    layout?: 'stacked' | 'inline';
    /** Hide the built-in field when search is supplied by the host. */
    search?: 'hidden';
    /** Inline search temporarily moves actions into the menu while focused. Defaults to true. */
    expandSearch?: boolean;
    primaryAction?: string;
    /** Keep a host control immediately before the search input. */
    searchLeading?: HTMLElement;
    /** Control inside the trailing edge of the search field. */
    searchTrailing?: HTMLElement;
    /** Host actions below search and before its results. */
    belowSearch?: HTMLElement;
    filter?: HTMLElement;
    summary?: HTMLElement;
    results?: HTMLElement;
    menu?: { root: HTMLDetailsElement; content: HTMLElement };
}
/** A host route shown alongside resources without entering file selection or mutation. */
export interface ListNavigationLink {
    label: string;
    href: string;
    /** Resource identity used by a host to reflect the active page. */
    resourceId?: string;
    /** Trusted icon markup supplied by the host. */
    icon?: string;
    open?(): void | Promise<void>;
}

export interface ResourceListOptions<T extends object = VFSNodeUI> {
    sessionListContainer: HTMLElement; documentOutlineContainer?: HTMLElement; initialState?: object;
    contextMenu?: ContextMenuConfig<T>; readOnly?: boolean; initialSidebarCollapsed?: boolean;
    title?: string; searchPlaceholder?: string; fileCreation?: FileCreationConfig;
    appearance?: VFSListAppearance;
    navigationLinks?: readonly ListNavigationLink[];
    windowManagement?: import('../ui/components/WindowManagement').WindowManagementOptions;
    components?: { tagEditor?: TagEditorFactory };
}
