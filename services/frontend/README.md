# frontend

Serves the shop UI from `public/`, written in plain HTML, CSS and JS with no build step. It also proxies the API to the backend services, keeping the full path:

| Path prefix | Proxied to |
| --- | --- |
| `/api/products` | `PRODUCT_CATALOG_URL` |
| `/api/cart` | `CART_URL` |
| `/api/orders` | `ORDER_URL` |

If a backend can't be reached, the proxy returns `502 {"error":"<service> service unavailable"}`. This service doesn't use Redis.

## UI

The UI uses hash routing, so no server-side fallback route is needed:

- `#/` shows the product grid.
- `#/search/<q>` shows search results, which call the CPU-heavy search endpoint.
- `#/product/<id>` shows a product's detail page.
- `#/cart` shows the cart and the checkout button.
- `#/orders/<id>` shows the order confirmation.
- `#/orders` shows the order history.

A random `sessionId` is generated once and kept in `localStorage` under `shop.sessionId`. The UI builds it with `crypto.getRandomValues` rather than `crypto.randomUUID`, because `randomUUID` only works over HTTPS and the demo may be served over plain HTTP.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | |
| `PRODUCT_CATALOG_URL` | `http://localhost:3001` | In Kubernetes, the catalog's Service URL, for example `http://product-catalog:3001` |
| `CART_URL` | `http://localhost:3002` | |
| `ORDER_URL` | `http://localhost:3003` | |
| `PROXY_TIMEOUT_MS` | `10000` | |
| `SHUTDOWN_DELAY_MS` | `0` | Use about `5000` in Kubernetes. |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | |
| `LOG_LEVEL` | `info` | |

## Run

```sh
npm install
npm start   # then open http://localhost:3000
```
