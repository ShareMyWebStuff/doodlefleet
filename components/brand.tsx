import Image from "next/image";
import Link from "next/link";

import { cn } from "@/lib/utils";

export function Brand({
  className,
  onClick,
}: {
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href="/"
      onClick={onClick}
      aria-label="PeppyPress home"
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg text-foreground",
        className,
      )}
    >
      <Image
        src="/peppypress-icon.png"
        alt=""
        width={44}
        height={44}
        className="size-11 shrink-0"
        priority
      />
      <span
        className="text-[1.625rem] leading-none font-bold tracking-[-0.055em]"
        style={{
          fontFamily:
            "ui-rounded, 'Arial Rounded MT Bold', var(--font-geist-sans), sans-serif",
        }}
      >
        PeppyPress
      </span>
    </Link>
  );
}
