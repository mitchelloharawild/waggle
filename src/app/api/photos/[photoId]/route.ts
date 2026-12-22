/** GET and DELETE /api/photos/{id}. The group comes in the X-Group header, so the address alone opens nothing. */
import { handle } from "@/lib/integrations/api";
import { deletePhoto, readPhoto } from "@/lib/services/photos";

type Context = RouteContext<"/api/photos/[photoId]">;

export async function GET(request: Request, ctx: Context) {
  return handle(async () => {
    const { photoId } = await ctx.params;
    const data = await readPhoto(request.headers.get("x-group") ?? "", photoId, new URL(request.url).searchParams.has("thumb"));
    return new Response(new Uint8Array(data), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" },
    });
  });
}

export async function DELETE(request: Request, ctx: Context) {
  return handle(async () => {
    const { photoId } = await ctx.params;
    await deletePhoto(request.headers.get("x-group") ?? "", photoId);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  });
}
