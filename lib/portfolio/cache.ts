import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
/** Public reads and display bytes are request-bound; also invalidate any page
 * shell or future tagged projection immediately after publication/withdrawal. */
export function invalidatePortfolioPublicCache() {
  revalidateTag("public-portfolio", { expire: 0 });
  revalidatePath("/");
  revalidatePath("/api/portfolio");
}
