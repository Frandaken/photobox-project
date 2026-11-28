import { useEffect, useState } from "react";
import { createLogger } from "../utils/logger.js";

const log = createLogger("Network");

/**
 * useOnlineStatus
 * Memantau status konektivitas jaringan perangkat kiosk.
 */
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => {
      log.info("Network connectivity restored (online)");
      setIsOnline(true);
    };
    const handleOffline = () => {
      log.warn("Network connectivity lost (offline)");
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}
