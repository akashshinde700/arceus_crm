"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Download, RefreshCw, Share, WifiOff, X, PlusSquare } from "lucide-react";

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

const IOS_HINT_KEY = "pulsecrm-ios-install-dismissed";

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}
function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // iOS Safari proprietary
    (typeof navigator !== "undefined" && navigator.standalone === true)
  );
}

/**
 * Registers the service worker, drives the update lifecycle (banner + reload),
 * offers install (Android/desktop) and Add-to-Home-Screen instructions (iOS).
 */
export function PwaProvider() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);
  const online = useSyncExternalStore(onlineStore.subscribe, onlineStore.getSnapshot, onlineStore.getServerSnapshot);
  const offline = !online;

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Track whether this page was already controlled by an SW before we
    // register - the first install (claim) must NOT force a page reload.
    let hadController = !!navigator.serviceWorker.controller;
    let reg: ServiceWorkerRegistration | null = null;

    navigator.serviceWorker
      .register("/sw.js")
      .then((r) => {
        reg = r;
        // A waiting worker may exist if the user closed the tab before reloading
        if (r.waiting && navigator.serviceWorker.controller) setUpdateReady(true);
        r.addEventListener("updatefound", () => {
          const next = r.installing;
          if (!next) return;
          next.addEventListener("statechange", () => {
            if (next.state === "installed" && navigator.serviceWorker.controller) {
              setUpdateReady(true);
            }
          });
        });
      })
      .catch(() => {});

    // The waiting SW itself announces updates to every open tab
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "SW_UPDATE_READY") setUpdateReady(true);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);

    const onControllerChange = () => {
      if (hadController) window.location.reload();
      hadController = true;
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // iOS has no install prompt event - show A2HS instructions once
    const iosTimer = setTimeout(() => {
      if (isIos() && !isStandalone() && !localStorage.getItem(IOS_HINT_KEY)) {
        setShowIosHint(true);
      }
    }, 3500);

    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      clearTimeout(iosTimer);
      reg?.removeEventListener?.("updatefound", () => {});
    };
  }, []);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setInstallEvent(null);
  };

  const applyUpdate = () => {
    navigator.serviceWorker?.getRegistration?.().then((r) => {
      r?.waiting?.postMessage({ type: "SKIP_WAITING" });
    });
  };

  const dismissIosHint = () => {
    setShowIosHint(false);
    localStorage.setItem(IOS_HINT_KEY, "1");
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
          className="h-9 gap-1.5 px-2 sm:px-3"
          title="Install Arceus CRM as an app"
          aria-label="Install Arceus CRM as an app"
        >
          <Download className="h-4 w-4" />
          <span className="hidden sm:inline">Install app</span>
        </Button>
      )}

      {updateReady && (
        <div className="fixed bottom-3 left-1/2 z-[99] w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-xl border bg-background/95 p-2 pl-3 shadow-lg backdrop-blur">
            <RefreshCw className="h-4 w-4 shrink-0 text-primary" />
            <p className="min-w-0 flex-1 text-xs font-medium">
              A new version is ready.
              <span className="block text-[11px] font-normal text-muted-foreground">Reload to apply the update.</span>
            </p>
            <Button size="sm" className="h-9 shrink-0" onClick={applyUpdate}>
              Update
            </Button>
          </div>
        </div>
      )}

      {showIosHint && (
        <div className="fixed inset-x-3 bottom-3 z-[98] pb-safe">
          <div className="mx-auto max-w-md rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
            <div className="flex items-start gap-2.5">
              <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold">Install Arceus CRM on your iPhone</p>
                <p className="mt-0.5 text-muted-foreground">
                  Tap <Share className="mx-0.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden /> Share
                  <span className="mx-0.5">&rarr;</span>
                  <span className="font-medium">Add to Home Screen</span> for the full app experience.
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                onClick={dismissIosHint}
                aria-label="Dismiss install hint"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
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
