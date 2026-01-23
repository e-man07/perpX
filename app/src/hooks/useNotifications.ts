"use client";

import { useCallback, useEffect, useState } from "react";

interface NotificationOptions {
  title: string;
  body: string;
  icon?: string;
  tag?: string;
}

export function useNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [notifiedPositions, setNotifiedPositions] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermission(Notification.permission);
    }
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return false;
    }

    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result === "granted";
    } catch {
      return false;
    }
  }, []);

  const showNotification = useCallback(
    ({ title, body, icon, tag }: NotificationOptions) => {
      if (permission !== "granted") {
        return null;
      }

      try {
        const notification = new Notification(title, {
          body,
          icon: icon || "/favicon.ico",
          tag,
          requireInteraction: true,
        });

        // Auto close after 10 seconds
        setTimeout(() => notification.close(), 10000);

        return notification;
      } catch {
        return null;
      }
    },
    [permission]
  );

  const notifyLiquidationRisk = useCallback(
    (positionId: string, marketId: string, distanceToLiq: number) => {
      // Don't spam - only notify once per position until it's safe again
      const key = `${positionId}-danger`;
      if (notifiedPositions.has(key)) {
        return;
      }

      showNotification({
        title: "⚠️ Liquidation Warning!",
        body: `Your ${marketId} position is ${distanceToLiq.toFixed(1)}¢ from liquidation. Add margin or close now.`,
        tag: key,
      });

      setNotifiedPositions((prev) => new Set(prev).add(key));
    },
    [showNotification, notifiedPositions]
  );

  const clearNotificationState = useCallback((positionId: string) => {
    setNotifiedPositions((prev) => {
      const next = new Set(prev);
      next.delete(`${positionId}-danger`);
      return next;
    });
  }, []);

  return {
    permission,
    requestPermission,
    showNotification,
    notifyLiquidationRisk,
    clearNotificationState,
    isSupported: typeof window !== "undefined" && "Notification" in window,
  };
}
