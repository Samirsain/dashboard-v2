import webpush from "web-push";
import { env, hasPushCredentials } from "../config/env";
import { getSupabase } from "../config/supabase";
import { AppError } from "../utils/AppError";
import { logger } from "../utils/logger";

const TABLE = "push_subscriptions";

export interface PushMessage {
  title: string;
  body: string;
  /** Page to open when the notification is tapped, e.g. "/workflow". */
  url?: string;
}

export interface BrowserSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

let vapidSet = false;
function ready(): boolean {
  if (!hasPushCredentials()) return false;
  if (!vapidSet) {
    webpush.setVapidDetails(env.push.subject, env.push.publicKey!, env.push.privateKey!);
    vapidSet = true;
  }
  return true;
}

async function send(userIds: string[], message: PushMessage): Promise<number> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (!ready() || ids.length === 0) return 0;

  const { data, error } = await getSupabase().from(TABLE).select("*").in("user_id", ids);
  if (error) throw new AppError(`Failed to read push subscriptions: ${error.message}`);

  const payload = JSON.stringify(message);
  let delivered = 0;
  await Promise.all(
    (data ?? []).map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 12 * 60 * 60 }
        );
        delivered++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410: the browser dropped this subscription (uninstalled, cleared data). Forget it.
        if (status === 404 || status === 410) {
          await getSupabase().from(TABLE).delete().eq("endpoint", row.endpoint);
        } else {
          logger.warn({ err, userId: row.user_id }, "Push notification failed");
        }
      }
    })
  );
  return delivered;
}

export const pushService = {
  /** The VAPID public key the browser needs to subscribe, or null when push is off. */
  publicKey(): string | null {
    return ready() ? env.push.publicKey! : null;
  },

  /** Saves this device for `userId`. A device that was someone else's moves to the new user. */
  async subscribe(userId: string, sub: BrowserSubscription): Promise<void> {
    const { error } = await getSupabase().from(TABLE).upsert(
      {
        endpoint: sub.endpoint,
        user_id: userId,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        created_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );
    if (error) throw new AppError(`Failed to save push subscription: ${error.message}`);
  },

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    const { error } = await getSupabase().from(TABLE).delete().eq("endpoint", endpoint).eq("user_id", userId);
    if (error) throw new AppError(`Failed to remove push subscription: ${error.message}`);
  },

  /** Sends now and reports how many devices got it — for the test button and the daily summary. */
  send,

  /**
   * Fire-and-forget: a notification that fails must never fail the action
   * that caused it (creating a task, approving leave...), so errors are only logged.
   */
  notify(userIds: string[], message: PushMessage): void {
    send(userIds, message).catch((err) => logger.warn({ err }, "Push notify failed"));
  },
};
