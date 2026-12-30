import type { CSSProperties, ForwardRefExoticComponent, ReactElement, RefAttributes } from 'react';
import type { ViewerOptions, ViewerHandle } from '@reportleaf/viewer';
import type { DesignerOptions, DesignerHandle } from '@reportleaf/viewer/designer';

interface Common { className?: string; style?: CSSProperties }
/** onReady gets the handle (the ref gets it too); the viewer's own onReady(error) is not passed through this wrapper */
export interface ReportLeafViewerProps extends Omit<ViewerOptions, 'onReady'>, Common { onReady?: (handle: ViewerHandle) => void; /** the viewer did not load (its element shows the message) */ onError?: (error: unknown) => void }
export interface ReportLeafDesignerProps extends DesignerOptions, Common { onReady?: (handle: DesignerHandle) => void; onError?: (error: unknown) => void }

/** A ref gets the ViewerHandle once the viewer is mounted (null after it unmounts). */
export const ReportLeafViewer: ForwardRefExoticComponent<ReportLeafViewerProps & RefAttributes<ViewerHandle>>;
export function ReportLeafDesigner(props: ReportLeafDesignerProps): ReactElement;

