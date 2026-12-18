import { QueryClient, QueryCache, MutationCache } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";

const friendly = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/JWT|session|not authenticated/i.test(m)) return "Your session expired. Please sign in again.";
  if (/row-level security/i.test(m)) return "You don't have permission to change this.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "No connection. Check your internet and try again.";
  return m;
};

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (e) => toast({ title: "Couldn't load data", description: friendly(e), variant: "destructive" }) }),
  mutationCache: new MutationCache({ onError: (e) => toast({ title: "Couldn't save", description: friendly(e), variant: "destructive" }) }),
  defaultOptions: {
    queries: { refetchInterval: false, refetchOnWindowFocus: true, staleTime: 30_000, retry: 1 },
    mutations: { retry: false },
  },
});
