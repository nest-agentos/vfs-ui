import type {ListNavigationLink} from '../../../contracts/components';
import type {ActionRunner} from '../../../interaction/ActionRunner';
import {formatDisplayLabel} from '../../../utils/display-label';
import type {ParsedSearchQuery} from './NodeListState';

export class NavigationLinks {
    private readonly rows: Array<{row: HTMLElement; link: HTMLAnchorElement; label: string; resourceId?: string}>;

    constructor(links: readonly ListNavigationLink[], actions: ActionRunner) {
        this.rows = links.map(entry => createRow(entry, actions));
    }

    render(container: HTMLElement, query: ParsedSearchQuery, focused?: Element | null): void {
        const matching = this.match(query);
        container.prepend(...matching.map(({row}) => row));
        matching.find(({link}) => link === focused)?.link.focus({preventScroll: true});
    }

    firstResource(query: ParsedSearchQuery): string | undefined {
        return this.match(query).find(row => row.resourceId)?.resourceId;
    }

    setActiveResource(id: string | null): void {
        for (const {link, resourceId} of this.rows) {
            if (resourceId && id === resourceId) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        }
    }

    private match(query: ParsedSearchQuery) {
        if (query.tagQueries.length || query.typeQueries.length) return [];
        return this.rows.filter(({label}) => query.textQueries.every(part => label.includes(part)));
    }
}

function createRow(entry: ListNavigationLink, actions: ActionRunner) {
    const row = document.createElement('div'), link = document.createElement('a');
    row.className = 'vfs-node-item__main-row';
    link.className = 'vfs-node-item__content vfs-node-list__link';
    link.href = entry.href;
    if (entry.icon) {
        const icon = document.createElement('span');
        icon.className = 'vfs-node-item__icon'; icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = entry.icon; link.append(icon);
    }
    const label = document.createElement('span');
    label.className = 'vfs-node-item__title'; label.textContent = formatDisplayLabel(entry.label);
    label.title = entry.label; link.setAttribute('aria-label', entry.label); link.append(label);
    link.addEventListener('click', event => {
        event.stopPropagation();
        if (!entry.open || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void actions.run(`navigation-link:${entry.href}`, entry.open).catch(() => {});
    });
    row.append(link);
    return {row, link, label: entry.label.toLowerCase(), resourceId: entry.resourceId};
}
