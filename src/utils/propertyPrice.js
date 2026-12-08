/**
 * Định dạng giá hiển thị theo loại tin.
 * - Tin cho thuê on-chain (rentCurrency "ETH"): giá thuê/tháng bằng ETH.
 * - Tin cho thuê cũ (không có rentCurrency): giá thuê/tháng bằng USD (off-chain).
 * - Tin bán: giá tính bằng ETH.
 */
export const isRentProperty = (property) => property?.listingType === "rent";

export const formatPropertyPrice = (property) => {
  if (!property) return "";

  if (isRentProperty(property)) {
    const rent = property.monthlyRent ?? property.price;
    const currency = property.rentCurrency === "ETH" ? "ETH" : "USD";
    return rent !== undefined && rent !== null && rent !== ""
      ? `${rent} ${currency}/tháng`
      : "";
  }

  const price = property.price;
  return price !== undefined && price !== null && price !== ""
    ? `${price} ETH`
    : "";
};
