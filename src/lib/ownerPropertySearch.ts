export interface OwnerPropertySearchCandidate {
  propertyName: string;
  propertyCode?: string | null;
  ownerName?: string | null;
}

export function matchesOwnerPropertySearch(
  candidate: OwnerPropertySearchCandidate,
  query: string
): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;

  if (candidate.propertyName.toLowerCase().includes(normalizedQuery)) {
    return true;
  }

  if ((candidate.ownerName ?? '').toLowerCase().includes(normalizedQuery)) {
    return true;
  }

  if ((candidate.propertyCode ?? '').toLowerCase().includes(normalizedQuery)) {
    return true;
  }

  return false;
}
