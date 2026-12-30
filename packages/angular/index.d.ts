import type { ViewerOptions, ViewerHandle } from '@reportleaf/viewer';
import type { DesignerOptions, DesignerHandle } from '@reportleaf/viewer/designer';

/** Register <reportleaf-viewer> and <reportleaf-designer>. Use them with CUSTOM_ELEMENTS_SCHEMA. */
export function defineReportLeafElements(): void;

export interface ReportLeafViewerElement extends HTMLElement { options: ViewerOptions }
export interface ReportLeafDesignerElement extends HTMLElement { options: DesignerOptions }
export interface ReportLeafReadyEvent<H> extends CustomEvent<H> {}
export type { ViewerHandle, DesignerHandle };

declare global {
  interface HTMLElementTagNameMap {
    'reportleaf-viewer': ReportLeafViewerElement;
    'reportleaf-designer': ReportLeafDesignerElement;
  }
}
