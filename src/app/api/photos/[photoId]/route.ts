import { NotFoundError } from "@/server/errors";
import { authorizePhoto, readAuthorizedPhoto } from "@/server/photos";
import { getCurrentUser } from "@/server/session";

/**
 * Photo ids never change meaning (replacing a photo makes a new id), so the id is a strong ETag.
 * `no-cache` makes the browser ask every time: on a shared phone, the next person signed in must
 * pass the permission check before a cached copy is reused (a 304 only after authorizing).
 */
const CACHE_CONTROL = "private, no-cache";

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** If-None-Match is `*` or a comma-separated list of (possibly weak) ETags. */
function matches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(",").some((tag) => {
    const t = tag.trim();
    return t === "*" || t.replace(/^W\//, "") === etag;
  });
}

export async function GET(request: Request, ctx: { params: Promise<{ photoId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return notFound();
  const { photoId } = await ctx.params;
  try {
    const photo = await authorizePhoto(user.id, photoId);
    const etag = `"${photoId}"`;
    const headers = { ETag: etag, "Cache-Control": CACHE_CONTROL, "X-Content-Type-Options": "nosniff" };
    if (matches(request.headers.get("If-None-Match"), etag)) return new Response(null, { status: 304, headers });
    const stream = await readAuthorizedPhoto(photo);
    return new Response(stream, { headers: { ...headers, "Content-Type": "image/webp" } });
  } catch (err) {
    if (err instanceof NotFoundError) return notFound();
    throw err;
  }
}
