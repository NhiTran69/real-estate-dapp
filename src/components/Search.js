const TYPE_OPTIONS = [
  { value: "all", label: "Tất cả" },
  { value: "buy", label: "Mua (Buy)" },
  { value: "rent", label: "Thuê (Rent)" },
];

const STATUS_OPTIONS = [
  { value: "all", label: "Tất cả" },
  { value: "available", label: "Sẵn sàng giao dịch" },
  { value: "in_progress", label: "Đang ký quỹ - Đang thuê" },
  { value: "sold", label: "Đã bán" },
];

const SORT_OPTIONS = [
  { value: "default", label: "Mặc định" },
  { value: "price_asc", label: "Giá tăng dần" },
  { value: "price_desc", label: "Giá giảm dần" },
];

function FilterSelect({ name, label, options, value, onChange }) {
  return (
    <label className="search-filters__field">
      <span>{label}</span>
      <select
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Search({ value, onChange, filters, onFiltersChange }) {
  const updateFilter = (key) => (nextValue) =>
    onFiltersChange({ ...filters, [key]: nextValue });

  return (
    <div className="search">
      <div className="search-box">
        <input
          type="search"
          className="search-box__input"
          placeholder="Tìm theo tên, địa chỉ hoặc thành phố"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label="Tìm kiếm bất động sản"
        />

        {value && (
          <button
            type="button"
            className="search-box__clear"
            onClick={() => onChange("")}
            aria-label="Clear search"
            title="Xóa nội dung tìm kiếm"
          >
            ×
          </button>
        )}
      </div>

      {filters && onFiltersChange && (
        <div className="search-filters">
          <FilterSelect
            name="type"
            label="Loại"
            options={TYPE_OPTIONS}
            value={filters.type}
            onChange={updateFilter("type")}
          />
          <FilterSelect
            name="status"
            label="Trạng thái"
            options={STATUS_OPTIONS}
            value={filters.status}
            onChange={updateFilter("status")}
          />
          <FilterSelect
            name="sort"
            label="Sắp xếp"
            options={SORT_OPTIONS}
            value={filters.sort}
            onChange={updateFilter("sort")}
          />
        </div>
      )}
    </div>
  );
}

export default Search;
