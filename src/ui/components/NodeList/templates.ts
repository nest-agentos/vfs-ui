import { defaultPresentation } from '../../../contracts/presentation';
import { FILE_BROWSER_ICONS } from '../../../utils/icons';
/**
 * @file vfs-ui/ui/components/NodeList/templates.ts
 * @desc HTML templates for popovers, inputs, footers, and settings.
 */
import { escapeHTML } from '../../../utils/local';
import type { UISettings, MenuItem } from '../../../contracts/types';
import type { FooterProps } from './Footer';

export const createItemInputHTML = (creating: {
  type: 'file' | 'directory';
}, ui = defaultPresentation): string => {
  const isDir = creating.type === 'directory';
  return `
    <div class="vfs-node-list__item-creator" data-type="${creating.type}">
      <span class="vfs-node-list__item-creator-icon">${ui.fileIcon('', isDir)}</span>
      <input type="text" class="vfs-node-list__item-creator-input" placeholder="${isDir ? '目录名 或 路径/目录名...' : '文件名 或 路径/文件名...'}" data-action="create-input" />
    </div>`;
};

export const createContextMenuHTML = (items: MenuItem[]): string => {
  if (!items?.length) return '';
  const compact = items.every(item => item.type === 'separator' || item.iconOnly && item.iconHTML);
  return `<div class="vfs-context-menu${compact ? ' vfs-context-menu--icons' : ''}"><ul>${items
    .map(item =>
      item.type === 'separator'
        ? '<li class="vfs-context-menu__separator"></li>'
        : `<li><button type="button"${item.danger ? ' class="is-danger"' : ''} data-action="${escapeHTML(item.id)}" aria-label="${escapeHTML(item.label)}" title="${escapeHTML(item.label)}" ${item.disabled ? 'disabled' : ''}>${item.iconHTML || ''}${item.iconOnly && item.iconHTML ? '' : `<span>${escapeHTML(item.label)}</span>`}</button></li>`
    )
    .join('')}</ul></div>`;
};

const bulkIcons: Record<string, string> = {'bulk-move': FILE_BROWSER_ICONS.move, 'bulk-delete': FILE_BROWSER_ICONS.delete, 'bulk-archive': FILE_BROWSER_ICONS.archive};

export const createFooterHTML = ({selectionStatus, selectedCount, isReadOnly, selectionMode, actions}: FooterProps,
  ui = defaultPresentation): string => {
  if (isReadOnly || !selectionMode && selectedCount <= 1) return '';
  const selectAll = escapeHTML(ui.t(selectionStatus === 'all' ? 'vfs.selection.clearAll' : 'vfs.selection.selectAll'));
  const cancel = escapeHTML(ui.t('vfs.selection.cancel'));
  const count = escapeHTML(ui.t('vfs.selection.count', {count: selectedCount}));
  const buttons = actions.map(({id, label, iconHTML, danger, disabled}) => {
    const name = escapeHTML(label), icon = iconHTML || bulkIcons[id];
    return `<button type="button" class="vfs-node-list__bulk-bar-btn${danger || id === 'bulk-delete' ? ' vfs-node-list__bulk-bar-btn--danger' : ''}"
      data-action="${escapeHTML(id)}" title="${name}" aria-label="${name}" ${disabled ? 'disabled hidden' : ''}>${icon || name}</button>`;
  }).join('');

  return `
    <div class="vfs-node-list__bulk-bar">
      <div class="vfs-node-list__bulk-bar-info">
        <input type="checkbox" class="vfs-node-list__footer-checkbox" data-action="toggle-select-all"
          title="${selectAll}" aria-label="${selectAll}" ${selectionStatus === 'all' ? 'checked' : ''}>
        <span>${count}</span>
        <button type="button" data-action="deselect-all" class="vfs-node-list__bulk-bar-btn--text">${cancel}</button>
      </div>
      <div class="vfs-node-list__bulk-bar-actions">
        ${buttons}
      </div>
    </div>`;
};

export const createSettingsPopoverHTML = (settings: UISettings, showSorting = true): string => {
  const btn = (group: keyof UISettings, value: string, label: string) =>
    `<button data-value="${value}" class="vfs-settings-popover__option-btn ${settings[group] === value ? 'is-active' : ''}">${label}</button>`;

  const chk = (key: 'summary' | 'tags' | 'badges', label: string) => {
    const settingKey =
      `show${key.charAt(0).toUpperCase() + key.slice(1)}` as keyof UISettings;
    return `<label class="vfs-settings-popover__checkbox-label"><input type="checkbox" data-key="${key}" ${settings[settingKey] ? 'checked' : ''}> ${label}</label>`;
  };

  return `
    <div class="vfs-settings-popover">
      ${showSorting ? `<div class="vfs-settings-popover__title">排序方式</div>
      <div class="vfs-settings-popover__group" data-setting="sortBy">${btn('sortBy', 'lastModified', '修改时间')}${btn('sortBy', 'title', '标题')}</div>` : ''}
      <div class="vfs-settings-popover__title">显示密度</div>
      <div class="vfs-settings-popover__group" data-setting="density">${btn('density', 'comfortable', '舒适')}${btn('density', 'compact', '紧凑')}</div>
      <div class="vfs-settings-popover__title">显示内容</div>
      <div class="vfs-settings-popover__checkbox-group" data-setting="show">${chk('summary', '显示摘要')}${chk('tags', '显示标签')}${chk('badges', '显示元数据')}</div>
    </div>`;
};
