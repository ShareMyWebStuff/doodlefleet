import Link from "next/link";

type GuideReference = { id: string; number: number; title: string; datedOn: string; href: string };
export function RecordedBrandGuide({ guide }: { guide?: GuideReference | null }) {
  return <p className="mt-3 text-sm">Brand guide: {guide ? <Link href={guide.href} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-4">{guide.title} - Version {guide.number} ({guide.datedOn})</Link> : <span>Version not recorded</span>}</p>;
}
