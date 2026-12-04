import type { SeoAiInput, SeoAiProvider, SeoAiCopy } from "../../lib/seo-review/provider";
import { SeoAiProviderError } from "../../lib/seo-review/provider";

export type SeoFixtureMode = "valid" | "unsupported" | "timeout" | "unavailable";
export function seoFixtureCopy(input: Pick<SeoAiInput, "fields">, mode: SeoFixtureMode = "valid"): Partial<SeoAiCopy> {
  const copy: SeoAiCopy = mode === "unsupported"
    ? { title: "Kingfisher art print with frame included", description: "A Kingfisher botanical print with frame included for your home.", tags: ["kingfisher botanical wall print with a very long phrase", "bird art"] }
    : { title: "Kingfisher botanical bird print for a calm home", description: "A Kingfisher botanical art print supplied unframed in the offered size. Bring a calm bird illustration to your chosen room.", tags: ["kingfisher print", "bird wall art", "botanical art"] };
  return Object.fromEntries(input.fields.map((field) => [field, copy[field]]));
}
export function createSeoFixtureProvider() {
  let mode: SeoFixtureMode = "valid", calls = 0;
  const inputs: SeoAiInput[] = [];
  let pending: { wait: Promise<void>; finish: () => void } | null = null;
  const provider: SeoAiProvider = {
    name: "fixture", model: "fixture-copy",
    async generate(input) {
      calls++; inputs.push(JSON.parse(JSON.stringify(input)) as SeoAiInput);
      if (pending) await pending.wait;
      if (mode === "timeout" || mode === "unavailable") throw new SeoAiProviderError(mode);
      return seoFixtureCopy(input, mode);
    },
  };
  return {
    provider, inputs, calls: () => calls,
    setMode(value: SeoFixtureMode) { mode = value; },
    defer() { let finish!: () => void; pending = { wait: new Promise<void>((done) => { finish = done; }), finish: () => finish() }; return () => { pending?.finish(); pending = null; }; },
  };
}
