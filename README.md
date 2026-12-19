# shopping-microservices

This is a demo shopping app for testing Kubernetes autoscaling on AWS EKS. It has four Node.js 20 + Express services. Redis is the only datastore.

| Service | Port | Purpose |
| --- | --- | --- |
| [frontend](services/frontend) | 3000 | Web UI, and proxies `/api/*` to the other services |
| [product-catalog](services/product-catalog) | 3001 | Products, seeded into Redis on startup. CPU-heavy search. |
| [cart](services/cart) | 3002 | Carts keyed by `sessionId` |
| [order](services/order) | 3003 | Checkout and order history |

```
browser ──> frontend ──> product-catalog ──┐
                    ├──> cart ─────────────┼──> Redis
                    └──> order ──> cart,   │
                                   catalog ┘
```

Every service:

- reads its config from environment variables,
- answers `GET /health` with `200 {"status":"ok"}`,
- logs JSON lines to stdout,
- shuts down gracefully on SIGTERM.

Each service's README lists its endpoints and variables.

## Run the app locally

### Option A: Docker Compose

You need Docker. This is the easiest option, because it also starts Redis.

```sh
docker compose up --build -d     # build and start everything
docker compose ps                # wait until every service shows (healthy)
open http://localhost:3000
docker compose logs -f product-catalog   # follow one service's logs
docker compose down              # stop; add -v to also delete the Redis data volume
```

Only the frontend is published to the host, on `127.0.0.1:3000`. The other services can be reached only on the compose network, which is named `shopping_default`.

### Option B: Node directly

You need Node 20 or later, and Redis on `localhost:6379`.

```sh
docker run -d --name redis -p 6379:6379 redis:7-alpine   # or use a local redis-server

for s in product-catalog cart order frontend; do (cd services/$s && npm install); done

(cd services/product-catalog && npm start) &
(cd services/cart && npm start) &
(cd services/order && npm start) &
(cd services/frontend && npm start) &
open http://localhost:3000
```

The defaults point every service at `localhost`, so no extra variables are needed. To stop the services, run `kill %1 %2 %3 %4` or close the terminal.

## Load test with Locust

[loadtest/locustfile.py](loadtest/locustfile.py) simulates shoppers. Each simulated user has its own `sessionId` and waits 1–3 s between actions. All traffic goes through the frontend.

| Task | Weight | Endpoint |
| --- | --- | --- |
| Browse products | 5 | `GET /api/products` |
| Search (CPU-heavy) | 5 | `GET /api/products/search?q=` |
| View a product | 3 | `GET /api/products/:id` |
| Add to cart | 2 | `POST /api/cart/:sessionId/items`, then `GET /api/cart/:sessionId` |
| Place an order | 1 | `POST /api/orders`, then `GET /api/orders/:sessionId` |

If the cart is empty when a user places an order, it adds an item first, so checkouts don't fail with a 400.

### With Docker

Nothing to install. This runs Locust on the compose network against the stack from Option A.

```sh
# Web UI at http://localhost:8089
docker run --rm -p 8089:8089 --network shopping_default \
  -v "$PWD/loadtest:/mnt/locust" locustio/locust \
  -f /mnt/locust/locustfile.py --host http://frontend:3000

# Headless: 50 users, adding 10 per second, for 2 minutes, then print a summary
docker run --rm --network shopping_default \
  -v "$PWD/loadtest:/mnt/locust" locustio/locust \
  -f /mnt/locust/locustfile.py --host http://frontend:3000 \
  --headless -u 50 -r 10 -t 2m --only-summary
```

### With Python

Use this when the app is running with Option B, or when testing a remote cluster.

```sh
python3 -m venv .venv && source .venv/bin/activate
pip install -r loadtest/requirements.txt
locust -f loadtest/locustfile.py --host http://localhost:3000   # UI at http://localhost:8089
```

### Against EKS

Point `--host` at the frontend's public URL, for example the ALB hostname. Run Locust from outside the cluster, or as its own pods, so the load generator doesn't take CPU from the pods being scaled. Watch scaling while the test runs:

```sh
kubectl get hpa -w
kubectl top pods
```

## Autoscaling notes

- **Load target:** `GET /api/products/search?q=...` burns a fixed amount of CPU per request, about 50–100 ms. `SEARCH_HASH_ROUNDS` controls the amount. In a local test with 30 users and one catalog replica, searches had a median of about 130 ms. Cheap catalog reads slowed to about 120 ms at the 90th percentile, because they queue behind searches on the same event loop. Adding catalog replicas relieves both.
- **Scale-in:** set `SHUTDOWN_DELAY_MS` to about `5000` in Kubernetes. Without it, a pod closes its listener as soon as SIGTERM arrives, while Service endpoints may still route traffic to it, and those requests fail. Keep `terminationGracePeriodSeconds` above `SHUTDOWN_DELAY_MS + SHUTDOWN_TIMEOUT_MS`. With a 5 s delay and the default 10 s timeout that's 15 s, which fits within Kubernetes' default 30 s grace period.
- **Probes:** a pod busy with search requests answers `/health` slowly, because Node is single-threaded. Use a generous liveness `timeoutSeconds` and `failureThreshold`, so busy pods are scaled out rather than restarted.
- `/health` doesn't check Redis. It only shows that the process is up.
