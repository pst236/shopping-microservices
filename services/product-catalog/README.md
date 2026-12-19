# product-catalog

Serves the product list. On startup it seeds 50 sample products into Redis if none exist. The search endpoint is deliberately CPU-heavy, so the HPA has load to scale on.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | `200 {"status":"ok"}` |
| GET | `/api/products` | `{ products: [...] }`, all products |
| GET | `/api/products/search?q=` | Fuzzy search. Returns `{ query, count, tookMs, products: [...] }`, each product with a `score` from 0 to 1 |
| GET | `/api/products/:id` | One product, or 404 |

Each product has `id`, `name`, `description`, `price`, `category` and `imageUrl`. The images come from picsum.photos.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3001` | |
| `REDIS_HOST` | `localhost` | |
| `REDIS_PORT` | `6379` | |
| `SEARCH_HASH_ROUNDS` | `150000` | Number of extra SHA-256 rounds per search. It sets the CPU cost: about 50 ms on an Apple M-series core and roughly 75–100 ms on a typical EKS vCPU. Use `tookMs` in the response to tune it. |
| `IMAGE_BASE_URL` | `https://picsum.photos` | Placeholder image service. Read only when seeding. |
| `SHUTDOWN_DELAY_MS` | `0` | Wait this long after SIGTERM before closing the listener. Use about `5000` in Kubernetes. |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Force exit if draining takes longer than this. |
| `LOG_LEVEL` | `info` | One of `debug`, `info`, `warn`, `error`. |

## Notes

- Products are stored in the Redis hash `catalog:products`, with one field per product id. The seed data is deterministic, so replicas that start together write identical values. To re-seed, run `DEL catalog:products` and restart.
- The search cost is a fixed amount of work per request, not a fixed duration. When the pod hits its CPU limit and gets throttled, latency rises rather than the work shrinking, which matches real CPU-bound behaviour.
- Node runs on one thread, so a busy pod also answers `/health` slowly. Give the liveness probe a generous `timeoutSeconds`, or busy pods will be restarted instead of scaled out.

## Run

```sh
npm install
REDIS_HOST=localhost npm start
```
