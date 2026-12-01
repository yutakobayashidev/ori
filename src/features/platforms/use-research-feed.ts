import { useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { DeckColumn } from "../decks/model";
import { loadListPosts, loadUserPosts, searchPosts } from "../posts/server-functions";
import { createPostFeedOptions } from "../posts/use-post-feed";
import { mapTwitterPost } from "./twitter";
import type { ResearchPage, ResearchPost } from "./types";

export function flattenResearchPages(pages: ResearchPage[]): ResearchPost[] {
  const seen = new Set<string>();
  return pages.flatMap((page) =>
    page.posts.filter((post) => {
      if (seen.has(post.key)) return false;
      seen.add(post.key);
      return true;
    }),
  );
}

export function useResearchFeed(
  column: DeckColumn,
  cache: { staleTime?: number; gcTime?: number } = {},
) {
  const loadUser = useServerFn(loadUserPosts);
  const loadList = useServerFn(loadListPosts);
  const search = useServerFn(searchPosts);
  return useInfiniteQuery({
    ...cache,
    queryKey: ["research-posts", column.connectionId, column.source],
    initialPageParam: undefined as string | undefined,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ pageParam }): Promise<ResearchPage> => {
      const page = await createPostFeedOptions(
        { ...column.source, connectionId: column.connectionId },
        { loadUser, loadList, search },
      ).queryFn({ pageParam });
      return {
        posts: page.tweets.map(mapTwitterPost),
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
      };
    },
    getNextPageParam: (page) => page.nextCursor,
  });
}
