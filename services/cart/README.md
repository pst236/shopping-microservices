# cart

Stores shopping carts in Redis, keyed by `sessionId`. Each cart is one Redis hash, `cart:<sessionId>`, mapping `productId` to quantity. The cart stores only ids and quantities. Prices come from product-catalog.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | `200 {"status":"ok"}` |
| GET | `/api/cart/:sessionId` | `{ sessionId, items: [{ productId, qty }] }` |
| POST | `/api/cart/:sessionId/items` | Body `{ productId, qty }`. `qty` defaults to 1 and is added to the current quantity. A negative `qty` decrements, and the item is removed when it reaches 0. Each item is capped at 99. |
| DELETE | `/api/cart/:sessionId/items/:productId` | Removes one item |
| DELETE | `/api/cart/:sessionId` | Empties the cart. The order service calls this after checkout. |

Every endpoint except `/health` returns the updated cart. A `sessionId` must be 8–128 characters from `[A-Za-z0-9_-]`.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3002` | |
| `REDIS_HOST` | `localhost` | |
| `REDIS_PORT` | `6379` | |
| `CART_TTL_SECONDS` | `604800` | A cart expires after 7 days without changes. |
| `SHUTDOWN_DELAY_MS` | `0` | Use about `5000` in Kubernetes. |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | |
| `LOG_LEVEL` | `info` | |

## Run

```sh
npm install
REDIS_HOST=localhost npm start
```
