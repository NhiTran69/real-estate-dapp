/* eslint-disable no-undef */
import { ethers } from "ethers";
import { loadPropertyHistory } from "../utils/propertyHistory";

const eth = (value) => ethers.utils.parseEther(String(value));
const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";

const log = (event, blockNumber, logIndex, args) => ({
  event,
  blockNumber,
  logIndex,
  args,
  transactionHash: `0x${blockNumber}${logIndex}`,
  getBlock: async () => ({ timestamp: 1_700_000_000 + blockNumber }),
});

// Contract giả: filters[event](...) trả về tên event, queryFilter trả log tương ứng.
const fakeContract = (logsByEvent) => ({
  filters: Object.fromEntries(
    Object.keys(logsByEvent).map((name) => [name, (...args) => ({ name, args })])
  ),
  queryFilter: jest.fn(async (filter) => logsByEvent[filter.name]),
});

describe("loadPropertyHistory", () => {
  it("gộp event từ các contract, sắp xếp theo block và mô tả tiếng Việt", async () => {
    const realEstate = fakeContract({
      Transfer: [log("Transfer", 1, 0, { from: ethers.constants.AddressZero, to: A })],
    });
    const escrow = fakeContract({
      DepositMade: [log("DepositMade", 3, 0, { buyer: B, amount: eth(5), totalDeposit: eth(5) })],
      SaleCancelled: [log("SaleCancelled", 5, 1, { triggeredBy: B, reason: 4 })],
    });

    const history = await loadPropertyHistory({ realEstate, escrow, rental: null }, 1);

    expect(history.map((entry) => entry.event)).toEqual([
      "Transfer",
      "DepositMade",
      "SaleCancelled",
    ]);
    expect(history[0].description).toContain("Mint NFT");
    expect(history[1].description).toContain("5.0 ETH");
    expect(history[2].description).toContain("quá hạn ký quỹ");
    expect(history[2].timestamp).toBe(1_700_000_005);
  });

  it("bỏ qua contract lỗi hoặc không hỗ trợ queryFilter", async () => {
    const realEstate = {
      filters: { Transfer: () => ({}) },
      queryFilter: jest.fn().mockRejectedValue(new Error("rpc down")),
    };
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      loadPropertyHistory({ realEstate, escrow: {}, rental: null }, 1)
    ).resolves.toEqual([]);
  });
});
