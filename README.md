# Real Estate DApp

Ứng dụng phi tập trung (DApp) mua bán và cho thuê bất động sản: mỗi bất động sản là một NFT (ERC-721), giao dịch mua bán đi qua hợp đồng **Escrow**, cho thuê đi qua hợp đồng **Rental**, hình ảnh và tài liệu lưu trên **IPFS** (Pinata).

> Dự án phục vụ môn học, chỉ chạy trên mạng Hardhat local. Không dùng với tiền thật, mainnet hay testnet.

## Tính năng

| Nhóm | Tính năng |
|------|-----------|
| Ví | Kết nối MetaMask, báo lỗi khi chưa cài ví / từ chối kết nối / sai mạng; xem danh sách ở chế độ chỉ đọc khi chưa kết nối ví |
| Mua bán (Escrow) | Đặt cọc nhiều lần hoặc mua đủ giá, seller approve, inspector kiểm định và finalize, hủy giao dịch, rút tiền (pull payment) |
| Cho thuê (Rental) | Đăng tin cho thuê bằng ETH, thuê (cọc + tháng đầu), trả tiền thuê theo kỳ 30 ngày, kết thúc hợp đồng và hoàn cọc, thu cọc khi người thuê trễ hạn quá 7 ngày |
| Đăng tin | Trang **Sell** và **Rent**: upload ảnh + metadata lên IPFS, mint NFT, niêm yết on-chain; có thể "Tiếp tục" khi một bước thất bại mà không upload/mint lặp |
| Tài liệu | Upload tài liệu (PDF, ảnh...) lên IPFS và ghi CID on-chain; xem file và metadata qua gateway IPFS |
| Khác | Tìm kiếm theo tên/địa chỉ/thành phố, form liên hệ môi giới, điều hướng bằng bàn phím |

## Công nghệ

- **Smart contract:** Solidity 0.8.17, Hardhat 2, OpenZeppelin ERC-721
- **Frontend:** React 18 (Create React App), ethers.js v5
- **Backend IPFS:** Express (`server/index.js`) làm proxy tới Pinata, giữ API key ở phía server

## Cấu trúc thư mục

```
contracts/
  RealEstate.sol        NFT bất động sản + lưu tài liệu on-chain
  Escrow.sol            Mua bán qua escrow
  Rental.sol            Cho thuê
  test/RejectingActor.sol  Contract chỉ dùng trong test
scripts/
  deploy.js             Deploy contract, tạo dữ liệu mẫu, xuất ABI + src/config.json
  dev.js                Chạy đồng thời IPFS server và React (npm run dev)
  export-accounts.js    Sinh docs/test-accounts.md
  test-finalize.js      Kịch bản e2e mua bán
  test-rental.js        Kịch bản e2e cho thuê
server/index.js         API /api/ipfs/* (status, pin-file, pin-json)
src/
  App.js                Kết nối ví, điều hướng Buy / Rent / Sell
  components/           Home, SellPage, RentPage, RentalPanel, WithdrawPanel, ...
  abis/, config.json    Sinh bởi scripts/deploy.js
  __tests__/            Test React (Jest)
test/                   Test smart contract (Hardhat + Chai)
public/metadata/        Metadata mẫu cho 7 NFT tạo khi deploy
docs/test-accounts.md   Tài khoản Hardhat dùng để demo
```

## Yêu cầu

- Node.js 18 trở lên (bản LTS) và npm — đã thử với Node.js 24
- Trình duyệt có tiện ích **MetaMask**
- (Tùy chọn) Tài khoản [Pinata](https://pinata.cloud) để dùng trang Sell, Rent và upload tài liệu. Không có Pinata vẫn xem được danh sách và chạy được toàn bộ luồng mua bán / cho thuê với dữ liệu mẫu.

## Cài đặt và chạy

```bash
npm install
cp .env.example .env      # rồi điền PINATA_JWT nếu muốn dùng IPFS
```

Mở 3 terminal:

```bash
# Terminal 1 — blockchain local (giữ chạy suốt buổi demo)
npm run node

# Terminal 2 — deploy contract và tạo dữ liệu mẫu (chạy lại mỗi khi restart node)
npm run deploy

# Terminal 3 — IPFS server (cổng 4000) + giao diện React (cổng 3000)
npm run dev
```

Mở http://localhost:3000. Lệnh deploy tạo sẵn:

- NFT **#1–#6**: đang rao bán qua Escrow (giá 8–20 ETH).
- NFT **#7 "Riverside Apartment"**: đang cho thuê 0.5 ETH/tháng, cọc 1 ETH, 12 tháng.

Địa chỉ contract trên node mới luôn giống nhau, nên `src/config.json` không đổi giữa các lần deploy.

### Cấu hình MetaMask

1. Thêm mạng: RPC `http://127.0.0.1:8545`, chain ID `31337`, ký hiệu `ETH`.
2. Import các tài khoản test trong [docs/test-accounts.md](docs/test-accounts.md) (Seller, Buyer, Inspector...).
3. Mỗi lần restart `npm run node`, vào **Settings → Advanced → Clear activity tab data** để tránh lỗi nonce.

## Kịch bản demo

### Mua bán (Escrow)

| Bước | Tài khoản | Thao tác |
|------|-----------|----------|
| 1 | Buyer (#1) | Mở một bất động sản #1–#6, bấm **Deposit** (≥ cọc tối thiểu) hoặc **Buy (full price)** |
| 2 | Seller (#0) | Mở lại bất động sản, bấm **Approve as seller** |
| 3 | Buyer (#1) | Nếu mới đặt cọc một phần: bấm **Pay remaining** |
| 4 | Inspector (#2) | Bấm **Mark inspection passed**, rồi **Finalize sale** |
| 5 | Seller (#0) | Bấm **Rút tiền** trên banner để nhận tiền bán về ví |

Trước bước 4, buyer / seller / inspector đều có thể hủy giao dịch. Tiền cọc khi đó được ghi nhận để buyer bấm **Rút tiền**.

### Cho thuê (Rental)

| Bước | Tài khoản | Thao tác |
|------|-----------|----------|
| 1 | Buyer (#1) hoặc #3 | Mở **#7 Riverside Apartment**, bấm **Thuê ngay (1.5 ETH)** (cọc + tháng đầu) |
| 2 | Người thuê | Bấm **Trả tiền thuê kỳ N** cho các kỳ tiếp theo |
| 3 | Seller (#0, chủ nhà) | Bấm **Rút tiền** trên banner "tiền thuê nhận được" |
| 4 | Người thuê hoặc chủ nhà | Khi đã trả đủ và hết hạn: **Kết thúc hợp đồng** → người thuê rút lại tiền cọc, NFT về chủ nhà |
| 4' | Seller (#0, chủ nhà) | Nếu người thuê trễ hạn quá 7 ngày: **Thu tiền cọc và chấm dứt hợp đồng** |

Muốn tự đăng tin cho thuê với thời hạn ngắn (ví dụ 1 tháng) để demo nhanh, dùng trang **Rent** (cần Pinata).

**Tua nhanh thời gian** trên node local để demo hết hạn / trễ hạn:

```bash
npx hardhat console --network localhost
> await network.provider.send("evm_increaseTime", [38 * 24 * 60 * 60])  // 38 ngày
> await network.provider.send("evm_mine")
```

Sau đó mở lại bất động sản để giao diện đọc thời gian mới của blockchain.

## Biến môi trường (`.env`)

| Biến | Mặc định | Ý nghĩa |
|------|----------|---------|
| `PINATA_JWT` | — | JWT của Pinata (hoặc dùng `PINATA_API_KEY` + `PINATA_SECRET_KEY`). Chỉ server đọc |
| `IPFS_SERVER_PORT` | `4000` | Cổng IPFS server |
| `IPFS_MAX_FILE_SIZE_MB` | `50` | Dung lượng file tối đa |
| `IPFS_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Origin trình duyệt được gọi API upload |
| `IPFS_RATE_LIMIT_MAX` / `IPFS_RATE_LIMIT_WINDOW_MS` | `30` / `60000` | Giới hạn số lần upload mỗi IP (`0` = tắt) |
| `REACT_APP_IPFS_GATEWAY` | `https://ipfs.io/ipfs` | Gateway đọc file IPFS |
| `REACT_APP_READONLY_RPC_URL` | `http://127.0.0.1:8545` | RPC chỉ đọc khi chưa kết nối ví (`none` = tắt) |
| `REACT_APP_AGENT_EMAIL` / `REACT_APP_CONTACT_ENDPOINT` | — | Email nhận liên hệ / endpoint POST cho form liên hệ |
| `METADATA_BASE_URI` | `/metadata` | Gốc tokenURI của NFT mẫu khi deploy (ví dụ `ipfs://<CID>`) |

Biến `REACT_APP_*` được đọc khi khởi động React, nên cần chạy lại `npm run dev` sau khi sửa.

## Kiểm thử

```bash
npm run compile           # biên dịch contract
npm run test:contracts    # test smart contract (Hardhat)
npm run test:react        # test giao diện và IPFS server (Jest)
npm run build             # build production

npx hardhat run scripts/test-finalize.js   # e2e mua bán
npx hardhat run scripts/test-rental.js     # e2e cho thuê (có tua thời gian)
```

## Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|------------|-----------|
| MetaMask báo lỗi nonce / giao dịch treo sau khi restart node | Settings → Advanced → Clear activity tab data |
| "Mạng hiện tại (chainId ...) chưa được hỗ trợ" | Chuyển MetaMask sang mạng Hardhat Local (31337) |
| Danh sách trống | Kiểm tra `npm run node` đang chạy và đã `npm run deploy` |
| Nút Sell/Rent bị khóa, báo chưa cấu hình Pinata | Điền `PINATA_JWT` trong `.env` và chạy lại `npm run dev` |
| Upload bị lỗi 403 | Mở web qua địa chỉ khác `localhost:3000` → thêm địa chỉ đó vào `IPFS_ALLOWED_ORIGINS` |
| "Chưa cấu hình contract Rental" | Chạy lại `npm run deploy` để cập nhật `src/config.json` |

## Giới hạn (phạm vi môn học)

- Chỉ chạy trên Hardhat local; contract chưa được audit.
- Cho thuê: hết hạn thì hoàn đủ tiền cọc (chủ nhà không trừ tiền hư hỏng), người thuê không chấm dứt hợp đồng sớm được.
- Mua bán: inspector chỉ có nút "đạt"; kiểm định không đạt thì hủy giao dịch.
- Form liên hệ không gửi email thật nếu chưa cấu hình endpoint: lưu trên trình duyệt và mở ứng dụng email.
