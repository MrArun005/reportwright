import type { ViewerOptions, ViewerHandle } from '@reportleaf/viewer';
import type { DesignerOptions, DesignerHandle } from '@reportleaf/viewer/designer';

/** Same shape as Svelte's Action (no svelte import needed). */
export interface ReportLeafAction<O> {
  (node: HTMLElement, options: O): { update?: (options: O) => void; destroy?: () => void };
}
export const reportLeafViewer: ReportLeafAction<ViewerOptions & { onReady?: (handle: ViewerHandle) => void; /** the viewer did not load (its element shows the message) */ onError?: (error: unknown) => void }>;
export const reportLeafDesigner: ReportLeafAction<DesignerOptions & { onReady?: (handle: DesignerHandle) => void; onError?: (error: unknown) => void }>;

