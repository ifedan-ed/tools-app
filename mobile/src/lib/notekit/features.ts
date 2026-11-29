// What this person's account allows (GET /api/user/features), as the website
// reads it to show or hide Read aloud, Nextcloud and templates.
import { useQuery } from "@tanstack/react-query";

import { api } from "../api";

export type Features = { read_aloud?: boolean; nextcloud?: boolean; memories?: boolean; [name: string]: boolean | undefined };

export function useFeatures(): Features {
  const q = useQuery({
    queryKey: ["user-features"],
    queryFn: async () => (await api.get<{ features?: Features }>("/user/features")).features || {},
    staleTime: 5 * 60_000,
  });
  return q.data || {};
}
