"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Download, WifiOff } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const onlineStore = {
  subscribe(cb: () => void) {
    window.addEventListener("online", cb);
    window.addEventListener("offline", cb);
    return () => {
      window.removeEventListener("online", cb);
      window.removeEventListener("offline", cb);
    };
  },
  getSnapshot: () => navigator.onLine,
  getServerSnapshot: () => true,
};

/** Registers the service worker + provides install button */
export function PwaProvider() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const online = useSyncExternalStore(onlineStore.subscribe, onlineStore.getSnapshot, onlineStore.getServerSnapshot);
  const offline = !online;

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setInstallEvent(null);
  };

  return (
    <>
      {offline && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex justify-center p-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-amber-500 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
            <WifiOff className="h-3.5 w-3.5" /> Offline - showing cached data
          </span>
        </div>
      )}
      {installEvent && (
        <Button
          variant="outline"
          size="sm"
          onClick={install}
          className="hidden h-9 gap-1.5 sm:inline-flex"
          title="Install Arceus CRM as an app"
        >
          <Download className="h-4 w-4" /> Install app
        </Button>
      )}
    </>
  );
}

/** Requests notification permission (called from reminders UI) */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const perm = await Notification.requestPermission();
  return perm === "granted";
}

/** Fires a reminder notification through the service worker (falls back to in-page) */
export function pushReminderNotification(title: string, body: string) {
  if ("Notification" in window && Notification.permission === "granted") {
    navigator.serviceWorker?.ready
      .then((reg) => reg.active?.postMessage({ type: "SHOW_NOTIFICATION", title, body }))
      .catch(() => {
        new Notification(title, { body, icon: "/icon-192.png" });
      });
  }
}
