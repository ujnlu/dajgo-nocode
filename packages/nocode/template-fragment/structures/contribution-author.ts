// History is ordered oldest first. Its first actor is the original contributor.
export function contributionAuthor(history: readonly unknown[] | undefined): string | undefined {
  const entry = history?.[0] as { actor?: { role?: string | null; label?: string } } | undefined;
  // The provider uses role:null for system/unknown actors. Their fallback label is
  // audit metadata, not a person's name; a real account may itself be named System.
  return entry?.actor?.role ? entry.actor.label : undefined;
}
