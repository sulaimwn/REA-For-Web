import { Readable } from 'node:stream';

export function uploadProjectResponse(stored: Readable): Response {
  // Next 16.5 strips Content-Encoding from route responses. Decode the storage
  // format as a stream and let the HTTP server negotiate wire compression.
  const compressed = Readable.toWeb(stored) as ReadableStream<Uint8Array<ArrayBuffer>>;
  return new Response(compressed.pipeThrough(new DecompressionStream('gzip')), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
