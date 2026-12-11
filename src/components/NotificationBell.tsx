"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { currentSubscription, disablePush, enablePush, pushSupported, serverPublicKey } from "@/lib/push";

/**
 * Turns phone/desktop notifications on or off for this device. Hidden when the
 * browser can't do push (e.g. iPhone Safari outside the installed app) or the
 * server has no VAPID keys yet.
 */
export default function NotificationBell({ className = "" }: { className?: string }) {
  const [state, setState] = useState<"hidden" | "off" | "on">("hidden");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported()) return;
    let cancelled = false;
    Promise.all([serverPublicKey(), currentSubscription()])
      .then(([key, sub]) => {
        if (!cancelled && key) setState(sub ? "on" : "off");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === "hidden") return null;

  async function toggle() {
    setBusy(true);
    try {
      if (state === "on") {
        await disablePush();
        setState("off");
      } else {
        await enablePush();
        setState("on");
        await api.post("/notifications/test").catch(() => {});
      }
    } catch (err) {
      window.alert(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't change notifications.");
    } finally {
      setBusy(false);
    }
  }

  const label = state === "on" ? "Notifications on — tap to turn off" : "Turn on notifications";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-label={label}
      aria-pressed={state === "on"}
      title={label}
      className={`flex h-11 w-11 items-center justify-center text-on-surface disabled:opacity-40 ${className}`}
    >
      <span aria-hidden="true" className="material-symbols-outlined">
        {state === "on" ? "notifications_active" : "notifications_off"}
      </span>
    </button>
  );
}
