import { preflight, shared } from '../../../lib/upload-sharing';
import {
  authorizeAdmission,
  uploadError,
  uploadIdentity,
  uploadJson,
  uploads,
} from '../../../lib/uploads-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export { preflight as OPTIONS };
/** What this visitor may still upload. The main site also uses it to tell whether it can upload here directly. */
export async function GET(request: Request) {
  try {
    return shared(request, Response.json(await uploads().limits(uploadIdentity(request)), { headers: { 'Cache-Control': 'no-store' } }));
  } catch (error) {
    return shared(request, uploadError(error));
  }
}
export async function POST(request: Request) {
  try {
    const admission = await authorizeAdmission(request);
    return shared(request, Response.json(await uploads().create(await uploadJson(request), admission.identity, admission.owner), {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    }));
  } catch (error) {
    return shared(request, uploadError(error));
  }
}
