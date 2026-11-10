/** The results of a saved search (fase 10 §9); the page adds the locale. */
export const searchHref = (query: string) => `/search?q=${encodeURIComponent(query)}`;
