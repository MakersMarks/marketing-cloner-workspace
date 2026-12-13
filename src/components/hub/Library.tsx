"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Film,
  ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type { Workspace } from "@/lib/types";
import { Panel, SectionHead } from "./ui";

type Asset = {
  id: string;
  workspaceId: string | null;
  name: string;
  mime: string;
  bytes: number;
  createdAt: string;
  createdBy: string;
  url: string;
};

type ListReply = {
  ok: boolean;
  error?: string;
  assets?: Asset[];
  publicBase?: boolean;
};

type SaveReply = ListReply & { message?: string; asset?: Asset };

function size(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 KB";
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(value / 1024))} KB`;
}

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function isVideo(mime: string): boolean {
  return mime.startsWith("video/");
}

export function Library({
  workspaces,
  appFilter,
}: {
  workspaces: Workspace[];
  appFilter: string;
}) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [publicBase, setPublicBase] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [picked, setPicked] = useState(workspaces[0]?.id ?? "");
  const input = useRef<HTMLInputElement | null>(null);

  const workspaceId = appFilter !== "all" ? appFilter : picked;
  const workspaceName = (id: string | null): string =>
    id ? (workspaces.find((workspace) => workspace.id === id)?.name ?? "Unknown workspace") : "No workspace";

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/media", { cache: "no-store" });
      const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as ListReply;
      if (!reply.ok || !reply.assets) {
        setError(reply.error ?? "Could not read the library.");
        setAssets([]);
      } else {
        setAssets(reply.assets);
        setPublicBase(Boolean(reply.publicBase));
        setError("");
      }
    } catch {
      setError("Could not reach the server.");
      setAssets([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/media", { cache: "no-store" });
        const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as ListReply;
        if (cancelled) return;
        if (!reply.ok || !reply.assets) {
          setError(reply.error ?? "Could not read the library.");
          setAssets([]);
        } else {
          setAssets(reply.assets);
          setPublicBase(Boolean(reply.publicBase));
          setError("");
        }
      } catch {
        if (!cancelled) {
          setError("Could not reach the server.");
          setAssets([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function upload(file: File) {
    setBusy("upload");
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append("file", file);
      if (workspaceId) form.append("workspaceId", workspaceId);
      const response = await fetch("/api/media", { method: "POST", body: form });
      const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as SaveReply;
      if (!reply.ok || !reply.asset) {
        setError(reply.error ?? "The upload failed.");
        return;
      }
      setAssets((current) => [reply.asset as Asset, ...current]);
      setPublicBase(Boolean(reply.publicBase));
      setNotice(reply.message ?? "File uploaded.");
    } catch {
      setError("The upload failed. Check your connection and try again.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(asset: Asset) {
    const yes = window.confirm(`Delete "${asset.name}"? Any post that uses this link will lose its file.`);
    if (!yes) return;
    setBusy(`delete-${asset.id}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "delete", id: asset.id }),
      });
      const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as ListReply;
      if (!reply.ok) {
        setError(reply.error ?? "Could not delete the file.");
        return;
      }
      setAssets((current) => current.filter((item) => item.id !== asset.id));
      setNotice("File deleted.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  async function copy(asset: Asset) {
    try {
      await navigator.clipboard.writeText(asset.url);
      setCopied(asset.id);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setError("Your browser blocked the clipboard. Open the link and copy it by hand.");
    }
  }

  const visible = appFilter === "all" ? assets : assets.filter((asset) => asset.workspaceId === appFilter);

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Asset library"
        title="One place for every file."
        note="Upload an image or video once, then use its public link in a post. Files stay on this server."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] py-1.5 pl-3 pr-2 text-xs text-[#d7e8df]">
              <span className="text-[10px] uppercase tracking-wider text-[#7d968b]">Folder</span>
              <select
                value={workspaceId}
                onChange={(event) => setPicked(event.target.value)}
                disabled={appFilter !== "all"}
                className="hub-select max-w-[150px] cursor-pointer bg-transparent text-xs text-white outline-none disabled:opacity-60"
              >
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void load();
              }}
              disabled={loading}
              className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-[#c7dbd1] transition hover:border-emerald-300/30 disabled:opacity-50"
              aria-label="Refresh library"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
            >
              {busy === "upload" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {busy === "upload" ? "Uploading…" : "Upload file"}
            </button>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
              }}
            />
          </div>
        }
      />

      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#5f7a6d]">
        {visible.length} {visible.length === 1 ? "file" : "files"} · PNG, JPEG, WebP, GIF, MP4, MOV ·
        15 MB maximum
      </p>

      {publicBase ? null : (
        <Panel className="border-amber-300/20 bg-amber-400/[0.04] p-3">
          <p className="flex items-start gap-2 text-[11px] leading-5 text-amber-100/90">
            <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              PUBLIC_BASE_URL is not set. The copied links are paths on this server, so a social
              platform cannot fetch them. Set PUBLIC_BASE_URL to the public address of this app.
            </span>
          </p>
        </Panel>
      )}

      {error ? (
        <p className="rounded-xl border border-rose-400/25 bg-rose-400/[0.06] px-3 py-2 text-[11px] text-rose-100">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-xl border border-emerald-300/25 bg-emerald-400/[0.06] px-3 py-2 text-[11px] text-emerald-100">
          {notice}
        </p>
      ) : null}

      {loading && assets.length === 0 ? (
        <Panel className="p-6">
          <p className="text-sm text-[#8fa79c]">Reading the library…</p>
        </Panel>
      ) : visible.length === 0 ? (
        <Panel className="p-8 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-[#6f8a7e]">
            <ImageIcon className="h-5 w-5" />
          </span>
          <p className="mt-3 text-sm font-medium text-white">The library is empty.</p>
          <p className="mx-auto mt-1 max-w-md text-[11px] leading-5 text-[#7d968b]">
            Upload a PNG, JPEG, WebP, GIF, MP4 or MOV file. Files you add here can be linked in any
            post.
          </p>
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload the first file
          </button>
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((asset) => (
            <Panel key={asset.id} className="overflow-hidden">
              <div className="relative aspect-video bg-black/60">
                {isVideo(asset.mime) ? (
                  <video
                    src={asset.url}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={asset.url} alt={asset.name} className="h-full w-full object-cover" />
                )}
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-white">
                  {isVideo(asset.mime) ? <Film className="h-2.5 w-2.5" /> : <ImageIcon className="h-2.5 w-2.5" />}
                  {isVideo(asset.mime) ? "video" : "image"}
                </span>
              </div>
              <div className="space-y-2 p-3">
                <div>
                  <p className="truncate text-[12px] font-medium text-white" title={asset.name}>
                    {asset.name}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-[#7d968b]">
                    {size(asset.bytes)} · {when(asset.createdAt)} · {workspaceName(asset.workspaceId)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copy(asset)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[10px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
                  >
                    {copied === asset.id ? (
                      <Check className="h-3 w-3 text-emerald-300" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copied === asset.id ? "Copied" : "Copy link"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(asset)}
                    disabled={busy === `delete-${asset.id}`}
                    className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 bg-white/[0.03] text-[#8fa79c] transition hover:border-rose-300/30 hover:text-rose-200 disabled:opacity-50"
                    aria-label={`Delete ${asset.name}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
