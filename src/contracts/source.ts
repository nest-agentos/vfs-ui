
export interface ResourceRef { readonly viewId: string; readonly path: string }
export interface BrowserNode {
  /** Explicit lifecycle deletion capability, independent of file content editing. */
  deletable?: boolean;
  readonly id: string;
  readonly parentId: string | null;
  readonly kind: 'file' | 'directory' | 'group';
  readonly label: string;
  readonly size?: number;
  readonly fileDetails?: boolean;
  readonly resource?: ResourceRef;
  readonly expandable?: boolean;
  readonly icon?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly createdAt?: number;
  readonly modifiedAt?: number;
  readonly readOnly?: boolean;
  readonly presentation?: 'row' | 'drawer';
  readonly titleLayout?: 'inline' | 'stacked';
  /** Optional host-projected action capabilities for this resource. */
  readonly actionCapabilities?: readonly string[];
  readonly display?: Pick<import('./types').NodePresentation, 'current' | 'rowStatus' | 'subtitle' | 'subtitleDetails' | 'badges' | 'indicators' | 'indicatorPlacement' | 'unread'>;
}
export interface SourceChange { readonly parentIds?: readonly (string | null)[] }
/** IDs are opaque. Only the VFS adapter interprets paths. */
export interface BrowserSource {
  get(id: string, signal?: AbortSignal): Promise<BrowserNode | undefined>;
  children(parentId: string | null, signal?: AbortSignal): Promise<readonly BrowserNode[]>;
  subscribe(listener: (change: SourceChange) => void): () => void;
}

export interface BrowserSelectionPort {
  get(): readonly string[];
  set(ids: string[]): void;
  subscribe(listener: (ids: readonly string[]) => void): () => void;
}

export interface BrowserSnapshot {
  readonly activeId: string | null;
  readonly query: string;
  readonly selectedIds: readonly string[];
  readonly expandedIds: readonly string[];
}
