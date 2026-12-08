// SPDX-License-Identifier: MIT
pragma solidity ^0.8.17;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";

contract RealEstate is ERC721URIStorage { 
    uint256 private _lastTokenId; // NFT đầu tiên có id = 1

    // Cấu trúc lưu thông tin tài liệu đính kèm với bất động sản
    struct Document {
        string cid;          // CID của file trên IPFS
        string metadataCid;  // CID của metadata JSON trên IPFS
        string name;         // Tên tài liệu
        string description;  // Mô tả tài liệu
        string fileType;     // Loại file (image/png, application/pdf, ...)
        uint256 fileSize;    // Kích thước file (byte)
        address uploadedBy;  // Địa chỉ ví upload tài liệu
        uint256 uploadedAt;  // Thời gian upload (block timestamp)
    }

    // Mapping: tokenId => danh sách tài liệu
    mapping(uint256 => Document[]) public propertyDocuments;

    // Đếm số tài liệu của mỗi property
    mapping(uint256 => uint256) public propertyDocumentCount;

    // Sự kiện khi thêm tài liệu mới
    event DocumentAdded(
        uint256 indexed tokenId,
        string cid,
        string metadataCid,
        string name,
        address indexed uploadedBy,
        uint256 uploadedAt
    );

    constructor() ERC721("Real Estate", "REAL") {}

    function mint(string memory _tokenURI) public returns (uint256) {
        _lastTokenId++;
        uint256 newId = _lastTokenId;
        _safeMint(msg.sender, newId);
        _setTokenURI(newId, _tokenURI);

        return newId;
    }

    /**
     * @dev Thêm tài liệu đính kèm vào bất động sản.
     * Chỉ chủ sở hữu của NFT (tokenId) mới được gọi hàm này.
     */
    function addDocument(
        uint256 _tokenId,
        string memory _cid,
        string memory _metadataCid,
        string memory _name,
        string memory _description,
        string memory _fileType,
        uint256 _fileSize
    ) public {
        require(_ownerOf(_tokenId) == msg.sender, "Only owner can add document.");
        _addDocument(
            _tokenId,
            _cid,
            _metadataCid,
            _name,
            _description,
            _fileType,
            _fileSize,
            msg.sender
        );
    }

    /**
     * @dev Cho phép contract đang giữ NFT (ví dụ Escrow) ghi tài liệu thay mặt
     * seller. Chỉ owner hiện tại của NFT (msg.sender) được gọi, và contract gọi
     * phải tự kiểm tra quyền của người dùng trước khi forward.
     */
    function addDocumentFor(
        uint256 _tokenId,
        string memory _cid,
        string memory _metadataCid,
        string memory _name,
        string memory _description,
        string memory _fileType,
        uint256 _fileSize,
        address _uploadedBy
    ) public {
        require(_ownerOf(_tokenId) == msg.sender, "Only owner can add document.");
        require(_uploadedBy != address(0), "Uploader cannot be zero address.");
        _addDocument(
            _tokenId,
            _cid,
            _metadataCid,
            _name,
            _description,
            _fileType,
            _fileSize,
            _uploadedBy
        );
    }

    function _addDocument(
        uint256 _tokenId,
        string memory _cid,
        string memory _metadataCid,
        string memory _name,
        string memory _description,
        string memory _fileType,
        uint256 _fileSize,
        address _uploadedBy
    ) private {
        require(bytes(_cid).length > 0, "CID cannot be empty.");
        require(bytes(_name).length > 0, "Document name cannot be empty.");

        propertyDocumentCount[_tokenId]++;

        Document memory newDoc = Document({
            cid: _cid,
            metadataCid: _metadataCid,
            name: _name,
            description: _description,
            fileType: _fileType,
            fileSize: _fileSize,
            uploadedBy: _uploadedBy,
            uploadedAt: block.timestamp
        });

        emit DocumentAdded(
            _tokenId,
            _cid,
            _metadataCid,
            _name,
            _uploadedBy,
            block.timestamp
        );

        propertyDocuments[_tokenId].push(newDoc);
    }

    /**
     * @dev Lấy danh sách tài liệu của một bất động sản
     */
    function getPropertyDocuments(uint256 _tokenId)
        public
        view
        returns (
            string[] memory cids,
            string[] memory metadataCids,
            string[] memory names,
            string[] memory descriptions,
            string[] memory fileTypes,
            uint256[] memory fileSizes,
            address[] memory uploadedBys,
            uint256[] memory uploadedAts
        )
    {
        Document[] storage docs = propertyDocuments[_tokenId];
        uint256 count = docs.length;

        cids = new string[](count);
        metadataCids = new string[](count);
        names = new string[](count);
        descriptions = new string[](count);
        fileTypes = new string[](count);
        fileSizes = new uint256[](count);
        uploadedBys = new address[](count);
        uploadedAts = new uint256[](count);

        for (uint256 i = 0; i < count; i++) {
            cids[i] = docs[i].cid;
            metadataCids[i] = docs[i].metadataCid;
            names[i] = docs[i].name;
            descriptions[i] = docs[i].description;
            fileTypes[i] = docs[i].fileType;
            fileSizes[i] = docs[i].fileSize;
            uploadedBys[i] = docs[i].uploadedBy;
            uploadedAts[i] = docs[i].uploadedAt;
        }
    }

    function totalSupply() public view returns (uint256) {
        return _lastTokenId;
    }
}