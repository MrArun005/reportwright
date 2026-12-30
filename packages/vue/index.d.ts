import type { DefineComponent } from 'vue';
import type { ViewerOptions } from '@reportleaf/viewer';
import type { DesignerOptions } from '@reportleaf/viewer/designer';

export const ReportLeafViewer: DefineComponent<{ options: ViewerOptions }>;
export const ReportLeafDesigner: DefineComponent<{ options: DesignerOptions }>;

