// Tua thời gian blockchain local để demo hủy giao dịch quá hạn ký quỹ.
// Chạy: npx hardhat run scripts/advance-time.js --network localhost
// Mặc định tua 8 ngày (> DEFAULT_ESCROW_DURATION = 7 ngày). Đổi bằng biến DAYS.
const { network, ethers } = require("hardhat");

async function main() {
  const days = Number(process.env.DAYS || 8);
  await network.provider.send("evm_increaseTime", [days * 24 * 60 * 60]);
  await network.provider.send("evm_mine");
  const block = await ethers.provider.getBlock("latest");
  console.log(
    `Đã tua ${days} ngày. Thời gian block hiện tại: ${new Date(
      block.timestamp * 1000
    ).toLocaleString("vi-VN")}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
