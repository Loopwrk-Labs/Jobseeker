export interface CvDoc { name: string; contact: string; headline: string; summary: string[]; links: { t: string; url: string }[]; sections: { title: string; lines: string[] }[] }
export function parse(md: string): CvDoc;
export function buildCvPdf(md: string, opts?: Record<string, unknown>): Promise<Uint8Array>;
