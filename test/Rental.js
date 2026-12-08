// Chạy: npx hardhat test
const { ethers } = require("hardhat");
const { expect } = require("chai");

describe("Rental", () => {
  const TOKEN_ID = 1;
  const RENT = "1";
  const DEPOSIT = "2";
  const MONTHS = 3;
  const DAY = 24 * 60 * 60;
  const PERIOD = 30 * DAY;
  const GRACE = 7 * DAY;
  const ZERO_ADDRESS = ethers.constants.AddressZero;
  const STATUS = { None: 0, Listed: 1, Active: 2 };

  let landlord;
  let tenant;
  let stranger;
  let realEstate;
  let rental;

  const eth = (value) => ethers.utils.parseEther(String(value));
  const increaseTime = async (seconds) => {
    await ethers.provider.send("evm_increaseTime", [seconds]);
    await ethers.provider.send("evm_mine", []);
  };

  const list = (signer = landlord, rent = RENT, deposit = DEPOSIT, months = MONTHS) =>
    rental.connect(signer).listForRent(TOKEN_ID, eth(rent), eth(deposit), months);

  const start = (signer = tenant, value = eth(DEPOSIT).add(eth(RENT))) =>
    rental.connect(signer).startLease(TOKEN_ID, { value });

  const payRent = (signer = tenant, value = eth(RENT)) =>
    rental.connect(signer).payRent(TOKEN_ID, { value });

  beforeEach(async () => {
    [landlord, tenant, stranger] = await ethers.getSigners();

    const RealEstate = await ethers.getContractFactory("RealEstate");
    realEstate = await RealEstate.deploy();
    await realEstate.deployed();

    const Rental = await ethers.getContractFactory("Rental");
    rental = await Rental.deploy(realEstate.address);
    await rental.deployed();

    await realEstate.connect(landlord).mint("ipfs://rent/1.json");
    await realEstate.connect(landlord).approve(rental.address, TOKEN_ID);
  });

  describe("Niêm yết cho thuê", () => {
    it("landlord list: NFT chuyển vào Rental và lưu đúng điều khoản", async () => {
      await expect(list())
        .to.emit(rental, "RentalListed")
        .withArgs(TOKEN_ID, landlord.address, eth(RENT), eth(DEPOSIT), MONTHS);

      expect(await realEstate.ownerOf(TOKEN_ID)).to.equal(rental.address);
      const info = await rental.rentals(TOKEN_ID);
      expect(info.landlord).to.equal(landlord.address);
      expect(info.tenant).to.equal(ZERO_ADDRESS);
      expect(info.monthlyRent).to.equal(eth(RENT));
      expect(info.securityDeposit).to.equal(eth(DEPOSIT));
      expect(info.leaseMonths).to.equal(MONTHS);
      expect(info.status).to.equal(STATUS.Listed);
    });

    it("chỉ chủ NFT được list", async () => {
      await expect(list(stranger)).to.be.revertedWith("Only NFT owner can list");
    });

    it("không list trùng", async () => {
      await list();
      await expect(list()).to.be.revertedWith("Already listed for rent");
    });

    it("từ chối tiền thuê 0 và thời hạn không hợp lệ", async () => {
      await expect(list(landlord, "0")).to.be.revertedWith(
        "Monthly rent must be greater than zero"
      );
      await expect(list(landlord, RENT, DEPOSIT, 0)).to.be.revertedWith(
        "Invalid lease term"
      );
      await expect(list(landlord, RENT, DEPOSIT, 121)).to.be.revertedWith(
        "Invalid lease term"
      );
    });

    it("cho phép tiền cọc bằng 0", async () => {
      await list(landlord, RENT, "0");
      await start(tenant, eth(RENT));
      expect((await rental.rentals(TOKEN_ID)).status).to.equal(STATUS.Active);
    });

    it("landlord hủy tin khi chưa có tenant: NFT về lại landlord", async () => {
      await list();
      await expect(rental.connect(landlord).cancelListing(TOKEN_ID))
        .to.emit(rental, "RentalCancelled")
        .withArgs(TOKEN_ID, landlord.address);

      expect(await realEstate.ownerOf(TOKEN_ID)).to.equal(landlord.address);
      expect((await rental.rentals(TOKEN_ID)).status).to.equal(STATUS.None);
    });

    it("không hủy được khi đã có tenant hoặc không phải landlord", async () => {
      await list();
      await expect(rental.connect(stranger).cancelListing(TOKEN_ID)).to.be.revertedWith(
        "Only landlord can cancel"
      );
      await start();
      await expect(rental.connect(landlord).cancelListing(TOKEN_ID)).to.be.revertedWith(
        "Not available for cancel"
      );
    });
  });

  describe("Bắt đầu hợp đồng", () => {
    beforeEach(async () => {
      await list();
    });

    it("tenant trả cọc + tháng đầu; landlord được ghi nhận tháng đầu", async () => {
      await expect(start())
        .to.emit(rental, "LeaseStarted")
        .and.to.emit(rental, "RentPaid")
        .withArgs(TOKEN_ID, tenant.address, eth(RENT), 1);

      const info = await rental.rentals(TOKEN_ID);
      expect(info.tenant).to.equal(tenant.address);
      expect(info.paidMonths).to.equal(1);
      expect(info.status).to.equal(STATUS.Active);
      expect(await rental.pendingWithdrawals(landlord.address)).to.equal(eth(RENT));
      expect(await rental.getBalance()).to.equal(eth(DEPOSIT).add(eth(RENT)));
      expect(await rental.nextPaymentDue(TOKEN_ID)).to.equal(
        info.startTime.add(PERIOD)
      );
      expect(await rental.leaseEnd(TOKEN_ID)).to.equal(
        info.startTime.add(PERIOD * MONTHS)
      );
    });

    it("từ chối khi trả sai số tiền", async () => {
      await expect(start(tenant, eth(RENT))).to.be.revertedWith(
        "Must pay deposit plus first month rent"
      );
      await expect(start(tenant, eth("10"))).to.be.revertedWith(
        "Must pay deposit plus first month rent"
      );
    });

    it("landlord không tự thuê nhà của mình", async () => {
      await expect(start(landlord)).to.be.revertedWith(
        "Landlord cannot rent own property"
      );
    });

    it("không cho người thứ hai thuê khi đã có tenant", async () => {
      await start();
      await expect(start(stranger)).to.be.revertedWith("Not available for rent");
    });
  });

  describe("Trả tiền thuê", () => {
    beforeEach(async () => {
      await list();
      await start();
    });

    it("tenant trả kỳ tiếp theo, landlord được cộng dồn", async () => {
      await expect(payRent())
        .to.emit(rental, "RentPaid")
        .withArgs(TOKEN_ID, tenant.address, eth(RENT), 2);

      expect((await rental.rentals(TOKEN_ID)).paidMonths).to.equal(2);
      expect(await rental.pendingWithdrawals(landlord.address)).to.equal(eth("2"));
    });

    it("chỉ tenant được trả và phải đúng số tiền", async () => {
      await expect(payRent(stranger)).to.be.revertedWith("Only tenant can pay rent");
      await expect(payRent(tenant, eth("0.5"))).to.be.revertedWith(
        "Incorrect rent amount"
      );
    });

    it("không trả vượt số tháng của hợp đồng", async () => {
      await payRent();
      await payRent();
      expect(await rental.nextPaymentDue(TOKEN_ID)).to.equal(0);
      await expect(payRent()).to.be.revertedWith("Lease already fully paid");
    });
  });

  describe("Kết thúc hợp đồng", () => {
    beforeEach(async () => {
      await list();
      await start();
    });

    it("hết hạn và trả đủ: tenant rút lại toàn bộ cọc, NFT về landlord", async () => {
      await payRent();
      await payRent();
      await increaseTime(PERIOD * MONTHS);

      await expect(rental.connect(tenant).endLease(TOKEN_ID))
        .to.emit(rental, "LeaseEnded")
        .withArgs(TOKEN_ID, tenant.address, eth(DEPOSIT));

      expect(await realEstate.ownerOf(TOKEN_ID)).to.equal(landlord.address);
      expect((await rental.rentals(TOKEN_ID)).status).to.equal(STATUS.None);
      expect(await rental.pendingWithdrawals(tenant.address)).to.equal(eth(DEPOSIT));
      expect(await rental.pendingWithdrawals(landlord.address)).to.equal(eth("3"));

      await expect(rental.connect(tenant).withdraw()).to.changeEtherBalance(
        tenant,
        eth(DEPOSIT)
      );
      await expect(rental.connect(landlord).withdraw()).to.changeEtherBalance(
        landlord,
        eth("3")
      );
      expect(await rental.getBalance()).to.equal(0);
    });

    it("landlord cũng có thể kết thúc khi hết hạn", async () => {
      await payRent();
      await payRent();
      await increaseTime(PERIOD * MONTHS);
      await expect(rental.connect(landlord).endLease(TOKEN_ID)).to.emit(
        rental,
        "LeaseEnded"
      );
    });

    it("không kết thúc sớm dù đã trả trước đủ tiền", async () => {
      await payRent();
      await payRent();
      await expect(rental.connect(tenant).endLease(TOKEN_ID)).to.be.revertedWith(
        "Lease term not over"
      );
    });

    it("không kết thúc khi chưa trả đủ", async () => {
      await increaseTime(PERIOD * MONTHS);
      await expect(rental.connect(tenant).endLease(TOKEN_ID)).to.be.revertedWith(
        "Rent not fully paid"
      );
    });

    it("người ngoài không được kết thúc", async () => {
      await payRent();
      await payRent();
      await increaseTime(PERIOD * MONTHS);
      await expect(rental.connect(stranger).endLease(TOKEN_ID)).to.be.revertedWith(
        "Not authorized"
      );
    });

    it("có thể cho thuê lại sau khi kết thúc", async () => {
      await payRent();
      await payRent();
      await increaseTime(PERIOD * MONTHS);
      await rental.connect(tenant).endLease(TOKEN_ID);

      await realEstate.connect(landlord).approve(rental.address, TOKEN_ID);
      await list(landlord, "2", "1", 6);
      const info = await rental.rentals(TOKEN_ID);
      expect(info.monthlyRent).to.equal(eth("2"));
      expect(info.tenant).to.equal(ZERO_ADDRESS);
      expect(info.paidMonths).to.equal(0);
    });
  });

  describe("Trễ hạn", () => {
    beforeEach(async () => {
      await list();
      await start();
    });

    it("chưa quá hạn + thời gian ân hạn thì landlord không thu cọc được", async () => {
      await increaseTime(PERIOD + GRACE - DAY);
      expect(await rental.isOverdue(TOKEN_ID)).to.equal(false);
      await expect(rental.connect(landlord).claimDeposit(TOKEN_ID)).to.be.revertedWith(
        "Tenant is not overdue"
      );
    });

    it("trễ quá ân hạn: landlord thu cọc, chấm dứt hợp đồng, lấy lại NFT", async () => {
      await increaseTime(PERIOD + GRACE + DAY);
      expect(await rental.isOverdue(TOKEN_ID)).to.equal(true);

      await expect(rental.connect(landlord).claimDeposit(TOKEN_ID))
        .to.emit(rental, "DepositClaimed")
        .withArgs(TOKEN_ID, landlord.address, eth(DEPOSIT));

      expect(await realEstate.ownerOf(TOKEN_ID)).to.equal(landlord.address);
      expect((await rental.rentals(TOKEN_ID)).status).to.equal(STATUS.None);
      expect(await rental.pendingWithdrawals(landlord.address)).to.equal(
        eth(RENT).add(eth(DEPOSIT))
      );
      expect(await rental.pendingWithdrawals(tenant.address)).to.equal(0);
    });

    it("tenant trả bù trước khi landlord thu cọc thì không còn trễ hạn", async () => {
      await increaseTime(PERIOD + GRACE + DAY);
      await payRent();
      expect(await rental.isOverdue(TOKEN_ID)).to.equal(false);
      await expect(rental.connect(landlord).claimDeposit(TOKEN_ID)).to.be.revertedWith(
        "Tenant is not overdue"
      );
    });

    it("chỉ landlord được thu cọc", async () => {
      await increaseTime(PERIOD + GRACE + DAY);
      await expect(rental.connect(tenant).claimDeposit(TOKEN_ID)).to.be.revertedWith(
        "Only landlord can claim"
      );
    });
  });

  describe("Tài liệu và rút tiền", () => {
    it("landlord thêm tài liệu khi NFT đang được Rental giữ", async () => {
      await list();
      await rental
        .connect(landlord)
        .addPropertyDocument(TOKEN_ID, "QmCid", "QmMeta", "Hợp đồng thuê", "", "application/pdf", 10);

      const docs = await realEstate.getPropertyDocuments(TOKEN_ID);
      expect(docs.names[0]).to.equal("Hợp đồng thuê");
      expect(docs.uploadedBys[0]).to.equal(landlord.address);
    });

    it("chỉ landlord được thêm tài liệu qua Rental", async () => {
      await list();
      await expect(
        rental
          .connect(stranger)
          .addPropertyDocument(TOKEN_ID, "QmCid", "QmMeta", "X", "", "", 0)
      ).to.be.revertedWith("Only landlord can add document");
    });

    it("không rút khi không có tiền và không rút hai lần", async () => {
      await expect(rental.connect(stranger).withdraw()).to.be.revertedWith(
        "Nothing to withdraw"
      );
      await list();
      await start();
      await rental.connect(landlord).withdraw();
      await expect(rental.connect(landlord).withdraw()).to.be.revertedWith(
        "Nothing to withdraw"
      );
    });
  });
});
