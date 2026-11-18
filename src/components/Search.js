function Search({ value, onChange }) {
  return (
    <div className="search-box">
      <input
        type="search"
        className="search-box__input"
        placeholder="Enter an address, neighborhood, city, or ZIP code"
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
  );
}

export default Search;
