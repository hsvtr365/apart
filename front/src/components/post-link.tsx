"use client";
import Link from "next/link";
import type { ComponentProps } from "react";

export function PostLink({
  postId,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  postId: string;
}) {
  const href = "/post/" + postId;
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        event.preventDefault();
        if (window.location.pathname !== href)
          window.history.pushState(null, "", href);
      }}
    />
  );
}
