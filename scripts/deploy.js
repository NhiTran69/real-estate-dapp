// Chạy: npx hardhat run scripts/deploy.js --network localhost
const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { ethers } = hre;

// Hỗ trợ cả ethers v5 và v6
const parseEther = ethers.parseEther || ethers.utils.parseEther;
const addressOf = (c) => c.target || c.address;
const waitDeploy = (c) =>
  c.waitForDeployment ? c.waitForDeployment() : c.deployed();

// Nơi xuất file cho frontend (React chỉ import được từ src/)
const ABI_DIR = path.join(__dirname, "..", "src", "abis");
const CONFIG_PATH = path.join(__dirname, "..", "src", "config.json");

// Gốc tokenURI cho các property mẫu: tokenURI = `${BASE_URI}/<id>.json`.
// - Mặc định "/metadata": đọc từ public/metadata (chỉ dùng cho local dev).
// - Khi đã upload thư mục metadata lên IPFS, đặt METADATA_BASE_URI=ipfs://<CID thư mục>
//   trong .env để NFT trỏ tới metadata thật.
require("dotenv").config();
const BASE_URI = (process.env.METADATA_BASE_URI || "/metadata").replace(/\/+$/, "");

// 6 property mẫu: giá bán và tiền cọc (ETH)
const PROPERTIES = [
  { price: "20", escrow: "10" },
  { price: "15", escrow: "5" },
  { price: "10", escrow: "5" },
  { price: "12", escrow: "4" },
  { price: "18", escrow: "6" },
  { price: "8", escrow: "3" },
];
const LIST_ON_DEPLOY = true; // niêm yết sẵn để frontend có dữ liệu

// Property mẫu cho thuê (token #7): tiền thuê/tháng, tiền cọc (ETH), số tháng
const RENTAL_SAMPLE = { monthlyRent: "0.5", deposit: "1", months: 12 };

async function exportAbi(name) {
  const artifact = await hre.artifacts.readArtifact(name);
  fs.mkdirSync(ABI_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(ABI_DIR, `${name}.json`),
    JSON.stringify(artifact.abi, null, 2)
  );
}

async function main() {
  const [seller, buyer, inspector] = await ethers.getSigners();
  const inspectorAddress = inspector.address;
  const { chainId } = await ethers.provider.getNetwork();
  console.log(`Network chainId: ${chainId}`);

  // 1. Deploy RealEstate
  const RealEstate = await ethers.getContractFactory("RealEstate");
  const realEstate = await RealEstate.deploy();
  await waitDeploy(realEstate);
  console.log("RealEstate:", addressOf(realEstate));

  // 2. Mint property cho seller
  for (let i = 0; i < PROPERTIES.length; i++) {
    const uri = `${BASE_URI}/${i + 1}.json`;
    await (await realEstate.connect(seller).mint(uri)).wait();
  }
  console.log(`Đã mint ${PROPERTIES.length} property`);

  // 3. Deploy Escrow
  const Escrow = await ethers.getContractFactory("Escrow");
  const escrow = await Escrow.deploy(
    addressOf(realEstate),
    inspectorAddress
  );
  await waitDeploy(escrow);
  console.log("Escrow    :", addressOf(escrow));

  // 4. Approve và niêm yết
  if (LIST_ON_DEPLOY) {
    for (let i = 0; i < PROPERTIES.length; i++) {
      const id = i + 1;
      const { price, escrow: deposit } = PROPERTIES[i];
      await (await realEstate.connect(seller).approve(addressOf(escrow), id)).wait();
      await (
        await escrow
          .connect(seller)
          .list(id, parseEther(price), parseEther(deposit))
      ).wait();
    }
    console.log(`Đã niêm yết ${PROPERTIES.length} property`);
  }

  // 5. Deploy Rental (sau Escrow để giữ nguyên địa chỉ các contract cũ)
  const Rental = await ethers.getContractFactory("Rental");
  const rental = await Rental.deploy(addressOf(realEstate));
  await waitDeploy(rental);
  console.log("Rental    :", addressOf(rental));

  // 6. Mint và niêm yết 1 property cho thuê mẫu
  if (LIST_ON_DEPLOY) {
    const rentId = PROPERTIES.length + 1;
    await (
      await realEstate.connect(seller).mint(`${BASE_URI}/${rentId}.json`)
    ).wait();
    await (await realEstate.connect(seller).approve(addressOf(rental), rentId)).wait();
    await (
      await rental
        .connect(seller)
        .listForRent(
          rentId,
          parseEther(RENTAL_SAMPLE.monthlyRent),
          parseEther(RENTAL_SAMPLE.deposit),
          RENTAL_SAMPLE.months
        )
    ).wait();
    console.log(`Đã niêm yết property #${rentId} cho thuê`);
  }

  // 7. Xuất ABI và cập nhật config.json
  await exportAbi("Escrow");
  await exportAbi("RealEstate");
  await exportAbi("Rental");

  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch (e) {
    // file chưa có hoặc rỗng -> bắt đầu từ object trống
  }
  config[String(chainId)] = {
    realEstate: { address: addressOf(realEstate) },
    escrow: { address: addressOf(escrow) },
    rental: { address: addressOf(rental) },
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
  console.log("Đã xuất src/abis/*.json và src/config.json");

  console.log("\nVai trò (Hardhat accounts):");
  console.log("  seller    :", seller.address);
  console.log("  buyer     :", buyer.address);
  console.log("  inspector :", inspectorAddress);
  console.log("  landlord  :", seller.address, "(property cho thuê mẫu)");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});