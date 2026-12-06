import IPFSImage from "./IPFSImage";
import { formatPropertyPrice, isRentProperty } from "../utils/propertyPrice";

function Card({ property, onSelect }) {
  return (
    <article className="card" onClick={() => onSelect(property)}>
      <div className="card__image">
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
