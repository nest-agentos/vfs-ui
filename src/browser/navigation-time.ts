import {formatCalendarDate} from '@nestos/ui-common';
import {createPresentation, type VFSPresentationOptions} from '../contracts/presentation';
import type {NodePresentation} from '../contracts/types';

export function formatNavigationTimestamp(date: Date, locale?: string, today = new Date()) {
  const clock: Intl.DateTimeFormatOptions = {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'};
  const day: Intl.DateTimeFormatOptions = {month: 'short', day: 'numeric', ...clock};
  const full: Intl.DateTimeFormatOptions = {year: 'numeric', ...day};
  const fields = date.toDateString() === today.toDateString() ? clock : date.getFullYear() === today.getFullYear() ? day : full;
  return {text: formatCalendarDate(date, locale, fields), title: formatCalendarDate(date, locale, full)};
}

const MIN_VALID_TIMESTAMP = Date.UTC(2000, 0, 1);

export function navigationTimeDetails(times: {createdAt?: string | number; modifiedAt?: string | number},
  options?: VFSPresentationOptions, display?: {missingText?: string; modifiedLabel?: string}): NonNullable<NodePresentation['subtitleDetails']> {
  const ui = createPresentation(options);
  const fields = [
    [times.createdAt, 'workbench.created', 'calendar', false],
    [times.modifiedAt, 'workbench.modified', 'clock', true],
  ] as const;
  return fields.flatMap(([value, label, icon, relative]) => {
    const date = new Date(value ?? NaN);
    const caption = relative && display?.modifiedLabel ? display.modifiedLabel : ui.t(label);
    if (!(date.getTime() >= MIN_VALID_TIMESTAMP)) return display?.missingText === undefined ? [] :
      [{text: display.missingText, title: display.missingText, label: caption, icon: ui.icon(icon)}];
    return [{...formatNavigationTimestamp(date, ui.locale), label: caption, icon: ui.icon(icon), relative, dateTime: date.toISOString()}];
  });
}
