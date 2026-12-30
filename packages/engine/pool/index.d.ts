// @reportleaf/engine/pool (Node only): render many reports in parallel on worker threads.
import type { Report } from '../report.js';
export interface PoolRenderOptions {
  /** default pdf */
  format?: 'pdf' | 'xlsx' | 'docx' | 'pptx' | 'csv' | 'html';
  parameters?: Record<string, unknown>;
  /** the data by source name, as render() takes it: { orders: rows } */
  sources?: Record<string, unknown>;
  /** the report's Now() */
  now?: Date;
  baseUrl?: string;
  timeZone?: string;
  timeoutMs?: number;
  /** passed to the exporter: exportPdf's title, pdfa, … */
  options?: Record<string, unknown>;
}
export interface Pool {
  /** the file's bytes; `warnings` on them are the render's (an unknown option rejects) */
  render(definition: Report | object, opts?: PoolRenderOptions): Promise<Uint8Array & { readonly warnings: string[] }>;
  /** stops the workers; renders still waiting are rejected */
  close(): Promise<void>;
  readonly size: number;
  /** renders waiting or running */
  readonly pending: number;
}
/** workers: default the CPU count less one. fontsDir: a folder of the fonts (default @reportleaf/fonts).
 *  heapMB: each worker's heap limit (default 1024). timeoutMs: stop a render past it with status 504 (default 0: no limit). */
export function createPool(opt?: { workers?: number; fontsDir?: string; maxQueue?: number; heapMB?: number; timeoutMs?: number }): Pool;
