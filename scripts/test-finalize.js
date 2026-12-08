// Chạy: npx hardhat run scripts/test-finalize.js
// Kiểm tra end-to-end trên Hardhat in-process: deposit nhiều lần, approve, inspect, finalize, cancel.
const { ethers } = require("hardhat");

const parseEther = ethers.parseEther || ethers.utils.parseEther;
const formatEther = ethers.formatEther || ethers.utils.formatEther;
const addressOf = (c) => c.target || c.address;
const waitDeploy = async (c) =>
  c.waitForDeployment ? c.waitForDeployment() : c.deployed();
const bal = async (addr) => formatEther(await ethers.provider.getBalance(addr));

// Deploy mới, mint NFT id 1, approve và list (giá 10 ETH, cọc 5 ETH)
async function setup() {
  const [seller, buyer, inspector, stranger] = await ethers.getSigners();

  const RealEstate = await ethers.getContractFactory("RealEstate");
  const realEstate = await RealEstate.deploy();
  await waitDeploy(realEstate);
  await (await realEstate.connect(seller).mint("ipfs://test-1")).wait();

  const Escrow = await ethers.getContractFactory("Escrow");
  const escrow = await Escrow.deploy(addressOf(realEstate), inspector.address);
  await waitDeploy(escrow);

  await (await realEstate.connect(seller).approve(addressOf(escrow), 1)).wait();
  await (
    await escrow.connect(seller).list(1, parseEther("10"), parseEther("5"))
  ).wait();

  return { seller, buyer, inspector, stranger, realEstate, escrow };
}

async function expectRevert(label, promise, expectedReason) {
  try {
    await promise;
    console.log(`LỖI: ${label} lẽ ra phải revert nhưng đã thành công`);
  } catch (error) {
    const ok = !expectedReason || error.message.includes(expectedReason);
    console.log(
      `${ok ? "OK" : "LỖI"}: ${label} bị từ chối${
        ok ? "" : ` (reason không khớp: ${error.message})`
      }`
    );
  }
}

async function main() {
  // ===== Kịch bản A: DEPOSIT NHIỀU LẦN + FINALIZE =====
  console.log("===== A. Deposit nhiều lần + Finalize =====");
  {
    const { buyer, seller, inspector, realEstate, escrow } = await setup();

    await (
      await escrow.connect(buyer).depositEarnest(1, { value: parseEther("2") })
    ).wait();
    console.log("Buyer cọc lần 1 (2 ETH), tổng:", await bal(addressOf(escrow)));

    // Seller chưa thể approve vì cọc < escrowAmount.
    await expectRevert(
      "Seller approve khi cọc thiếu",
      escrow.connect(seller).approveSale(1),
      "Buyer deposit not confirmed"
    );

    await (
      await escrow.connect(buyer).depositEarnest(1, { value: parseEther("3") })
    ).wait();
    console.log("Buyer nạp thêm 3 ETH, tổng cọc:", await bal(addressOf(escrow)));

    await (await escrow.connect(seller).approveSale(1)).wait();
    console.log("Seller approve: OK");

    await (
      await escrow.connect(buyer).depositEarnest(1, { value: parseEther("5") })
    ).wait();
    console.log("Buyer trả phần còn lại 5 ETH");

    await (
      await escrow.connect(inspector).updateInspectionStatus(1, true)
    ).wait();

    await (await escrow.connect(inspector).finalizeSale(1)).wait();
    console.log("Seller chờ rút       :", formatEther(await escrow.pendingWithdrawals(seller.address)), "ETH (đúng 10 ETH)");
    console.log("Seller trước withdraw:", await bal(seller.address));
    await (await escrow.connect(seller).withdraw()).wait();
    console.log("Seller sau withdraw  :", await bal(seller.address), "(tăng ~10 ETH, trừ gas)");
    console.log("NFT owner là buyer   :", (await realEstate.ownerOf(1)) === buyer.address);
    console.log("Balance Escrow       :", await bal(addressOf(escrow)));
    console.log("isListed             :", await escrow.isListed(1));
    console.log("saleCompleted        :", await escrow.saleCompleted(1));
  }

  // ===== Kịch bản B: CANCEL =====
  console.log("\n===== B. Cancel =====");
  {
    const { buyer, seller, inspector, realEstate, escrow } = await setup();

    await (
      await escrow.connect(buyer).depositEarnest(1, { value: parseEther("3") })
    ).wait();
    await (
      await escrow.connect(inspector).updateInspectionStatus(1, false)
    ).wait();

    await expectRevert(
      "Finalize khi inspection chưa đạt",
      escrow.connect(inspector).finalizeSale(1),
      "Inspection not passed"
    );

    await (await escrow.connect(seller).cancelSale(1)).wait();
    console.log("Buyer chờ rút      :", formatEther(await escrow.pendingWithdrawals(buyer.address)), "ETH (đúng 3 ETH)");

    const buyerBefore = await bal(buyer.address);
    await (await escrow.connect(buyer).withdraw()).wait();
    const buyerAfter = await bal(buyer.address);

    console.log("Buyer trước withdraw:", buyerBefore);
    console.log("Buyer sau withdraw  :", buyerAfter, "(tăng ~3 ETH, trừ gas)");
    console.log("NFT owner là seller:", (await realEstate.ownerOf(1)) === seller.address);
    console.log("Balance Escrow     :", await bal(addressOf(escrow)));
    console.log("isListed           :", await escrow.isListed(1));
    console.log("cancellationReason :", (await escrow.cancellationReason(1)).toString());
  }

  // ===== Kịch bản C: BUYER HỦY =====
  console.log("\n===== C. Buyer tự hủy =====");
  {
    const { buyer, seller, inspector, realEstate, escrow } = await setup();

    await (
      await escrow.connect(buyer).depositEarnest(1, { value: parseEther("2") })
    ).wait();
    await (await escrow.connect(buyer).cancelSale(1)).wait();

    console.log("Buyer hủy: OK");
    console.log("NFT owner là seller:", (await realEstate.ownerOf(1)) === seller.address);
    console.log("isListed           :", await escrow.isListed(1));
    console.log("cancellationReason :", (await escrow.cancellationReason(1)).toString());
    console.log("Inspector          :", inspector.address);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
