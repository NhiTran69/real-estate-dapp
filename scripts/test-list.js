// Script kiểm tra nhanh hàm list() — chạy: npx hardhat run scripts/test-list.js
// Escrow hiện tại có constructor (nftAddress, inspector) và list(nftID, purchasePrice, escrowAmount).
const hre = require("hardhat");
const { ethers } = hre;

const parseEther = ethers.parseEther || ethers.utils.parseEther;
const addressOf = (c) => c.target || c.address;
const waitDeploy = async (c) =>
  c.waitForDeployment ? c.waitForDeployment() : c.deployed();

async function main() {
  const [seller, buyer, inspector] = await ethers.getSigners();

  // 1. Deploy RealEstate và mint 1 NFT cho seller
  const RealEstate = await ethers.getContractFactory("RealEstate");
  const realEstate = await RealEstate.deploy();
  await waitDeploy(realEstate);

  await (await realEstate.connect(seller).mint("ipfs://test-1")).wait();

  // 2. Deploy Escrow với inspector độc lập
  const Escrow = await ethers.getContractFactory("Escrow");
  const escrow = await Escrow.deploy(addressOf(realEstate), inspector.address);
  await waitDeploy(escrow);

  // 3. Seller approve NFT cho Escrow, rồi list
  await (await realEstate.connect(seller).approve(addressOf(escrow), 1)).wait();
  await (
    await escrow
      .connect(seller)
      .list(1, parseEther("10"), parseEther("5"))
  ).wait();

  // 4. In kết quả
  console.log("isListed       :", await escrow.isListed(1));
  console.log("purchasePrice  :", (await escrow.purchasePrice(1)).toString());
  console.log("escrowAmount   :", (await escrow.escrowAmount(1)).toString());
  console.log("sellerOf       :", await escrow.sellerOf(1));
  console.log("buyer          :", await escrow.buyer(1));
  console.log("NFT owner      :", await realEstate.ownerOf(1));
  console.log("Escrow address :", addressOf(escrow));
  console.log("Seller         :", seller.address);
  console.log("Buyer          :", buyer.address);
  console.log("Inspector      :", inspector.address);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
