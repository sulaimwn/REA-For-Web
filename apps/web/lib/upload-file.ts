import { OFFLINE, refusal, saidBy, UploadError } from './upload-error.ts';

/** Sends the file's bytes, reporting how many have gone. Only a successful answer counts as arrived. */
export function uploadFile(
  url: string, headers: Record<string, string>, file: File, signal: AbortSignal,
  onProgress: (loaded: number, total: number) => void,
  createRequest: () => XMLHttpRequest = () => new XMLHttpRequest(),
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const request = createRequest();
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', cancel);
      request.onload = request.onerror = request.onabort = request.ontimeout = null;
      request.upload.onprogress = null;
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => {
      request.abort();
      finish(signal.reason ?? new DOMException('Upload cancelled.', 'AbortError'));
    };
    try {
      request.open('PUT', url);
      request.timeout = 10 * 60 * 1000;
      for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
      request.upload.onprogress = (event) => onProgress(Math.min(file.size, Math.max(0, event.loaded)), file.size);
      request.onload = () => {
        if (request.status >= 200 && request.status < 300) finish();
        else finish(refusal(request.status, saidBy(request.responseText ?? '')));
      };
      request.onerror = () => finish(new UploadError(OFFLINE, null));
      request.ontimeout = () => finish(new UploadError('The file took too long to arrive. Try again on a faster connection.', null, true));
      request.onabort = () => finish(new DOMException('Upload cancelled.', 'AbortError'));
      signal.addEventListener('abort', cancel, { once: true });
      request.send(file);
    } catch (error) { finish(error); }
  });
}
