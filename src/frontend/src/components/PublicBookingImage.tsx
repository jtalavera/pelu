import { useState } from "react";
import { cn } from "@design-system";

/**
 * A picture of the public booking page (the salon's logo, a professional's photo). It is served by
 * the public API, so when it cannot be loaded (a corrupt upload, the salon turned bookings off in
 * between) the page shows the fallback instead of a broken image.
 */
export function PublicBookingImage({
  src,
  alt,
  className,
  fallback,
  testId,
}: {
  src: string;
  alt: string;
  className?: string;
  fallback: React.ReactNode;
  testId?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={cn("shrink-0 object-cover", className)}
      data-testid={testId}
      onError={() => setFailed(true)}
    />
  );
}
