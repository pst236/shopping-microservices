# Kubernetes manifests (EKS)

These manifests deploy the shop to the EKS cluster **shop-demo** in **us-east-2**, in the namespace `shop`.

| File | What it creates |
| --- | --- |
| `00-namespace.yaml` | The `shop` namespace |
| `redis.yaml` | `redis` Deployment (1 replica, `redis:7-alpine`) and a ClusterIP Service on port 6379 |
| `product-catalog.yaml` | Deployment (2 replicas) and a ClusterIP Service on port 3001 |
| `cart.yaml` | Deployment (2 replicas) and a ClusterIP Service on port 3002 |
| `order.yaml` | Deployment (2 replicas) and a ClusterIP Service on port 3003 |
| `frontend.yaml` | Deployment (2 replicas) and a **LoadBalancer** Service, port 80 → container port 3000 |
| `hpa.yaml` | HPAs for `frontend` and `product-catalog`: 2–8 replicas, 50% CPU target, 60 s scale-down window |

The Service names, ports and env vars match `docker-compose.yml`. The app pods also set `SHUTDOWN_DELAY_MS=5000`, so a pod keeps serving for 5 s after SIGTERM while it is removed from the Service endpoints. Without that delay, scale-down drops requests.

## Prerequisites

```sh
aws eks update-kubeconfig --name shop-demo --region us-east-2
kubectl config current-context      # should end in cluster/shop-demo

# The HPAs need metrics-server. This should show Available=True:
kubectl get apiservice v1beta1.metrics.k8s.io
# If it's missing:
#   aws eks create-addon --cluster-name shop-demo --addon-name metrics-server --region us-east-2
```

The images `040807397478.dkr.ecr.us-east-2.amazonaws.com/shopping/<service>:v1` must already be in ECR, built for `linux/amd64` because the nodes are x86. To build and push them from an Apple Silicon Mac:

```sh
aws ecr get-login-password --region us-east-2 | \
  docker login --username AWS --password-stdin 040807397478.dkr.ecr.us-east-2.amazonaws.com
for s in frontend product-catalog cart order; do
  docker buildx build --platform linux/amd64 --push \
    -t 040807397478.dkr.ecr.us-east-2.amazonaws.com/shopping/$s:v1 services/$s
done
```

## Apply

Run this from the repo root:

```sh
kubectl apply -f k8s/
```

`kubectl` applies the files in name order, so the namespace is created first.

## Check

```sh
kubectl -n shop get pods,svc,hpa
kubectl -n shop rollout status deploy/frontend deploy/product-catalog deploy/cart deploy/order

# Load balancer URL. Its DNS can take 2-3 minutes to resolve.
LB=$(kubectl -n shop get svc frontend -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')
echo "http://$LB"
curl -s "http://$LB/health"
curl -s "http://$LB/api/products/search?q=tent" | head -c 300; echo

# Each backend's /health, from inside the cluster
for s in product-catalog:3001 cart:3002 order:3003; do
  kubectl -n shop exec deploy/frontend -- wget -qO- "http://$s/health"; echo " <- ${s%%:*}"
done

# Logs (JSON lines)
kubectl -n shop logs deploy/product-catalog --tail=20
```

## Watch autoscaling

Start a load test against the load balancer:

```sh
locust -f loadtest/locustfile.py --host "http://$LB" --headless -u 100 -r 10 -t 10m
```

Then, in other terminals:

```sh
kubectl -n shop get hpa -w
kubectl -n shop get pods -l app.kubernetes.io/name=product-catalog -w
kubectl -n shop top pods
```

What to expect:

- **Scaling up.** The HPAs aim for 50% of each pod's 100m CPU request, which is about 50m per pod. Search load pushes product-catalog over that quickly, and the HPA adds pods within a minute or so.
- **Scaling down.** About 60 s after you stop the load, the HPA scales back down to 2 replicas. The default wait would be 5 minutes.

Two things look odd but are normal:

- Right after `kubectl apply`, the HPA's TARGETS column shows `<unknown>/50%` until metrics-server has data, usually 30–60 s.
- Re-running `kubectl apply -f k8s/` while the HPA has scaled a Deployment up resets it to `replicas: 2` for a moment, before the HPA scales it up again.

## Delete

```sh
kubectl delete -f k8s/
# or, everything in the namespace:
kubectl delete namespace shop
```

Delete these resources before deleting the cluster. Removing the `frontend` Service is what deletes its AWS load balancer. If you delete the cluster first, the load balancer is left behind and keeps costing money.

## Notes

- **Redis is ephemeral.** Its data lives in an `emptyDir`, so it survives container restarts but not pod rescheduling. The catalog only seeds products when it starts. If the Redis pod is replaced, run `kubectl -n shop rollout restart deploy/product-catalog` to re-seed. Carts and orders are lost in that case, which is fine for a demo.
- **Load balancer type.** The `frontend` Service has no annotations, so EKS creates a Classic ELB with an idle timeout of 60 s. The Node servers' keep-alive timeout is 65 s, so the load balancer always closes idle connections first.
- **Image tag.** `v1` is a fixed tag. If you push new code under the same tag, nodes that already pulled it won't pull again. Push a new tag, such as `v2`, and update the manifests.
- **Hardening.** The app pods run as the non-root `node` user (UID 1000), with a read-only root filesystem and all Linux capabilities dropped.
