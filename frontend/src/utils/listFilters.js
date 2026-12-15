// The product list's sort and filters, kept in the address so they can be
// shared, survive a reload and stay on while paging.
export const SORTS = [
 ["", "Featured"],
 ["newest", "Newest"],
 ["price-asc", "Price: low to high"],
 ["price-desc", "Price: high to low"],
 ["rating", "Top rated"],
];

export const bound = (value) => (/^\d+(\.\d+)?$/.test(value ?? "") ? value : "");

/** The list's sort and filters, read from the address (?sort=&min=&max=&stock=1). */
export const readFilters = (params) => {
 const sort = params.get("sort") ?? "";
 return {
  sort: SORTS.some(([key]) => key === sort) ? sort : "",
  minPrice: bound(params.get("min")),
  maxPrice: bound(params.get("max")),
  inStock: params.get("stock") === "1",
 };
};

export const toQuery = ({ sort, minPrice, maxPrice, inStock }) => {
 const q = new URLSearchParams();
 if (sort) q.set("sort", sort);
 if (minPrice) q.set("min", minPrice);
 if (maxPrice) q.set("max", maxPrice);
 if (inStock) q.set("stock", "1");
 const s = q.toString();
 return s ? `?${s}` : "";
};

export const filtersQuery = (params) => toQuery(readFilters(params));

