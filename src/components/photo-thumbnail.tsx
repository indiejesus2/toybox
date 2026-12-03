/**
 * A 64px square photo. Plain <img>, not next/image: /api/photos needs the viewer's session cookie,
 * which the image optimizer wouldn't send.
 */
export function PhotoThumbnail({ src, alt }: { src: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private photo; the optimizer can't pass the session cookie
    <img src={src} alt={alt} width={64} height={64} loading="lazy" className="size-16 shrink-0 rounded-lg object-cover" />
  );
}

export function photoUrl(photoId: string): string {
  return `/api/photos/${photoId}`;
}
