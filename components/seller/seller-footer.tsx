import { cacheLife } from "next/cache";

export async function SellerFooter() {
  "use cache";
  // Let the copyright year roll over without requiring another deployment.
  cacheLife("hours");

  const year = new Date().getUTCFullYear();

  return (
    <footer className="mt-auto shrink-0 border-t bg-card text-card-foreground">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 text-sm sm:px-6 lg:px-8">
        <span className="font-semibold">DoodleFleet</span>
        <p className="text-muted-foreground">&copy; {year} DoodleFleet</p>
      </div>
    </footer>
  );
}
