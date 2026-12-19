# order

Turns a cart into an order. On checkout it:

1. reads the cart from the cart service,
2. fetches the current price of each item from product-catalog,
3. saves the order in Redis,
4. clears the cart.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | `200 {"status":"ok"}` |
| POST | `/api/orders` | Body `{ sessionId }`. Returns `201` with the order. |
| GET | `/api/orders/:sessionId` | `{ sessionId, orders: [...] }`: the 50 most recent orders, newest first. |

`POST /api/orders` returns these errors:

- `400` when the cart is empty.
- `409` when a product in the cart no longer exists.
- `502` when the cart or product-catalog service can't be reached.

If the order is saved but clearing the cart fails, the order still succeeds and a warning is logged.

Each order has `id` (a UUID), `sessionId`, `status`, `items` (each with `productId`, `name`, `imageUrl`, `price`, `qty` and `lineTotal`), `itemCount`, `total`, `currency` and `createdAt`. Totals are computed in cents.

## Redis keys

- `order:<id>` holds the order JSON.
- `orders:session:<sessionId>` is a list of order ids, newest first.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3003` | |
| `REDIS_HOST` | `localhost` | |
| `REDIS_PORT` | `6379` | |
| `CART_URL` | `http://localhost:3002` | |
| `PRODUCT_CATALOG_URL` | `http://localhost:3001` | |
| `UPSTREAM_TIMEOUT_MS` | `5000` | Timeout for each call to the cart and catalog services. |
| `SHUTDOWN_DELAY_MS` | `0` | Use about `5000` in Kubernetes. |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | |
| `LOG_LEVEL` | `info` | |

## Run

```sh
npm install
REDIS_HOST=localhost npm start
```
