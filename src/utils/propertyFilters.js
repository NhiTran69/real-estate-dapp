import { LISTING_STATUS, isRentListing } from "./listingStatus";

export const DEFAULT_FILTERS = { type: "all", status: "all", sort: "default" };

const STATUS_GROUPS = {
  available: [LISTING_STATUS.LISTED, LISTING_STATUS.RENT_LISTED],
  in_progress: [LISTING_STATUS.IN_ESCROW, LISTING_STATUS.RENT_ACTIVE],
  sold: [LISTING_STATUS.SOLD],
};

/** Giá dùng để sắp xếp: giá bán, hoặc giá thuê/tháng với tin thuê. */
const sortPrice = (property) => {
  const raw = isRentListing(property)
    ? property.monthlyRent ?? property.price
    : property.price;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
};

/**
 * Lọc theo từ khóa, loại tin (mua/thuê), nhóm trạng thái và sắp xếp theo giá.
 * Tin không có giá luôn nằm cuối khi sắp xếp.
 */
export function applyPropertyFilters(properties, term = "", filters = DEFAULT_FILTERS) {
  const { type = "all", status = "all", sort = "default" } = filters || {};
  const keyword = term.trim().toLowerCase();

  const result = properties.filter((property) => {
    if (
      keyword &&
      ![property.name, property.city, property.address]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(keyword)
    ) {
      return false;
    }
    if (type === "buy" && isRentListing(property)) return false;
    if (type === "rent" && !isRentListing(property)) return false;
    if (status !== "all" && !STATUS_GROUPS[status]?.includes(property.listingStatus)) {
      return false;
    }
    return true;
  });

  if (sort === "price_asc" || sort === "price_desc") {
    const direction = sort === "price_asc" ? 1 : -1;
    return [...result].sort((a, b) => {
      const pa = sortPrice(a);
      const pb = sortPrice(b);
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return (pa - pb) * direction;
    });
  }

  return result;
}
