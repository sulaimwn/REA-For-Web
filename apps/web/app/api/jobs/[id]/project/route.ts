import { uploadProjectResponse } from '../../../../../lib/upload-project-response';
import {
  jobToken,
  uploadError,
  uploads,
} from '../../../../../lib/uploads-server';
import { preflight, shared } from '../../../../../lib/upload-sharing';
export const runtime = 'nodejs';
export { preflight as OPTIONS };
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params,
      stream = await uploads().project(id, jobToken(request));
    return shared(request, uploadProjectResponse(stream));
  } catch (error) {
    return shared(request, uploadError(error));
  }
}
