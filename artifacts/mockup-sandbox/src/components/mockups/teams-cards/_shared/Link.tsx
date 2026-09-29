import type { AnchorHTMLAttributes, ReactNode } from "react";

// Static preview only: retain anchor layout and href while preventing sandbox navigation.
export function Link({ href, children, onClick, ...props }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string; children: ReactNode }) {
  return <a href={href} {...props} onClick={(event) => { event.preventDefault(); onClick?.(event); }}>{children}</a>;
}