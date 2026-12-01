// Next's compiler uses this server entry for `next/navigation` in server code.
// Keep real redirects/auth/database behavior rather than mocking the guards.
export async function resolve(specifier, context, nextResolve) {
  return nextResolve(
    specifier === "next/navigation"
      ? "next/dist/client/components/navigation.react-server.js"
      : specifier,
    context,
  );
}
