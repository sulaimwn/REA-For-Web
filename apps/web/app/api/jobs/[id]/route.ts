import { jobToken, uploadError, uploads } from '../../../../lib/uploads-server';
import { preflight, shared } from '../../../../lib/upload-sharing';
export const runtime = 'nodejs';
export { preflight as OPTIONS };
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    return shared(request, Response.json(await uploads().status(id, jobToken(request)), {
      headers: { 'Cache-Control': 'no-store' },
    }));
  } catch (error) {
    return shared(request, uploadError(error));
  }
}
