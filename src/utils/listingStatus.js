import { ethers } from "ethers";
import { isRentProperty } from "./propertyPrice";

/**
 * Trạng thái giao dịch hiển thị trên danh sách (học từ Zillow/Redfin: người
 * dùng thấy ngay trạng thái thực tế của từng bất động sản).
 */
export const LISTING_STATUS = {
  LISTED: "listed",
  IN_ESCROW: "in_escrow",
  SOLD: "sold",
  RENT_LISTED: "rent_listed",
  RENT_ACTIVE: "rent_active",
};

export const LISTING_STATUS_LABELS = {
  [LISTING_STATUS.LISTED]: "Đang mở bán",
  [LISTING_STATUS.IN_ESCROW]: "Đang ký quỹ",
  [LISTING_STATUS.SOLD]: "Đã bán",
  [LISTING_STATUS.RENT_LISTED]: "Đang cho thuê",
  [LISTING_STATUS.RENT_ACTIVE]: "Đang thuê",
};

const RENT_STATUSES = [LISTING_STATUS.RENT_LISTED, LISTING_STATUS.RENT_ACTIVE];

/** Tin thuê: theo trạng thái on-chain, hoặc theo metadata nếu chưa niêm yết. */
export const isRentListing = (property) =>
  RENT_STATUSES.includes(property?.listingStatus) ||
  (!property?.listingStatus && isRentProperty(property));

/**
 * Đọc trạng thái on-chain của một token từ Escrow và Rental.
 * Trả về null nếu token không được niêm yết ở đâu (hoặc không đọc được).
 */
export async function readListingStatus({ escrow, rental }, tokenId) {
  if (rental?.rentals) {
    try {
      const info = await rental.rentals(tokenId);
      const status = Number(info.status);
      if (status === 2) return LISTING_STATUS.RENT_ACTIVE;
      if (status === 1) return LISTING_STATUS.RENT_LISTED;
    } catch (error) {
      console.warn(`Không đọc được trạng thái thuê #${tokenId}:`, error.message);
    }
  }

  if (escrow?.isListed) {
    try {
      if (await escrow.isListed(tokenId)) {
        const buyer = await escrow.buyer(tokenId);
        return buyer && buyer !== ethers.constants.AddressZero
          ? LISTING_STATUS.IN_ESCROW
          : LISTING_STATUS.LISTED;
      }
      if (await escrow.saleCompleted(tokenId)) return LISTING_STATUS.SOLD;
    } catch (error) {
      console.warn(`Không đọc được trạng thái escrow #${tokenId}:`, error.message);
    }
  }

  return null;
}
