/**
 * @file vfs-ui/ui/components/NodeList/Footer.ts
 * @desc Bulk action footer bar.
 */
import { createFooterHTML } from './templates';
import type { VFSPresentation } from '../../../contracts/presentation';
import type { MenuItem } from '../../../contracts/types';

export interface FooterProps {
  selectionStatus: 'none' | 'partial' | 'all';
  selectedCount: number;
  selectionMode?: boolean;
  isReadOnly: boolean;
  actions: readonly Exclude<MenuItem, {type: 'separator'}>[];
}

export interface FooterCallbacks {
  onSelectAllToggle: () => void;
  onAction: (id: string) => void;
  onDeselectAll: () => void;
}

export class Footer {
  constructor(
    private element: HTMLElement,
    private callbacks: FooterCallbacks,
    private ui: VFSPresentation,
  ) {
    element.addEventListener('click', (e: MouseEvent) => {
      const control = (e.target as Element).closest<HTMLInputElement | HTMLButtonElement>('[data-action]');
      const action = control?.dataset.action;
      if (!action || control.disabled) return;
      if (action === 'toggle-select-all') this.callbacks.onSelectAllToggle();
      else if (action === 'deselect-all') this.callbacks.onDeselectAll();
      else this.callbacks.onAction(action);
    });
  }

  render(props: FooterProps): void {
    this.element.innerHTML = createFooterHTML(props, this.ui);
    const checkbox = this.element.querySelector<HTMLInputElement>(
      '.vfs-node-list__footer-checkbox'
    );
    if (checkbox) checkbox.indeterminate = props.selectionStatus === 'partial';
  }
}
