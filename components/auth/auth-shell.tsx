import Link from "next/link";

export function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="flex flex-1 justify-center bg-muted px-4 py-12 sm:py-16">
      <section aria-labelledby="auth-title" className="h-fit w-full max-w-md rounded-2xl border bg-card p-6 text-card-foreground shadow-sm sm:p-8">
        <p className="mb-4 inline-flex rounded-full bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground">
          Your DoodleFleet account
        </p>
        <h1 id="auth-title" className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 mb-7 text-base leading-relaxed text-muted-foreground">{description}</p>
        {children}
        <p className="mt-7 text-center text-sm text-muted-foreground">
          <Link href="/" className="rounded-sm underline underline-offset-4 hover:text-primary">Back to DoodleFleet</Link>
        </p>
      </section>
    </main>
  );
}

export function AuthFormLoading() {
  return <p role="status" className="py-6 text-sm text-muted-foreground">Loading your account form…</p>;
}
