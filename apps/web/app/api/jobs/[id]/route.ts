import {
  jobToken,
  preflight,
  shared,
  uploadError,
  uploads,
} from '../../../../lib/uploads-server';
export const runtime = 'nodejs';
export { preflight as OPTIONS };
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    // Whether someone else uploaded the same file before is nobody's business. The operator's own tool still sees it.
    const { cacheHit: _, ...status } = await uploads().status(id, jobToken(request));
    return shared(request, Response.json(status, {
      headers: { 'Cache-Control': 'no-store' },
    }));
  } catch (error) {
    return shared(request, uploadError(error));
  }
}
