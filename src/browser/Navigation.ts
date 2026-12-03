import type {BrowserNode, BrowserSource} from '../contracts/source';
import {VFSBrowser, type BrowserOptions} from './Browser';

class NavigationSource implements BrowserSource {
  private nodes = new Map<string, BrowserNode>();
  private groups = new Map<string | null, BrowserNode[]>();

  replace(items: readonly BrowserNode[]): void {
    const nodes = new Map<string, BrowserNode>(), groups = new Map<string | null, BrowserNode[]>();
    for (const node of items) {
      if (nodes.has(node.id)) throw new Error('Duplicate navigation item ID: ' + node.id);
      nodes.set(node.id, node);
      const siblings = groups.get(node.parentId);
      if (siblings) siblings.push(node);
      else groups.set(node.parentId, [node]);
    }
    this.nodes = nodes;
    this.groups = groups;
  }

  async get(id: string): Promise<BrowserNode | undefined> { return this.nodes.get(id); }
  has(id: string): boolean { return this.nodes.has(id); }
  async children(parentId: string | null): Promise<readonly BrowserNode[]> { return this.groups.get(parentId) ?? []; }
  subscribe(): () => void { return () => {}; }
}

export interface NavigationOptions extends Omit<BrowserOptions, 'source'> {
  items?: readonly BrowserNode[];
}

/** Navigation over host-supplied snapshots, with the same actions and selection as a lazy browser source. */
export class VFSNavigation extends VFSBrowser {
  private startPromise?: Promise<void>;
  private closed = false;
  private readonly catalog: NavigationSource;
  private readonly container: HTMLElement;

  constructor({items = [], ...options}: NavigationOptions) {
    const source = new NavigationSource();
    source.replace(items);
    super({...options, source});
    this.catalog = source;
    this.container = options.container;
    this.container.classList.add('vfs-ui--navigation');
  }

  override start(): Promise<void> {
    if (this.closed) return Promise.resolve();
    return this.startPromise ??= super.start();
  }

  async setItems(items: readonly BrowserNode[]): Promise<void> {
    if (this.closed) return;
    this.catalog.replace(items);
    if (!this.startPromise) return;
    await this.startPromise;
    if (this.closed) return;
    const selected = this.getSnapshot().selectedIds;
    const remaining = selected.filter(id => this.catalog.has(id));
    if (selected.length !== remaining.length) this.select(remaining);
    await this.refresh();
  }

  override destroy(): void {
    if (this.closed) return;
    this.closed = true;
    super.destroy();
    this.container.classList.remove('vfs-ui--navigation');
  }
}

export const createVFSNavigation = (options: NavigationOptions): VFSNavigation => new VFSNavigation(options);
