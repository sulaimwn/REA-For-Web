// Browser-safe API contracts. Analysis facts remain StudioProject.
export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;
export const UPLOAD_TTL_SECONDS = 24 * 60 * 60;
/** A finished map goes this long after it was last asked for: a job can read it for a day, and then nobody can. */
export const RESULT_TTL_SECONDS = UPLOAD_TTL_SECONDS + 60 * 60;
export const SIGNED_UPLOAD_SECONDS = 10 * 60;
// Filename aliases share a parser: .so/.elf and .dylib/.macho.
export const UPLOAD_KINDS = ['asar', 'exe', 'dll', 'apk', 'elf', 'macho'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
export const UPLOAD_EXTENSIONS = ['asar', 'exe', 'dll', 'apk', 'elf', 'so', 'macho', 'dylib'] as const;
export const UPLOAD_ACCEPT = UPLOAD_EXTENSIONS.map((extension) => `.${extension}`).join(',');
export const UPLOAD_FILE_ERROR = 'Choose an .asar, .exe, .dll, .apk, .elf, .so, .macho or .dylib file up to 512 MB.';
export function uploadKind(name: string): UploadKind | null {
  const extension = /\.(asar|exe|dll|apk|elf|so|macho|dylib)$/iu.exec(name)?.[1]?.toLowerCase();
  if (extension === 'so') return 'elf';
  if (extension === 'dylib') return 'macho';
  return (extension as UploadKind | undefined) ?? null;
}
export type UploadRequest = { name: string; bytes: number; sha256: string };
export type UploadTicket = {
  jobId: string;
  jobToken: string;
  uploadUrl: string;
  headers: Record<string, string>;
  expiresAt: string;
};
/** What a visitor may still upload. Asking doesn't use anything up. */
export type UploadLimits = {
  /** Uploads one network gets a day (UTC), or null when nobody is counting. */
  perDay: number | null;
  left: number | null;
  /** Which count runs out first: this network's for the hour or the day, or everyone's for the day or the month. Older servers don't say. */
  by?: 'hour' | 'network' | 'site' | 'month';
  /** The bot check's public key, when the server uses one. */
  siteKey: string | null;
};
/** Why an analysis stopped. `server` is anything that's this service's fault and not the file's. */
export type FailureCode =
  | 'timeout' | 'invalid_input' | 'input_limit_exceeded' | 'output_limit_exceeded' | 'out_of_memory'
  | 'analysis_failed' | 'upload_expired' | 'storage_unavailable' | 'progress_unavailable' | 'server';
export type JobStatus = {
  jobId: string;
  /** The authorized job's own filename; never taken from the shared result cache. */
  uploadName?: string;
  status: 'awaiting-upload' | 'queued' | 'running' | 'succeeded' | 'failed';
  progress?: { phase: string; message: string };
  /** While queued: how many apps are read before this one, the one being read now included. */
  ahead?: number;
  projectId?: string;
  cacheHit?: boolean;
  error?: string;
  errorCode?: FailureCode;
};
export class PipelineError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'PipelineError';
  }
}
export function validateUpload(value: unknown): UploadRequest {
  const v = value as Partial<UploadRequest> | null;
  if (
    !v ||
    typeof v.name !== 'string' ||
    v.name.length > 200 ||
    !uploadKind(v.name) ||
    /[\x00-\x1f/\\]/u.test(v.name) ||
    !Number.isSafeInteger(v.bytes) ||
    (v.bytes ?? 0) < 1 ||
    (v.bytes ?? Infinity) > MAX_UPLOAD_BYTES ||
    typeof v.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(v.sha256)
  ) {
    throw new PipelineError(400, UPLOAD_FILE_ERROR);
  }
  return { name: v.name, bytes: v.bytes as number, sha256: v.sha256 };
}
export function validateJobId(id: string): string {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(id))
    throw new PipelineError(404, 'Job not found.');
  return id;
}
