/**
 * Filters the product-list "Bộ lọc" sheet controls. The search keyword is not counted:
 * it comes from the header search box and has its own chip.
 */
export interface CatalogFilterState {
  category: string
  productType: string
  subOption: string
  minPrice: number | null
  maxPrice: number | null
  brands: string[]
  authors: string[]
  publishers: string[]
  rating: number | null
  onlyInStock: boolean
  discounted: boolean
}

/** Number shown on the mobile "Bộ lọc · n" button. A price range counts once; each brand/author/publisher counts. */
export function countActiveFilters(state: CatalogFilterState): number {
  let n = 0
  if (state.category) n++
  if (state.productType) n++
  if (state.subOption) n++
  if (state.minPrice !== null || state.maxPrice !== null) n++
  n += state.brands.length + state.authors.length + state.publishers.length
  if (state.rating !== null) n++
  if (state.onlyInStock) n++
  if (state.discounted) n++
  return n
}
