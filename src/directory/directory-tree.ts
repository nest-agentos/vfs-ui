import type { DirectoryEntry } from './directory-list';

interface DirectoryTreeRow {
    entry: DirectoryEntry;
    depth: number;
    expanded?: boolean;
}

export function directoryTreeRows(entries: DirectoryEntry[], collapsed: ReadonlySet<string>): DirectoryTreeRow[] {
    if (!entries.some(entry => entry.parentId)) return entries.map(entry => ({entry, depth: 0}));
    const ids = new Set(entries.map(entry => entry.id));
    const roots: DirectoryEntry[] = [];
    const children = new Map<string, DirectoryEntry[]>();
    for (const entry of entries) {
        const parent = entry.parentId;
        if (!parent || parent === entry.id || !ids.has(parent)) {
            roots.push(entry);
            continue;
        }
        const group = children.get(parent) ?? [];
        group.push(entry);
        children.set(parent, group);
    }
    const rows: DirectoryTreeRow[] = [];
    const visited = new Set<string>();
    const visit = (entry: DirectoryEntry, depth: number, visible: boolean) => {
        if (visited.has(entry.id)) return;
        visited.add(entry.id);
        const group = children.get(entry.id)?.filter(child => !visited.has(child.id));
        const expanded = group?.length ? !collapsed.has(entry.id) : undefined;
        if (visible) rows.push({entry, depth, expanded});
        for (const child of group ?? []) visit(child, depth + 1, visible && !!expanded);
    };
    for (const root of roots) visit(root, 0, true);
    // Preserve entries from malformed parent cycles.
    for (const entry of entries) visit(entry, 0, true);
    return rows;
}
