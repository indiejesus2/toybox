import { NotFoundError } from "@/server/errors";
import { openPhoto } from "@/server/photos";
import { getCurrentUser } from "@/server/session";

const notFound = () => new Response(null, { status: 404 });

export async function GET(_request: Request, ctx: { params: Promise<{ photoId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return notFound();
  const { photoId } = await ctx.params;
  try {
    const stream = await openPhoto(user.id, photoId);
    return new Response(stream, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return notFound();
    throw err;
  }
}
