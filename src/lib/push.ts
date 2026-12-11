import { api } from "./api";

/**
 * Browser side of push notifications. Android Chrome and desktop browsers
 * support it in a normal tab; iPhone only once the dashboard is added to the
 * Home Screen (iOS 16.4+) — in a Safari tab this reports unsupported.
 */
export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** VAPID keys are base64url; the browser wants raw bytes. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** The server's public key, or null when notifications aren't configured there. */
export async function serverPublicKey(): Promise<string | null> {
  const { publicKey } = await api.get<{ publicKey: string | null }>("/notifications/public-key");
  return publicKey;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Ask permission, subscribe this device, and register it for the signed-in user. */
export async function enablePush(): Promise<void> {
  const publicKey = await serverPublicKey();
  if (!publicKey) throw new Error("Notifications aren't set up on the server yet.");
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Notifications are blocked. Allow them for this site in the browser settings.");
  }
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  await api.post("/notifications/subscribe", subscription.toJSON());
}

/** Stop notifications on this device (also run on logout, so a shared phone stops getting them). */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api.post("/notifications/unsubscribe", { endpoint: subscription.endpoint }).catch(() => {});
  await subscription.unsubscribe();
}
