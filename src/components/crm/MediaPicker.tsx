"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Film, ImageIcon, Link2, Loader2, Music, Paperclip, Trash2, UploadCloud, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/crm-client";
import { cn } from "@/lib/utils";

/**
 * Reusable media attachment controls.
 * - MediaPicker      : single media (WhatsApp message, campaign media, catalog)
 * - AttachmentPicker : multiple files (email attachments)
 * Sources: device upload -> /api/upload (saved to media library), pasted URL,
 * or pick again from the media library.
 */

export interface MediaAssetLite {
  id: string;
  original: string;
  mime: string;
  size: number;
  url: string;
}

export function formatBytes(n: number): string {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function mediaIcon(mime: string, className = "h-4 w-4") {
  if (mime.startsWith("image/")) return <ImageIcon className={cn(className, "text-sky-500")} />;
  if (mime.startsWith("video/")) return <Film className={cn(className, "text-violet-500")} />;
  if (mime.startsWith("audio/")) return <Music className={cn(className, "text-amber-500")} />;
  return <FileText className={cn(className, "text-rose-500")} />;
}

/** Keep in sync with MAX_BYTES in /api/upload. */
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

async function uploadFile(file: File): Promise<MediaAssetLite> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `${file.name} is ${formatBytes(file.size)} - max 30 MB. Compress the video (or send a shorter clip) and try again.`
    );
  }
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Upload failed (HTTP ${res.status})`);
  return data.asset as MediaAssetLite;
}

/* ------------------------------ single media ------------------------------ */

interface MediaPickerProps {
  label?: string;
  value: string; // current media URL ("" = none)
  onChange: (url: string) => void;
  idPrefix?: string;
  className?: string;
  accept?: string;
}

export function MediaPicker({ label = "Attach media", value, onChange, idPrefix = "media", className, accept }: MediaPickerProps) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [library, setLibrary] = useState<MediaAssetLite[]>([]);
  const [urlDraft, setUrlDraft] = useState("");
  const [urlMode, setUrlMode] = useState(false);

  const openLibrary = async () => {
    setLibraryOpen(true);
    try {
      const assets = await apiFetch<MediaAssetLite[]>("/api/uploads?limit=30");
      setLibrary(assets);
    } catch {
      setLibrary([]);
    }
  };

  const onPickFile = async (file: File) => {
    setUploading(true);
    try {
      const asset = await uploadFile(file);
      onChange(asset.url);
      toast({ title: "Media uploaded", description: `${asset.original} (${formatBytes(asset.size)})` });
    } catch (e) {
      toast({ title: "Upload failed", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const asset = library.find((a) => a.url === value);
  const isImage = /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(value);
  const nameFromUrl = (() => {
    try {
      return decodeURIComponent(value.split("/").filter(Boolean).pop() || value);
    } catch {
      return value;
    }
  })();

  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={`${idPrefix}-picker`}>{label}</Label>
      <input
        ref={inputRef}
        id={`${idPrefix}-picker`}
        type="file"
        className="sr-only"
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onPickFile(f);
        }}
      />
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-2">
          {isImage ? (
            <img src={value} alt={nameFromUrl} className="h-9 w-9 shrink-0 rounded-md border object-cover" />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-background">
              {mediaIcon(asset?.mime || "", "h-4 w-4")}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{asset?.original || nameFromUrl}</p>
            <p className="truncate text-[10px] text-muted-foreground">{value}</p>
          </div>
          <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-rose-600" onClick={() => onChange("")} aria-label="Remove media">
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
            {uploading ? "Uploading..." : "Upload file"}
          </Button>
          <Popover open={libraryOpen} onOpenChange={setLibraryOpen}>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={openLibrary}>
                <ImageIcon className="h-4 w-4" /> Library
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-2">
              <p className="px-1 pb-1.5 text-xs font-semibold text-muted-foreground">Recently uploaded</p>
              {library.length === 0 ? (
                <p className="px-1 py-3 text-xs text-muted-foreground">Library is empty - upload a file first.</p>
              ) : (
                <ul className="scrollbar-slim max-h-64 space-y-1 overflow-y-auto">
                  {library.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent"
                        onClick={() => {
                          onChange(a.url);
                          setLibraryOpen(false);
                        }}
                      >
                        {mediaIcon(a.mime, "h-4 w-4 shrink-0")}
                        <span className="min-w-0 flex-1 truncate text-xs">{a.original}</span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">{formatBytes(a.size)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </PopoverContent>
          </Popover>
          {urlMode ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Input
                type="url"
                className="h-9"
                placeholder="https://... media link"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && urlDraft.trim()) {
                    onChange(urlDraft.trim());
                    setUrlDraft("");
                    setUrlMode(false);
                  }
                }}
              />
              <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={() => { if (urlDraft.trim()) { onChange(urlDraft.trim()); setUrlDraft(""); setUrlMode(false); } }}>
                <Link2 className="h-3.5 w-3.5" /> Set
              </Button>
              <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => setUrlMode(false)} aria-label="Cancel URL">
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <Button type="button" variant="ghost" size="sm" className="h-9 text-muted-foreground" onClick={() => setUrlMode(true)}>
              <Link2 className="h-4 w-4" /> Use link
            </Button>
          )}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">Images, videos, audio, PDFs and docs up to 30MB - attached with the message.</p>
    </div>
  );
}

/* ---------------------------- email attachments --------------------------- */

export interface EmailAttachment {
  url: string;
  filename: string;
  size?: number;
}

interface AttachmentPickerProps {
  value: EmailAttachment[];
  onChange: (files: EmailAttachment[]) => void;
  idPrefix?: string;
}

export function AttachmentPicker({ value, onChange, idPrefix = "att" }: AttachmentPickerProps) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [library, setLibrary] = useState<MediaAssetLite[]>([]);

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      setUploading(true);
      const added: EmailAttachment[] = [];
      try {
        for (const f of Array.from(files)) {
          try {
            const asset = await uploadFile(f);
            added.push({ url: asset.url, filename: asset.original, size: asset.size });
          } catch (e) {
            toast({ title: `Could not upload ${f.name}`, description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
          }
        }
        if (added.length) {
          onChange([...value, ...added]);
          toast({ title: `${added.length} attachment${added.length > 1 ? "s" : ""} added` });
        }
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [onChange, toast, value]
  );

  const openLibrary = async () => {
    setLibraryOpen(true);
    try {
      setLibrary(await apiFetch<MediaAssetLite[]>("/api/uploads?limit=30"));
    } catch {
      setLibrary([]);
    }
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        id={`${idPrefix}-input`}
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) void addFiles(e.target.files);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => inputRef.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
          {uploading ? "Uploading..." : "Add attachments"}
        </Button>
        <Popover open={libraryOpen} onOpenChange={setLibraryOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={openLibrary}>
              <ImageIcon className="h-3.5 w-3.5" /> From library
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-2">
            <p className="px-1 pb-1.5 text-xs font-semibold text-muted-foreground">Recently uploaded</p>
            {library.length === 0 ? (
              <p className="px-1 py-3 text-xs text-muted-foreground">Library is empty.</p>
            ) : (
              <ul className="scrollbar-slim max-h-64 space-y-1 overflow-y-auto">
                {library.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent"
                      onClick={() => {
                        onChange([...value, { url: a.url, filename: a.original, size: a.size }]);
                        setLibraryOpen(false);
                      }}
                    >
                      {mediaIcon(a.mime, "h-4 w-4 shrink-0")}
                      <span className="min-w-0 flex-1 truncate text-xs">{a.original}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </PopoverContent>
        </Popover>
        {value.length > 0 && (
          <Badge variant="outline" className="font-normal text-muted-foreground">
            {value.length} file{value.length > 1 ? "s" : ""}
          </Badge>
        )}
      </div>
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((f, i) => (
            <li key={`${f.url}-${i}`} className="flex items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5">
              {mediaIcon("", "h-4 w-4")}
              <span className="min-w-0 flex-1 truncate text-xs font-medium">{f.filename}</span>
              {f.size ? <span className="shrink-0 text-[10px] text-muted-foreground">{formatBytes(f.size)}</span> : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-m-1 h-9 w-9 text-muted-foreground hover:text-rose-600"
                onClick={() => onChange(value.filter((_, idx) => idx !== i))}
                aria-label={`Remove ${f.filename}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
