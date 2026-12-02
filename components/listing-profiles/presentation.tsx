import Link from "next/link";
import { ArtworkTime, artworkLink } from "@/components/artwork/presentation";
import type { ListingProfileApplicationRecord, ListingProfileField, ListingProfileSummary, ListingProfileValue } from "@/lib/listing-profiles/policy";

export const profileFieldLabels: Record<ListingProfileField, string> = { description: "Description", tags: "Tags", channel: "Channel", market: "Market", currency: "Currency" };
export const profileFieldNames = ["description", "tags", "channel", "market", "currency"] as const;
export function ProfileValue({ value, omitted = false }: { value: ListingProfileValue | undefined; omitted?: boolean }) {
  if (omitted) return <p className="text-sm text-muted-foreground">Not included in this profile.</p>;
  if (value === null || value === undefined || value === "" || Array.isArray(value) && !value.length) return <p className="text-sm text-muted-foreground">Blank value.</p>;
  return Array.isArray(value) ? <ol className="list-decimal space-y-1 pl-5 text-sm">{value.map((tag, index) => <li key={`${index}:${tag}`} className="[overflow-wrap:anywhere]">{tag}</li>)}</ol> : <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{value}</p>;
}
export function ProfileFields({ fields }: { fields: Partial<Record<ListingProfileField, ListingProfileValue>> }) {
  return <dl className="mt-4 space-y-4">{profileFieldNames.map((field) => <div key={field}><dt className="font-semibold">{profileFieldLabels[field]}{Object.hasOwn(fields, field) ? " · Included" : " · Omitted"}</dt><dd className="mt-2"><ProfileValue value={fields[field]} omitted={!Object.hasOwn(fields, field)} /></dd></div>)}</dl>;
}
export function ProfileApplicationHistory({ applications, profiles, workspaceId }: { applications: ListingProfileApplicationRecord[]; profiles: ListingProfileSummary[]; workspaceId: string }) {
  return <section className="mt-8" aria-labelledby="profile-application-history"><h2 id="profile-application-history" className="text-xl font-semibold">Profile application history</h2>{!applications.length ? <p className="mt-3 text-sm">No profile has been applied to this draft.</p> : <ol className="mt-4 space-y-4">{applications.map((application) => <li key={application.id} className="rounded-xl border p-4"><Link prefetch={false} href={`/workspaces/${workspaceId}/listing-profiles/${application.profileId}`} className={artworkLink}>{profiles.find((profile) => profile.id === application.profileId)?.name ?? "Listing profile"} · Version {application.version}</Link><p className="mt-2 text-sm">{application.actorName} · <ArtworkTime value={application.createdAt} /></p><p className="mt-2 text-sm">Applied fields: {application.fields.map((field) => profileFieldLabels[field]).join(", ")}</p><details className="mt-3"><summary className="cursor-pointer rounded py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2">Show the values applied</summary><ProfileFields fields={application.after} /></details></li>)}</ol>}</section>;
}
