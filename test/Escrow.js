// Chạy: npx hardhat test
// Test suite bám theo interface hiện tại của contracts/Escrow.sol và contracts/RealEstate.sol.
const { ethers } = require("hardhat");
const { expect } = require("chai");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("RealEstate + Escrow", () => {
  const NFT_ID = 1;
  const PRICE = "10";
  const ESCROW = "5";
  const ZERO_ADDRESS = ethers.constants.AddressZero;

  let seller;
  let buyer;
  let inspector;
  let stranger;
  let other;
  let realEstate;
  let escrow;

  const eth = (value) => ethers.utils.parseEther(String(value));
  const balanceOf = async (address) => ethers.BigNumber.from(
    await ethers.provider.getBalance(address)
  );

  const mintProperty = async (signer = seller, tokenURI = "ipfs://test/1.json") => {
    const tx = await realEstate.connect(signer).mint(tokenURI);
    const receipt = await tx.wait();
    const transferEvent = receipt.events.find((event) => event.event === "Transfer");
    return transferEvent.args.tokenId;
  };

  const approveEscrow = async (tokenId = NFT_ID, signer = seller) => {
    await realEstate.connect(signer).approve(escrow.address, tokenId);
  };

  const listProperty = async (
    tokenId = NFT_ID,
    price = PRICE,
    deposit = ESCROW,
    signer = seller
  ) => escrow.connect(signer).list(tokenId, eth(price), eth(deposit));

  const depositDeposit = async (amount, signer = buyer, tokenId = NFT_ID) =>
    escrow.connect(signer).depositEarnest(tokenId, { value: eth(amount) });

  const passInspection = async (tokenId = NFT_ID, passed = true) =>
    escrow.connect(inspector).updateInspectionStatus(tokenId, passed);

  const approveSale = async (tokenId = NFT_ID) =>
    escrow.connect(seller).approveSale(tokenId);

  beforeEach(async () => {
    [seller, buyer, inspector, stranger, other] = await ethers.getSigners();

    const RealEstate = await ethers.getContractFactory("RealEstate");
    realEstate = await RealEstate.deploy();
    await realEstate.deployed();

    const Escrow = await ethers.getContractFactory("Escrow");
    escrow = await Escrow.deploy(realEstate.address, inspector.address);
    await escrow.deployed();

    await mintProperty(seller);
    await approveEscrow();
  });

  describe("Mint / listing", () => {
    it("mint cấp NFT cho người gọi và lưu tokenURI", async () => {
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
      expect(await realEstate.totalSupply()).to.equal(1);
      expect(await realEstate.tokenURI(NFT_ID)).to.equal("ipfs://test/1.json");

      const secondId = await mintProperty(seller, "ipfs://test/2.json");
      expect(secondId).to.equal(2);
      expect(await realEstate.totalSupply()).to.equal(2);
    });

    it("seller list NFT: chuyển NFT vào escrow và lưu thông tin", async () => {
      await expect(listProperty())
        .to.emit(realEstate, "Transfer")
        .withArgs(seller.address, escrow.address, NFT_ID);

      expect(await realEstate.ownerOf(NFT_ID)).to.equal(escrow.address);
      expect(await escrow.isListed(NFT_ID)).to.equal(true);
      expect(await escrow.sellerOf(NFT_ID)).to.equal(seller.address);
      expect(await escrow.purchasePrice(NFT_ID)).to.equal(eth(PRICE));
      expect(await escrow.escrowAmount(NFT_ID)).to.equal(eth(ESCROW));
      expect(await escrow.buyer(NFT_ID)).to.equal(ZERO_ADDRESS);
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(0);
    });

    it("chỉ chủ NFT được list", async () => {
      await expect(
        listProperty(NFT_ID, PRICE, ESCROW, stranger)
      ).to.be.revertedWith("Only NFT owner can list");
    });

    it("không cho list trùng", async () => {
      await listProperty();
      await expect(listProperty()).to.be.revertedWith("NFT is already listed");
    });

    it("từ chối giá bán bằng 0, cọc bằng 0 và cọc lớn hơn giá", async () => {
      await expect(listProperty(NFT_ID, "0", ESCROW)).to.be.revertedWith(
        "Purchase price must be greater than zero"
      );
      await expect(listProperty(NFT_ID, PRICE, "0")).to.be.revertedWith(
        "Escrow amount must be greater than zero"
      );
      await expect(listProperty(NFT_ID, PRICE, "11")).to.be.revertedWith(
        "Escrow amount cannot exceed purchase price"
      );
    });
  });

  describe("Deposit", () => {
    beforeEach(async () => {
      await listProperty();
    });

    it("cọc đủ ngay lần đầu", async () => {
      await depositDeposit(ESCROW);

      expect(await escrow.buyer(NFT_ID)).to.equal(buyer.address);
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth(ESCROW));
      expect(await escrow.paymentCompleted(NFT_ID)).to.equal(false);
      expect(await escrow.getBalance()).to.equal(eth(ESCROW));
    });

    it("cọc thiếu lần đầu và nạp bổ sung (không cần seller approve)", async () => {
      await expect(depositDeposit("2"))
        .to.emit(escrow, "DepositMade")
        .withArgs(NFT_ID, buyer.address, eth("2"), eth("2"));

      expect(await escrow.buyer(NFT_ID)).to.equal(buyer.address);
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth("2"));

      // Seller chưa thể approve vì tổng cọc < escrowAmount.
      await expect(approveSale()).to.be.revertedWith(
        "Buyer deposit not confirmed"
      );

      // Buyer tự nạp thêm, không bị chặn bởi approve của seller.
      await depositDeposit("3");
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth(ESCROW));

      // Đủ mức cọc thì seller approve được.
      await expect(approveSale()).to.emit(escrow, "SaleApproved").withArgs(
        NFT_ID,
        seller.address
      );
      expect(await escrow.approval(NFT_ID, seller.address)).to.equal(true);
    });

    it("từ chối cọc bằng 0", async () => {
      await expect(depositDeposit("0")).to.be.revertedWith(
        "Deposit must be greater than zero"
      );
      expect(await escrow.buyer(NFT_ID)).to.equal(ZERO_ADDRESS);
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(0);
    });

    it("cho phép cọc vượt escrowAmount nhưng không vượt giá bán", async () => {
      await depositDeposit("6");
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth("6"));

      await expect(depositDeposit("5")).to.be.revertedWith(
        "Deposit exceeds purchase price"
      );

      // Nạp đúng phần còn lại thì đủ giá và đánh dấu đã thanh toán.
      await depositDeposit("4");
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth(PRICE));
      expect(await escrow.paymentCompleted(NFT_ID)).to.equal(true);

      await expect(depositDeposit("1")).to.be.revertedWith(
        "Payment already completed"
      );
    });

    it("người khác không thể nạp khi giao dịch đã có buyer", async () => {
      await depositDeposit("2");
      await expect(depositDeposit("1", stranger)).to.be.revertedWith(
        "Only buyer can call this method"
      );
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth("2"));
    });

    it("buyer nạp đủ và seller approve", async () => {
      await depositDeposit(ESCROW);
      await depositDeposit("5");

      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth(PRICE));
      expect(await escrow.paymentCompleted(NFT_ID)).to.equal(true);

      await approveSale();
      expect(await escrow.approval(NFT_ID, seller.address)).to.equal(true);
    });

    it("buyer vẫn có thể nạp tiếp sau khi seller đã approve", async () => {
      await depositDeposit(ESCROW);
      await approveSale();

      await expect(depositDeposit("5")).to.not.be.reverted;
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(eth(PRICE));
    });

    it("seller không được tự đặt cọc mua property của mình", async () => {
      await expect(depositDeposit(ESCROW, seller)).to.be.revertedWith(
        "Seller cannot be buyer"
      );
      expect(await escrow.buyer(NFT_ID)).to.equal(ZERO_ADDRESS);
    });

    it("inspector không được làm buyer", async () => {
      await expect(depositDeposit(ESCROW, inspector)).to.be.revertedWith(
        "Inspector cannot be buyer"
      );
      expect(await escrow.buyer(NFT_ID)).to.equal(ZERO_ADDRESS);
    });

    it("từ chối cọc khi NFT chưa list", async () => {
      const otherId = await mintProperty(other);
      await expect(
        depositDeposit("1", buyer, otherId)
      ).to.be.revertedWith("NFT not listed");
    });
  });

  describe("Inspection", () => {
    beforeEach(async () => {
      await listProperty();
    });

    it("chỉ inspector được cập nhật, cần có buyer", async () => {
      await expect(passInspection()).to.be.revertedWith("No buyer yet");

      await depositDeposit(ESCROW);

      await expect(
        escrow.connect(stranger).updateInspectionStatus(NFT_ID, true)
      ).to.be.revertedWith("Only inspector can call this method");

      await passInspection(NFT_ID, true);
      expect(await escrow.inspectionPassed(NFT_ID)).to.equal(true);

      await passInspection(NFT_ID, false);
      expect(await escrow.inspectionPassed(NFT_ID)).to.equal(false);
    });
  });

  describe("Approve", () => {
    beforeEach(async () => {
      await listProperty();
    });

    it("chỉ seller được approve", async () => {
      await depositDeposit(ESCROW);

      for (const signer of [buyer, inspector, stranger]) {
        await expect(
          escrow.connect(signer).approveSale(NFT_ID)
        ).to.be.revertedWith("Only seller can approve");
      }
    });

    it("không approve được khi chưa có buyer hoặc chưa đủ cọc", async () => {
      await expect(approveSale()).to.be.revertedWith("No buyer yet");

      await depositDeposit("4");
      await expect(approveSale()).to.be.revertedWith(
        "Buyer deposit not confirmed"
      );
    });
  });

  describe("Finalize", () => {
    beforeEach(async () => {
      await listProperty();
    });

    const prepareFinalize = async () => {
      await depositDeposit(ESCROW);
      await depositDeposit("5");
      await passInspection(NFT_ID, true);
      await approveSale();
    };

    it("hoàn tất: NFT về buyer, seller được ghi nhận đúng giá và rút được", async () => {
      await prepareFinalize();

      await expect(escrow.connect(inspector).finalizeSale(NFT_ID))
        .to.emit(escrow, "SellerPaid")
        .withArgs(NFT_ID, seller.address, eth(PRICE));

      expect(await escrow.pendingWithdrawals(seller.address)).to.equal(eth(PRICE));
      expect(await escrow.getBalance()).to.equal(eth(PRICE));

      await expect(escrow.connect(seller).withdraw())
        .to.emit(escrow, "Withdrawal")
        .withArgs(seller.address, eth(PRICE))
        .and.to.changeEtherBalance(seller, eth(PRICE));

      expect(await escrow.pendingWithdrawals(seller.address)).to.equal(0);
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(buyer.address);
      expect(await escrow.getBalance()).to.equal(0);
      expect(await escrow.isListed(NFT_ID)).to.equal(false);
      expect(await escrow.saleCompleted(NFT_ID)).to.equal(true);
      expect(await escrow.completedBuyer(NFT_ID)).to.equal(buyer.address);
      expect(await escrow.completedSeller(NFT_ID)).to.equal(seller.address);
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(0);
      expect(await escrow.sellerOf(NFT_ID)).to.equal(ZERO_ADDRESS);
    });

    it("chỉ inspector được finalize", async () => {
      await prepareFinalize();

      for (const signer of [seller, buyer, stranger]) {
        await expect(
          escrow.connect(signer).finalizeSale(NFT_ID)
        ).to.be.revertedWith("Only inspector can finalize");
      }
    });

    it("từ chối khi inspection chưa đạt", async () => {
      await depositDeposit(PRICE);
      await approveSale();
      await expect(
        escrow.connect(inspector).finalizeSale(NFT_ID)
      ).to.be.revertedWith("Inspection not passed");
    });

    it("từ chối khi seller chưa approve", async () => {
      await depositDeposit(PRICE);
      await passInspection(NFT_ID, true);
      await expect(
        escrow.connect(inspector).finalizeSale(NFT_ID)
      ).to.be.revertedWith("Seller not approved");
    });

    it("từ chối khi chưa thanh toán đủ giá", async () => {
      await depositDeposit(ESCROW);
      await passInspection(NFT_ID, true);
      await approveSale();
      await expect(
        escrow.connect(inspector).finalizeSale(NFT_ID)
      ).to.be.revertedWith("Insufficient funds");
    });

    it("từ chối finalize khi chưa có buyer", async () => {
      await expect(
        escrow.connect(inspector).finalizeSale(NFT_ID)
      ).to.be.revertedWith("No buyer yet");
    });
  });

  describe("Cancel", () => {
    beforeEach(async () => {
      await listProperty();
    });

    it("buyer hủy: hoàn tiền và trả NFT về seller", async () => {
      await depositDeposit("2");

      await expect(escrow.connect(buyer).cancelSale(NFT_ID))
        .to.emit(escrow, "BuyerRefunded")
        .withArgs(NFT_ID, buyer.address, eth("2"));

      expect(await escrow.pendingWithdrawals(buyer.address)).to.equal(eth("2"));
      await expect(escrow.connect(buyer).withdraw()).to.changeEtherBalance(
        buyer,
        eth("2")
      );
      expect(await escrow.getBalance()).to.equal(0);
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
      expect(await escrow.isListed(NFT_ID)).to.equal(false);
      expect(await escrow.cancellationReason(NFT_ID)).to.equal(2);
      expect(await escrow.buyerDeposit(NFT_ID)).to.equal(0);
    });

    it("seller hủy: buyer rút lại đúng tiền cọc", async () => {
      await depositDeposit(ESCROW);

      await escrow.connect(seller).cancelSale(NFT_ID);

      expect(await escrow.pendingWithdrawals(buyer.address)).to.equal(eth(ESCROW));
      await expect(escrow.connect(buyer).withdraw()).to.changeEtherBalance(
        buyer,
        eth(ESCROW)
      );
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
      expect(await escrow.cancellationReason(NFT_ID)).to.equal(1);
    });

    it("inspector hủy khi inspection chưa đạt", async () => {
      await depositDeposit(ESCROW);
      await passInspection(NFT_ID, false);

      await escrow.connect(inspector).cancelSale(NFT_ID);

      expect(await escrow.pendingWithdrawals(buyer.address)).to.equal(eth(ESCROW));
      expect(await escrow.cancellationReason(NFT_ID)).to.equal(3);
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
    });

    it("người ngoài không được hủy", async () => {
      await depositDeposit(ESCROW);
      await expect(
        escrow.connect(stranger).cancelSale(NFT_ID)
      ).to.be.revertedWith("Not authorized");
    });

    it("không hủy được khi inspection đã đạt", async () => {
      await depositDeposit(ESCROW);
      await passInspection(NFT_ID, true);
      await expect(
        escrow.connect(buyer).cancelSale(NFT_ID)
      ).to.be.revertedWith("Inspection already passed");
    });

    it("không hủy được khi seller đã approve", async () => {
      await depositDeposit(ESCROW);
      await approveSale();
      await expect(
        escrow.connect(buyer).cancelSale(NFT_ID)
      ).to.be.revertedWith("Sale already approved");
    });

    it("seller có thể hủy trước khi có buyer", async () => {
      await escrow.connect(seller).cancelSale(NFT_ID);
      expect(await escrow.isListed(NFT_ID)).to.equal(false);
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
      expect(await escrow.cancellationReason(NFT_ID)).to.equal(1);
    });

    it("có thể list lại sau khi hủy và dữ liệu cũ đã được xóa", async () => {
      await depositDeposit("2");
      await escrow.connect(buyer).cancelSale(NFT_ID);

      expect(await escrow.inspectionPassed(NFT_ID)).to.equal(false);
      expect(await escrow.approval(NFT_ID, seller.address)).to.equal(false);

      await approveEscrow();
      await listProperty(NFT_ID, "12", "6");
      expect(await escrow.isListed(NFT_ID)).to.equal(true);
      expect(await escrow.purchasePrice(NFT_ID)).to.equal(eth("12"));
      expect(await escrow.escrowAmount(NFT_ID)).to.equal(eth("6"));
      expect(await escrow.buyer(NFT_ID)).to.equal(ZERO_ADDRESS);
    });
  });

  describe("Escrow deadline (quá hạn)", () => {
    const DURATION = 7 * 24 * 60 * 60;

    beforeEach(async () => {
      await listProperty();
    });

    it("ghi nhận escrowDeadline khi buyer đầu tiên đặt cọc, không đổi khi nạp thêm", async () => {
      expect(await escrow.escrowDeadline(NFT_ID)).to.equal(0);
      await depositDeposit("2");
      const deadline = await escrow.escrowDeadline(NFT_ID);
      expect(deadline).to.equal((await time.latest()) + DURATION);

      await time.increase(60);
      await depositDeposit("3");
      expect(await escrow.escrowDeadline(NFT_ID)).to.equal(deadline);
    });

    it("không hủy quá hạn được trước deadline", async () => {
      await depositDeposit(ESCROW);
      await expect(
        escrow.connect(buyer).cancelExpiredSale(NFT_ID)
      ).to.be.revertedWith("Escrow not expired");
    });

    it("không hủy quá hạn được khi chưa có buyer", async () => {
      await expect(
        escrow.connect(seller).cancelExpiredSale(NFT_ID)
      ).to.be.revertedWith("No buyer yet");
    });

    it("buyer hủy quá hạn sau khi inspection đạt và seller approve: hoàn cọc, NFT về seller", async () => {
      await depositDeposit(ESCROW);
      await passInspection();
      await approveSale();
      await time.increase(DURATION + 1);

      await expect(escrow.connect(buyer).cancelExpiredSale(NFT_ID))
        .to.emit(escrow, "SaleCancelled")
        .withArgs(NFT_ID, buyer.address, 4)
        .and.to.emit(escrow, "BuyerRefunded")
        .withArgs(NFT_ID, buyer.address, eth(ESCROW));

      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
      expect(await escrow.isListed(NFT_ID)).to.equal(false);
      expect(await escrow.cancellationReason(NFT_ID)).to.equal(4);
      expect(await escrow.escrowDeadline(NFT_ID)).to.equal(0);
      expect(await escrow.approval(NFT_ID, seller.address)).to.equal(false);
      await expect(escrow.connect(buyer).withdraw()).to.changeEtherBalance(
        buyer,
        eth(ESCROW)
      );
    });

    it("seller cũng được hủy quá hạn, người ngoài và inspector thì không", async () => {
      await depositDeposit(ESCROW);
      await time.increase(DURATION + 1);

      await expect(
        escrow.connect(stranger).cancelExpiredSale(NFT_ID)
      ).to.be.revertedWith("Not authorized");
      await expect(
        escrow.connect(inspector).cancelExpiredSale(NFT_ID)
      ).to.be.revertedWith("Not authorized");

      await expect(escrow.connect(seller).cancelExpiredSale(NFT_ID))
        .to.emit(escrow, "SaleCancelled")
        .withArgs(NFT_ID, seller.address, 4);
    });

    it("cancelSale thường cũng phát SaleCancelled với lý do tương ứng", async () => {
      await depositDeposit("2");
      await expect(escrow.connect(buyer).cancelSale(NFT_ID))
        .to.emit(escrow, "SaleCancelled")
        .withArgs(NFT_ID, buyer.address, 2);
    });
  });

  describe("Withdraw (pull payment)", () => {
    let actor;

    beforeEach(async () => {
      const Actor = await ethers.getContractFactory("RejectingActor");
      actor = await Actor.deploy();
      await actor.deployed();
    });

    it("từ chối rút khi không có tiền chờ", async () => {
      await expect(escrow.connect(stranger).withdraw()).to.be.revertedWith(
        "Nothing to withdraw"
      );
    });

    it("không rút được hai lần", async () => {
      await listProperty();
      await depositDeposit("2");
      await escrow.connect(buyer).cancelSale(NFT_ID);

      await escrow.connect(buyer).withdraw();
      await expect(escrow.connect(buyer).withdraw()).to.be.revertedWith(
        "Nothing to withdraw"
      );
    });

    it("buyer từ chối nhận ETH không chặn được seller hủy giao dịch", async () => {
      await listProperty();
      await actor.deposit(escrow.address, NFT_ID, { value: eth("2") });
      expect(await escrow.buyer(NFT_ID)).to.equal(actor.address);

      await expect(escrow.connect(seller).cancelSale(NFT_ID))
        .to.emit(escrow, "BuyerRefunded")
        .withArgs(NFT_ID, actor.address, eth("2"));

      // NFT về lại seller, tiền cọc chờ actor tự rút.
      expect(await realEstate.ownerOf(NFT_ID)).to.equal(seller.address);
      expect(await escrow.isListed(NFT_ID)).to.equal(false);
      expect(await escrow.pendingWithdrawals(actor.address)).to.equal(eth("2"));

      // Actor vẫn từ chối ETH thì chỉ actor bị ảnh hưởng.
      await expect(actor.withdraw(escrow.address)).to.be.revertedWith(
        "Withdraw failed"
      );
      expect(await escrow.pendingWithdrawals(actor.address)).to.equal(eth("2"));

      await actor.setAcceptEther(true);
      await actor.withdraw(escrow.address);
      expect(await balanceOf(actor.address)).to.equal(eth("2"));
      expect(await escrow.getBalance()).to.equal(0);
    });

    it("seller từ chối nhận ETH không chặn được finalize", async () => {
      await actor.mintAndList(realEstate.address, escrow.address, eth(PRICE), eth(ESCROW));
      const tokenId = 2;
      expect(await escrow.sellerOf(tokenId)).to.equal(actor.address);

      await depositDeposit(PRICE, buyer, tokenId);
      await passInspection(tokenId, true);
      await actor.approveSale(escrow.address, tokenId);

      await expect(escrow.connect(inspector).finalizeSale(tokenId))
        .to.emit(escrow, "SellerPaid")
        .withArgs(tokenId, actor.address, eth(PRICE));

      expect(await realEstate.ownerOf(tokenId)).to.equal(buyer.address);
      expect(await escrow.saleCompleted(tokenId)).to.equal(true);
      expect(await escrow.pendingWithdrawals(actor.address)).to.equal(eth(PRICE));
    });
  });

  describe("Quản lý tài liệu", () => {
    const addDocument = (
      tokenId = NFT_ID,
      signer = seller,
      cid = "QmFileCid",
      metadataCid = "QmMetadataCid",
      name = "Sổ hồng"
    ) =>
      realEstate
        .connect(signer)
        .addDocument(
          tokenId,
          cid,
          metadataCid,
          name,
          "Mô tả tài liệu",
          "application/pdf",
          1024
        );

    it("chủ NFT thêm tài liệu và đọc lại đúng dữ liệu", async () => {
      await expect(addDocument()).to.emit(realEstate, "DocumentAdded");

      const docs = await realEstate.getPropertyDocuments(NFT_ID);
      expect(docs.cids[0]).to.equal("QmFileCid");
      expect(docs.metadataCids[0]).to.equal("QmMetadataCid");
      expect(docs.names[0]).to.equal("Sổ hồng");
      expect(docs.descriptions[0]).to.equal("Mô tả tài liệu");
      expect(docs.fileTypes[0]).to.equal("application/pdf");
      expect(docs.fileSizes[0]).to.equal(1024);
      expect(docs.uploadedBys[0]).to.equal(seller.address);
      expect(docs.uploadedAts[0]).to.be.gt(0);
      expect(await realEstate.propertyDocumentCount(NFT_ID)).to.equal(1);
    });

    it("nhiều tài liệu được lưu theo đúng thứ tự", async () => {
      await addDocument(NFT_ID, seller, "Qm1", "QmMeta1", "Tài liệu 1");
      await addDocument(NFT_ID, seller, "Qm2", "QmMeta2", "Tài liệu 2");

      const docs = await realEstate.getPropertyDocuments(NFT_ID);
      expect(docs.cids.length).to.equal(2);
      expect(docs.cids[0]).to.equal("Qm1");
      expect(docs.cids[1]).to.equal("Qm2");
      expect(await realEstate.propertyDocumentCount(NFT_ID)).to.equal(2);
    });

    it("không cho người không sở hữu thêm tài liệu", async () => {
      await expect(
        addDocument(NFT_ID, stranger)
      ).to.be.revertedWith("Only owner can add document.");
    });

    it("từ chối CID rỗng hoặc tên tài liệu rỗng", async () => {
      await expect(
        addDocument(NFT_ID, seller, "", "QmMeta")
      ).to.be.revertedWith("CID cannot be empty.");
      await expect(
        addDocument(NFT_ID, seller, "QmFile", "QmMeta", "")
      ).to.be.revertedWith("Document name cannot be empty.");
    });

    it("sau khi chuyển NFT, chủ mới mới được thêm tài liệu", async () => {
      await realEstate
        .connect(seller)
        .transferFrom(seller.address, buyer.address, NFT_ID);

      await expect(
        addDocument(NFT_ID, seller)
      ).to.be.revertedWith("Only owner can add document.");

      await addDocument(NFT_ID, buyer, "QmBuyer", "QmBuyerMeta", "Tài liệu buyer");
      const docs = await realEstate.getPropertyDocuments(NFT_ID);
      expect(docs.cids[0]).to.equal("QmBuyer");
      expect(docs.uploadedBys[0]).to.equal(buyer.address);
    });

    it("seller thêm tài liệu qua Escrow khi NFT đang được niêm yết", async () => {
      await listProperty();

      await expect(
        escrow
          .connect(seller)
          .addPropertyDocument(
            NFT_ID,
            "QmListedFile",
            "QmListedMeta",
            "Tài liệu khi đang list",
            "Mô tả",
            "application/pdf",
            2048
          )
      )
        .to.emit(realEstate, "DocumentAdded");

      const docs = await realEstate.getPropertyDocuments(NFT_ID);
      expect(docs.cids[0]).to.equal("QmListedFile");
      expect(docs.uploadedBys[0]).to.equal(seller.address);
      expect(docs.fileSizes[0]).to.equal(2048);
    });

    it("chỉ seller được thêm tài liệu qua Escrow", async () => {
      await listProperty();

      for (const signer of [buyer, inspector, stranger]) {
        await expect(
          escrow
            .connect(signer)
            .addPropertyDocument(
              NFT_ID,
              "QmX",
              "QmY",
              "Tài liệu",
              "",
              "application/pdf",
              1
            )
        ).to.be.revertedWith("Only seller can add document");
      }
    });

    it("không thêm tài liệu qua Escrow khi NFT chưa list", async () => {
      await expect(
        escrow
          .connect(seller)
          .addPropertyDocument(
            NFT_ID,
            "QmX",
            "QmY",
            "Tài liệu",
            "",
            "application/pdf",
            1
          )
      ).to.be.revertedWith("NFT not listed");
    });
  });
});
