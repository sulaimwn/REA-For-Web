import { uploadProjectResponse } from '../../../../../lib/upload-project-response';
import {
  jobToken,
  uploadError,
  uploads,
} from '../../../../../lib/uploads-server';
export const runtime = 'nodejs';
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params,
      stream = await uploads().project(id, jobToken(request));
    return uploadProjectResponse(stream);
  } catch (error) {
    return uploadError(error);
  }
}
