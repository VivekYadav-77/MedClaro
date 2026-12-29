"use client";

import { useEffect, useState } from "react";
import type { SessionUser } from "@/lib/session";
import { cn } from "@/lib/ui";

const AVATAR_TONES = [
  "bg-blue-100 text-claro-blue",
  "bg-emerald-100 text-emerald-700",
  "bg-teal-100 text-teal-700",
  "bg-indigo-100 text-indigo-700",
  "bg-sky-100 text-sky-700",
  "bg-slate-200 text-slate-700"
];

const SIZE_MAP = {
  xs: "h-7 w-7 text-[11px]",
  sm: "h-9 w-9 text-xs",
  md: "h-11 w-11 text-sm",
  lg: "h-16 w-16 text-lg",
  xl: "h-24 w-24 text-2xl"
} as const;

export function getUserInitials(user?: SessionUser | null): string {
  if (!user) return "U";
  const first = user.first_name?.trim() ?? "";
  const last = user.last_name?.trim() ?? "";
  if (first && last) return `${first[0]}${last[0]}`.toUpperCase();
  if (first) return first.slice(0, 2).toUpperCase();

  const source = user.display_name?.trim() || user.username?.trim() || user.email?.trim() || "U";
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function getToneClass(user?: SessionUser | null): string {
  const key = user?.username || user?.email || user?.display_name || String(user?.id ?? "0");
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export function UserAvatar({
  user,
  size = "sm",
  className,
  srcOverride
}: {
  user?: SessionUser | null;
  size?: keyof typeof SIZE_MAP;
  className?: string;
  srcOverride?: string | null;
}) {
  const src = srcOverride !== undefined ? srcOverride : user?.avatar_url ?? null;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const showImage = Boolean(src) && !imgFailed;
  const initials = getUserInitials(user);
  const label = user?.display_name || user?.username || "User avatar";

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ring-1 ring-inset ring-black/5",
        SIZE_MAP[size],
        !showImage && getToneClass(user),
        className
      )}
      aria-label={label}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src ?? ""}
          alt={label}
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span aria-hidden>{initials}</span>
      )}
    </span>
  );
}
