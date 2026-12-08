import IPFSImage from "./IPFSImage";
import { formatPropertyPrice, isRentProperty } from "../utils/propertyPrice";
import { LISTING_STATUS_LABELS } from "../utils/listingStatus";

function Card({ property, onSelect }) {
  const handleKeyDown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(property);
    }
  };

  return (
    <article
      className="card"
      role="button"
      tabIndex={0}
      aria-label={`Xem chi tiết ${property.name || `bất động sản #${property.id}`}`}
      onClick={() => onSelect(property)}
      onKeyDown={handleKeyDown}
    >
      <div className="card__image">
        {property.listingStatus && (
          <span
            className={`status-badge status-badge--${property.listingStatus}`}
          >
            {LISTING_STATUS_LABELS[property.listingStatus]}
          </span>
        )}
        <IPFSImage
          src={property.image}
          alt={property.name}
          fallback={
            <div className="card__image-placeholder">Không có hình ảnh</div>
          }
        />
      </div>

      <div className="card__info">
        <h4>
          {formatPropertyPrice(property)}
          {isRentProperty(property) && (
            <span className="card__badge"> · Cho thuê</span>
          )}
        </h4>

        <p>
          <strong>{property.bedrooms}</strong> bds |{" "}
          <strong>{property.bathrooms}</strong> ba |{" "}
          <strong>{property.area}</strong> sqft
        </p>

        <p>{property.address}</p>
      </div>
    </article>
  );
}

export default Card;
