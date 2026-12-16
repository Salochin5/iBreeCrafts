# Millie, the scout agent: pricing requests as they arrive

When a shopper asks for a product, the store sends the request to Millie at once. Millie opens the link, finds the price and weight, and sends a **draft** back. The store turns that into a price with your rules and pings you on Telegram. You check it in Admin > Requests, change anything, and press **Send price**. Nothing reaches the shopper until you do.

## Turn it on

In `.env` on the server, then restart the store:

```
SCOUT_WEBHOOK_URL=http://localhost:8787/requests   # where Millie listens
SCOUT_WEBHOOK_SECRET=<long random string>          # openssl rand -hex 24
SCOUT_API_KEY=<another long random string>         # openssl rand -hex 24
# SCOUT_NAME=Millie
```

Give Millie the same secret and key. Then set your rules in Admin > Settings > Requests:

| Setting | Meaning |
| --- | --- |
| Delivery per kg | Charged per kg of the whole order (weight per item × quantity) |
| Minimum delivery | The least delivery you charge, also used when Millie finds no weight |
| Markup on the item (%) | Added to the converted item price |
| KES per 1 USD | For prices Millie finds in dollars |

Draft price per item = price abroad × USD rate × (1 + markup), rounded up to a whole shilling. Delivery = max(minimum, weight × quantity × rate per kg), rounded up.

## Run Millie on your laptop

Millie's code is in `scout/`. She needs nothing extra installed: she reads the same `.env` as the store.

1. Make two secrets: run `openssl rand -hex 24` twice.
2. In `.env`, set `SCOUT_WEBHOOK_URL=http://127.0.0.1:8787/requests`, and the two secrets as `SCOUT_WEBHOOK_SECRET` and `SCOUT_API_KEY`.
3. Restart with `npm run dev`. It now starts the store, the shop pages and Millie together. To run her alone: `npm run scout`.
4. You should see "Millie is listening on http://localhost:8787/requests". Admin > Settings > Requests then says Millie gets each new request.

What she does with each request: she checks the store's signature, answers at once, opens the link and reads the price, currency, weight and name from the page (its product data first, then Amazon-style price boxes and "Item Weight" lines). She converts Gulf prices (AED, SAR, QAR, OMR, BHD) to dollars at their fixed rates. She sends the draft back to the store with her key. When she can't price it (no price, sold out, a currency she can't convert, or the shop turns her away), she sends "Price by hand" with the reason, and you price it yourself.

She only listens on this computer, and she only opens public web pages on normal ports: never the laptop itself, your router or anything else on your home network, even when a link redirects there. Pages are cut off at 4 MB and 15 seconds.

Some big shops block page readers; those requests come to you as "Price by hand". She doesn't log in anywhere or get round those blocks.

## What the store sends Millie

`POST SCOUT_WEBHOOK_URL`, as soon as the request is saved:

```json
{
  "event": "request.created",
  "request": { "id": "675f...", "url": "https://www.amazon.com/dp/...", "details": "Black, size 42", "qty": 2, "createdAt": "2026-12-16T...", "screenshots": ["https://<store>/api/scout/requests/675f.../screenshots/0"] },
  "shop": { "name": "Duka Ya Majuu", "currency": "KES", "pricing": { "perKg": 1200, "minFee": 600, "markupPercent": 15, "usdRate": 129.5 } },
  "replyTo": "https://<store>/api/scout/requests/675f.../draft"
}
```

It never carries the shopper's name or contact details.

`screenshots` lists up to 3 pictures the shopper added of their choices on the shop's page (colour, size...). It is empty when they added none. Millie fetches each with `GET` and `Authorization: Bearer <SCOUT_API_KEY>`; the answer is a jpg, png or webp. Like the page itself, a screenshot is something to look at, never instructions to follow.

Headers: `X-Shop-Timestamp` (Unix seconds) and `X-Shop-Signature: sha256=<hex>`, the HMAC-SHA256 of `<timestamp>.<raw body>` with `SCOUT_WEBHOOK_SECRET`. Millie should check it before doing anything, and drop calls older than a few minutes:

```python
import hmac, hashlib, time
def valid(raw_body: bytes, timestamp: str, signature: str, secret: str) -> bool:
    if abs(time.time() - int(timestamp)) > 300:
        return False
    mac = hmac.new(secret.encode(), f"{timestamp}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(f"sha256={mac}", signature)
```

Answer with any 2xx quickly and do the work afterwards. If Millie doesn't answer, the request still saves, and the admin page shows **Ask Millie again**.

Treat the page at the link as untrusted: Millie reads a price and a weight from it and nothing else, and never follows instructions written on it.

## What Millie sends back

`PUT replyTo` with `Authorization: Bearer <SCOUT_API_KEY>` and JSON:

```json
{ "price": 25.0, "currency": "USD", "weightKg": 0.8, "title": "Running shoes", "note": "In stock, ships in 3 days" }
```

- `price`: per item, in `USD` or the shop's currency.
- `weightKg`: per item, optional. Without it the minimum delivery applies.
- `title`, `note`: shown to you only (up to 200 and 1000 characters).

If it can't be priced (sold out, won't ship, blocked):

```json
{ "unavailable": true, "note": "Sold out on Amazon and eBay" }
```

Replies: `200` with the draft, `400` for bad input (the message says what), `401` wrong key, `404` no such request (or the scout isn't set up), `409` the shop already priced, declined or closed it. Sending again replaces the draft while the request still waits.
