import { ethers } from "ethers";

const ZERO = ethers.constants.AddressZero;
const fmt = (wei) => `${ethers.utils.formatEther(wei)} ETH`;
const short = (address) =>
  address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";

const CANCEL_REASONS = {
  1: "seller hủy",
  2: "buyer hủy",
  3: "inspector hủy",
  4: "quá hạn ký quỹ",
};

/** Mô tả tiếng Việt cho từng event (audit trail, học từ Propy & Fabrica). */
const DESCRIBE = {
  Transfer: ({ from, to }) =>
    from === ZERO ? `Mint NFT cho ${short(to)}` : `Chuyển NFT ${short(from)} → ${short(to)}`,
  DocumentAdded: ({ name, uploadedBy }) =>
    `Thêm tài liệu "${name}" bởi ${short(uploadedBy)}`,
  DepositMade: ({ buyer, amount, totalDeposit }) =>
    `${short(buyer)} đặt cọc ${fmt(amount)} (tổng ${fmt(totalDeposit)})`,
  SaleApproved: ({ seller }) => `Seller ${short(seller)} duyệt giao dịch`,
  SellerPaid: ({ seller, amount }) => `Ghi nhận ${fmt(amount)} cho seller ${short(seller)}`,
  BuyerRefunded: ({ buyer, amount }) => `Hoàn ${fmt(amount)} cho buyer ${short(buyer)}`,
  SaleCancelled: ({ triggeredBy, reason }) =>
    `Hủy giao dịch (${CANCEL_REASONS[Number(reason)] || "không rõ"}) bởi ${short(triggeredBy)}`,
  RentalListed: ({ landlord, monthlyRent, leaseMonths }) =>
    `${short(landlord)} niêm yết cho thuê ${fmt(monthlyRent)}/tháng × ${leaseMonths} tháng`,
  RentalCancelled: ({ landlord }) => `${short(landlord)} hủy tin cho thuê`,
  LeaseStarted: ({ tenant }) => `${short(tenant)} bắt đầu thuê`,
  RentPaid: ({ tenant, amount, paidMonths }) =>
    `${short(tenant)} trả tiền thuê ${fmt(amount)} (kỳ ${paidMonths})`,
  LeaseEnded: ({ tenant, depositRefunded }) =>
    `Kết thúc hợp đồng thuê với ${short(tenant)}, hoàn cọc ${fmt(depositRefunded)}`,
  DepositClaimed: ({ landlord, amount }) =>
    `Landlord ${short(landlord)} thu tiền cọc ${fmt(amount)} do trễ hạn`,
};

const SOURCES = [
  { key: "realEstate", events: ["Transfer", "DocumentAdded"] },
  {
    key: "escrow",
    events: ["DepositMade", "SaleApproved", "SellerPaid", "BuyerRefunded", "SaleCancelled"],
  },
  {
    key: "rental",
    events: ["RentalListed", "RentalCancelled", "LeaseStarted", "RentPaid", "LeaseEnded", "DepositClaimed"],
  },
];

const filterFor = (contract, eventName, tokenId) =>
  // Transfer(from, to, tokenId): tokenId là tham số indexed thứ ba.
  eventName === "Transfer"
    ? contract.filters.Transfer(null, null, tokenId)
    : contract.filters[eventName](tokenId);

/**
 * Đọc toàn bộ event liên quan tới tokenId, sắp xếp theo thứ tự on-chain.
 * Contract nào không có (hoặc lỗi) thì bỏ qua để timeline vẫn hiển thị phần còn lại.
 */
export async function loadPropertyHistory(contracts, tokenId) {
  const queries = [];
  SOURCES.forEach(({ key, events }) => {
    const contract = contracts[key];
    if (!contract?.queryFilter || !contract.filters) return;
    events.forEach((eventName) => {
      if (!contract.filters[eventName]) return;
      queries.push(
        contract
          .queryFilter(filterFor(contract, eventName, tokenId))
          .catch((error) => {
            console.warn(`Không đọc được event ${eventName}:`, error.message);
            return [];
          })
      );
    });
  });

  const logs = (await Promise.all(queries)).flat();
  logs.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);

  const blockTimes = {};
  await Promise.all(
    [...new Set(logs.map((log) => log.blockNumber))].map(async (blockNumber) => {
      try {
        const block = await logs.find((l) => l.blockNumber === blockNumber).getBlock();
        blockTimes[blockNumber] = block.timestamp;
      } catch {
        blockTimes[blockNumber] = null;
      }
    })
  );

  return logs.map((log) => ({
    key: `${log.transactionHash}-${log.logIndex}`,
    event: log.event,
    description: DESCRIBE[log.event] ? DESCRIBE[log.event](log.args) : log.event,
    timestamp: blockTimes[log.blockNumber],
    blockNumber: log.blockNumber,
    transactionHash: log.transactionHash,
  }));
}
