import { useEffect, useState } from "react";
import { BOOKING_REQUESTS_CHANGED, countBookingRequests } from "../api/bookingRequests";

const POLL_MS = 60_000;

/**
 * RSV-07 criterio 2: how many online requests wait for the salon's answer, for the menu counter.
 * Only asked when `enabled` (administrator with the ONLINE_BOOKING flag); any failure counts as 0:
 * a counter never gets in the way of the app.
 */
export function useBookingRequestCount(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setCount(0);
      return;
    }
    let cancelled = false;
    const load = () => {
      countBookingRequests()
        .then((n) => {
          if (!cancelled) setCount(n);
        })
        .catch(() => {
          if (!cancelled) setCount(0);
        });
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(BOOKING_REQUESTS_CHANGED, load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(BOOKING_REQUESTS_CHANGED, load);
    };
  }, [enabled]);
  return count;
}
