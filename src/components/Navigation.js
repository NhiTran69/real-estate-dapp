function Navigation({
  account,
  onConnect,
  onViewChange,
  connecting = false,
  currentView = "properties",
}) {
  const shortAccount = account
    ? `${account.substring(0, 6)}...${account.substring(account.length - 4)}`
    : "";

  const link = (view, label) => (
    <a
      href={`#${view}`}
      className={currentView === view ? "navigation__link--active" : ""}
      aria-current={currentView === view ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        if (onViewChange) onViewChange(view);
      }}
    >
      {label}
    </a>
  );

  return (
    <nav className="navigation">
      <ul className="navigation__links">
        <li>{link("properties", "Buy")}</li>
        <li>{link("rent", "Rent")}</li>
        <li>{link("sell", "Sell")}</li>
      </ul>

      <a className="navigation__brand" href="/">
        <span className="navigation__logo">⌂</span>
        <span>Real Estate</span>
      </a>

      <button
        type="button"
        className="navigation__connect"
        onClick={onConnect}
        disabled={connecting}
        title={account || "Kết nối MetaMask"}
      >
        {connecting ? "Connecting..." : shortAccount || "Connect"}
      </button>
    </nav>
  );
}

export default Navigation;
