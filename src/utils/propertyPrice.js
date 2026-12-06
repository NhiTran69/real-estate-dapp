/**
 * Định dạng giá hiển thị theo loại tin.
 * - Tin cho thuê (listingType "rent"): giá thuê/tháng tính bằng USD (off-chain).
 * - Tin bán: giá tính bằng ETH.
 */
export const isRentProperty = (property) => property?.listingType === "rent";

export const formatPropertyPrice = (property) => {
  if (!property) return "";

  if (isRentProperty(property)) {
    const rent = property.monthlyRent ?? property.price;
    return rent !== undefined && rent !== null && rent !== ""
      ? `${rent} USD/tháng`
      : "";
  }

  const price = property.price;
  return price !== undefined && price !== null && price !== ""
    ? `${price} ETH`
    : "";
};
