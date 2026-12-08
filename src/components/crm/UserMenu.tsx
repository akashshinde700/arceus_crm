"use client";

import { useState } from "react";
import { MemberAvatar } from "@/components/crm/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { AlertCircle, ChevronDown, KeyRound, Loader2, LogOut, MessageCircle } from "lucide-react";
import { WaLinkPanel } from "@/components/crm/WaLinkPanel";

/**
 * Topbar user chip: shows who is signed in, lets them change their
 * password and sign out (clears the server-side session cookie).
 */
export interface UserMenuMember {
  name: string;
  email: string;
  role: string;
  color: string;
}

export function UserMenu({ me }: { me: UserMenuMember | null | undefined }) {
  const { toast } = useToast();
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [waOpen, setWaOpen] = useState(false);

  const logout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // clear the cookie anyway client-side; the middleware will redirect
    }
    // Shared devices: drop cached pages of this user before the next one signs in
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_DATA" });
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.includes("runtime")).map((k) => caches.delete(k)));
      }
    } catch {
      // cache cleanup is best-effort; never block sign-out on it
    }
    // full page load on sign-out: drops in-memory CRM state + cached pages
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  };

  const changePassword = async () => {
    setPwError(null);
    if (!currentPw || !newPw || !confirmPw) {
      setPwError("Please fill in all three fields.");
      return;
    }
    if (newPw.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPw !== confirmPw) {
      setPwError("New password and confirmation do not match.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setPwError(data.error || "Could not change the password.");
        return;
      }
      toast({ title: "Password changed", description: "Use it the next time you sign in." });
      setPwOpen(false);
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
    } catch {
      setPwError("Network error - please try again.");
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="flex h-9 items-center gap-2 rounded-full border bg-background pl-1 pr-2 transition-colors hover:bg-accent"
            aria-label="Account menu"
          >
            <MemberAvatar name={me?.name || "?"} color={me?.color || "#10b981"} size="sm" />
            <span className="hidden max-w-[110px] truncate text-sm font-medium sm:block">
              {me?.name || "..."}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-semibold">{me?.name ?? "Loading..."}</p>
            <p className="truncate text-xs text-muted-foreground">{me?.email ?? ""}</p>
            {me?.role && (
              <Badge variant="outline" className="mt-1.5 text-[10px] uppercase tracking-wide">
                {me.role}
              </Badge>
            )}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setWaOpen(true)}>
            <MessageCircle className="h-4 w-4" /> My WhatsApp
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPwOpen(true)}>
            <KeyRound className="h-4 w-4" /> Change password
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void logout()}
            disabled={loggingOut}
            className="text-rose-600 focus:text-rose-600 dark:text-rose-400"
          >
            <LogOut className="h-4 w-4" /> {loggingOut ? "Signing out..." : "Sign out"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={waOpen} onOpenChange={setWaOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>My WhatsApp</DialogTitle>
            <DialogDescription>
              Link your own WhatsApp number. Your leads then get messages from your number and their replies come to
              your inbox.
            </DialogDescription>
          </DialogHeader>
          {waOpen && <WaLinkPanel endpoint="/api/whatsapp/me" title="My number:" allowUnlink />}
        </DialogContent>
      </Dialog>

      <Dialog open={pwOpen} onOpenChange={setPwOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>Set a new password for your account.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {pwError && (
              <p role="alert" className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600 dark:bg-rose-500/10 dark:text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" /> {pwError}
              </p>
            )}
            <div className="grid gap-2">
              <Label htmlFor="current-pw">Current password</Label>
              <Input id="current-pw" type="password" autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new-pw">New password</Label>
              <Input id="new-pw" type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="confirm-pw">Confirm new password</Label>
              <Input id="confirm-pw" type="password" autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwOpen(false)} disabled={pwBusy}>
              Cancel
            </Button>
            <Button onClick={() => void changePassword()} disabled={pwBusy}>
              {pwBusy && <Loader2 className="h-4 w-4 animate-spin" />} Update password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
