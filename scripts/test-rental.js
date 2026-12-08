// Chạy: npx hardhat run scripts/test-rental.js
// Kiểm tra end-to-end luồng cho thuê trên Hardhat in-process:
// list -> thuê -> trả tiền nhiều kỳ -> hết hạn -> kết thúc -> rút tiền; và trễ hạn -> thu cọc.
const hre = require("hardhat");
const { ethers } = hre;

const parseEther = ethers.parseEther || ethers.utils.parseEther;
const formatEther = ethers.formatEther || ethers.utils.formatEther;
const addressOf = (c) => c.target || c.address;
const DAY = 24 * 60 * 60;

const increaseTime = async (seconds) => {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
};

async function setup() {
  const [landlord, tenant] = await ethers.getSigners();
  const realEstate = await (await ethers.getContractFactory("RealEstate")).deploy();
  await realEstate.deployed();
  const rental = await (await ethers.getContractFactory("Rental")).deploy(
    addressOf(realEstate)
  );
  await rental.deployed();

  await (await realEstate.connect(landlord).mint("/metadata/7.json")).wait();
  await (await realEstate.connect(landlord).approve(addressOf(rental), 1)).wait();
  await (
    await rental.connect(landlord).listForRent(1, parseEther("0.5"), parseEther("1"), 3)
  ).wait();
  return { landlord, tenant, realEstate, rental };
}

async function main() {
  console.log("===== A. Thuê đủ hạn và kết thúc =====");
  {
    const { landlord, tenant, realEstate, rental } = await setup();
    console.log("NFT do Rental giữ        :", (await realEstate.ownerOf(1)) === addressOf(rental));

    await (await rental.connect(tenant).startLease(1, { value: parseEther("1.5") })).wait();
    console.log("Tenant bắt đầu thuê (cọc 1 + tháng đầu 0.5)");

    for (let month = 2; month <= 3; month++) {
      await increaseTime(30 * DAY);
      await (await rental.connect(tenant).payRent(1, { value: parseEther("0.5") })).wait();
      console.log(`Tenant trả kỳ ${month}/3`);
    }

    await increaseTime(31 * DAY);
    await (await rental.connect(tenant).endLease(1)).wait();
    console.log("Kết thúc hợp đồng: NFT về landlord:", (await realEstate.ownerOf(1)) === landlord.address);
    console.log("Landlord chờ rút          :", formatEther(await rental.pendingWithdrawals(landlord.address)), "ETH (đúng 1.5)");
    console.log("Tenant chờ rút (tiền cọc) :", formatEther(await rental.pendingWithdrawals(tenant.address)), "ETH (đúng 1)");
    await (await rental.connect(landlord).withdraw()).wait();
    await (await rental.connect(tenant).withdraw()).wait();
    console.log("Balance Rental sau khi rút:", formatEther(await rental.getBalance()), "ETH");
  }

  console.log("\n===== B. Tenant trễ hạn, landlord thu cọc =====");
  {
    const { landlord, tenant, realEstate, rental } = await setup();
    await (await rental.connect(tenant).startLease(1, { value: parseEther("1.5") })).wait();

    await increaseTime(30 * DAY + 6 * DAY);
    console.log("Trễ 6 ngày, isOverdue     :", await rental.isOverdue(1));
    await increaseTime(2 * DAY);
    console.log("Trễ 8 ngày, isOverdue     :", await rental.isOverdue(1));

    await (await rental.connect(landlord).claimDeposit(1)).wait();
    console.log("Thu cọc: NFT về landlord  :", (await realEstate.ownerOf(1)) === landlord.address);
    console.log("Landlord chờ rút          :", formatEther(await rental.pendingWithdrawals(landlord.address)), "ETH (đúng 1.5)");
    console.log("Tenant chờ rút            :", formatEther(await rental.pendingWithdrawals(tenant.address)), "ETH (đúng 0)");
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
