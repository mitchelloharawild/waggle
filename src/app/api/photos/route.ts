/** POST /api/photos: one picture as the body, its PhotoMeta as JSON in X-Photo and the group in X-Group. */
import { photoMetaSchema } from "@/lib/photos";
import { handle, json, ApiError } from "@/lib/integrations/api";
import { addPhoto, photoLimits } from "@/lib/services/photos";

export async function POST(request: Request) {
  return handle(async () => {
    const size = Number(request.headers.get("content-length"));
    // Checked before the body is read.
    if (!size) throw new ApiError(411, "LENGTH_REQUIRED");
    if (size > photoLimits().maxBytes) throw new ApiError(413, "PHOTO_TOO_LARGE");
    let meta: unknown;
    try {
      meta = JSON.parse(request.headers.get("x-photo") ?? "");
    } catch {
      throw new ApiError(400, "INVALID_JSON");
    }
    const bytes = Buffer.from(await request.arrayBuffer());
    const { photo, duplicate } = await addPhoto(request.headers.get("x-group") ?? "", photoMetaSchema.parse(meta), bytes);
    return json({ id: photo.id, at: new Date().toISOString() }, { status: duplicate ? 200 : 201 });
  });
}
