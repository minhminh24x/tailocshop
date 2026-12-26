// File: frontend/src/hooks/useItems.js
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getAllItems, getSingleItem } from '../services/itemService.js';

export function useItems(filters = {}) {
  const { categoryId, page = 1, limit = 12, search = '' } = filters;

  return useQuery({
    queryKey: ['items', { categoryId, page, limit, search }],
    queryFn: async () => {
      const response = await getAllItems({ categoryId, page, limit, search });
      return response.data;
    },
    placeholderData: (previousData) => previousData,
    staleTime: 5 * 60 * 1000,
  });
}

export function useItem(slug) {
  return useQuery({
    queryKey: ['item', slug],
    queryFn: async () => {
      const response = await getSingleItem(slug);
      return response.data;
    },
    enabled: !!slug,
    staleTime: 5 * 60 * 1000,
  });
}

export function usePrefetchItem() {
  const queryClient = useQueryClient();

  return (slug) => {
    if (!slug) return;
    queryClient.prefetchQuery({
      queryKey: ['item', slug],
      queryFn: async () => {
        const response = await getSingleItem(slug);
        return response.data;
      },
      staleTime: 5 * 60 * 1000,
    });
  };
}
