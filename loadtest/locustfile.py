"""Locust load test for the demo shop.

Each simulated user is one shopper with their own sessionId, like a browser
tab with its own localStorage. All traffic goes through the frontend, so the
frontend and the backend services all receive load.

Task weights (relative):
    browse product list   5
    search (CPU-heavy)    5
    view a product        3
    add to cart           2
    place an order        1

Run:
    locust -f loadtest/locustfile.py --host http://localhost:3000
"""

import random
import secrets

from locust import HttpUser, between, task

# A mix of exact words, prefixes, multi-word queries and typos, so the fuzzy
# scorer does real work. The fixed CPU cost per search applies either way.
SEARCH_TERMS = [
    "headphones", "headphnes", "speaker", "keyboard", "smartwatch", "monitor",
    "lamp", "mug", "blanket", "kettle", "candle", "planter",
    "tent", "backpak", "hammock", "sleeping bag", "camp stove", "compass",
    "cookbook", "novel", "field guide", "atlas", "journal",
    "hoodie", "rain jacket", "sneakers", "beanie", "glovs",
    "aurora", "summit", "cedar", "juniper", "polar fleece",
    "eco-friendly", "lightweight", "premium", "outdoors", "electronics",
]


class Shopper(HttpUser):
    wait_time = between(1, 3)

    def on_start(self):
        # Same format the UI generates: 32 hex characters.
        self.session_id = secrets.token_hex(16)
        self.product_ids = []
        self.cart_count = 0
        self.load_products()

    # ---- helpers ----

    def load_products(self):
        with self.client.get("/api/products", name="/api/products", catch_response=True) as res:
            if res.status_code != 200:
                res.failure(f"status {res.status_code}")
                return
            try:
                self.product_ids = [p["id"] for p in res.json()["products"]]
            except (ValueError, KeyError) as exc:
                res.failure(f"bad response body: {exc}")

    def random_product_id(self):
        if not self.product_ids:
            self.load_products()
        return random.choice(self.product_ids) if self.product_ids else None

    def add_random_item(self):
        product_id = self.random_product_id()
        if product_id is None:
            return False
        res = self.client.post(
            f"/api/cart/{self.session_id}/items",
            json={"productId": product_id, "qty": random.randint(1, 3)},
            name="/api/cart/[sessionId]/items",
        )
        if res.status_code == 200:
            self.cart_count += 1
            return True
        return False

    # ---- tasks ----

    @task(5)
    def browse_products(self):
        self.load_products()

    @task(5)
    def search(self):
        self.client.get(
            "/api/products/search",
            params={"q": random.choice(SEARCH_TERMS)},
            name="/api/products/search",
        )

    @task(3)
    def view_product(self):
        product_id = self.random_product_id()
        if product_id is not None:
            self.client.get(f"/api/products/{product_id}", name="/api/products/[id]")

    @task(2)
    def add_to_cart(self):
        if self.add_random_item():
            self.client.get(f"/api/cart/{self.session_id}", name="/api/cart/[sessionId]")

    @task(1)
    def place_order(self):
        # A shopper only checks out with something in the cart. If the cart is
        # empty, add an item first so the order isn't rejected with a 400.
        if self.cart_count == 0 and not self.add_random_item():
            return
        with self.client.post(
            "/api/orders",
            json={"sessionId": self.session_id},
            name="/api/orders",
            catch_response=True,
        ) as res:
            if res.status_code == 201:
                self.cart_count = 0
            else:
                res.failure(f"status {res.status_code}: {res.text[:200]}")
        self.client.get(f"/api/orders/{self.session_id}", name="/api/orders/[sessionId]")
