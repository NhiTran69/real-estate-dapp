const { createProxyMiddleware } = require("http-proxy-middleware");

module.exports = function setupProxy(app) {
  const target =
    process.env.REACT_APP_IPFS_BACKEND_URL ||
    `http://localhost:${process.env.IPFS_SERVER_PORT || 4000}`;

  app.use(
    "/api",
    createProxyMiddleware({
      target,
      changeOrigin: true,
    })
  );
};
