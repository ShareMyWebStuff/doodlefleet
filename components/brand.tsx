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
      aria-label="DoodleFleet home"
      className={cn(
        "inline-flex w-fit shrink-0 items-center rounded-lg bg-[#FAF9F6] px-3 py-2",
        className,
      )}
    >
      <Image
        src="/doodlefleet-logo.png"
        alt="DoodleFleet"
        width={210}
        height={42}
        className="h-auto w-[160px] shrink-0 sm:w-[210px]"
        priority
      />
    </Link>
  );
}
