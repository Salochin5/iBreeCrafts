# Going live: moving the store to a server

This takes the store from your PC to a small server with your own web address and a padlock (https), so it stays up when your PC is off. Do the steps in order. Every command runs on the server unless it says otherwise.

What you need before you start:

- A small Linux server (VPS) with Ubuntu 24.04: 1 CPU, 1 to 2 GB of memory is enough to start. Any provider works (Hetzner, DigitalOcean, Contabo and others).
- Your domain at Namecheap, and the address you want the shop on, for example `shop.offeet.store`. Below it is written `shop.example.com`; use yours everywhere you see it.
- A free MongoDB Atlas account (cloud.mongodb.com), or MongoDB on the server itself.
- Live keys when you are ready to take real money: M-Pesa production keys from Safaricom (Daraja "Go Live" with your Paybill or Till) and, if you use it, PayPal live app keys.

Nothing here touches your PC's copy. You can keep testing there with the sandbox keys.

## 1. Lock down the server

Log in with the details your provider gives you, then:

```bash
sudo apt update && sudo apt -y upgrade
sudo adduser store                     # the account the shop runs as
sudo usermod -aG sudo store
sudo ufw allow OpenSSH
sudo ufw allow 80
sudo ufw allow 443
sudo ufw enable
```

Use an SSH key to log in (most providers let you add one when you create the server). Once you can log in as `store` with the key, turn off password logins: set `PasswordAuthentication no` in `/etc/ssh/sshd_config`, then `sudo systemctl restart ssh`. Keep your current session open until a new one logs in fine.

## 2. Install Node and get the code

```bash
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt -y install nodejs git
node -v                                # should print v26...

cd ~
git clone https://github.com/Salochin5/iBreeCrafts.git ibreecrafts
cd ibreecrafts
npm ci --omit=dev                      # the server's packages
npm run build                          # builds the shop's pages into frontend/build
```

## 3. Make the database

**Atlas (easiest):** create a free cluster, add a database user with a long password, and under Network Access add your server's IP address. Copy the connection string; it looks like `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/store`.

**Or on the server:** install MongoDB Community from mongodb.com's Ubuntu instructions, and use `MONGO_URI=mongodb://127.0.0.1:27017/store`.

Start with a new, empty database. Don't copy your test database across: it has the demo products and test orders. You will enter your settings again in Admin > Settings (step 6).

## 4. Write the server's .env

```bash
cp .env.example .env
nano .env
```

Change these (leave the rest as they are unless you need them):

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `5000` |
| `MONGO_URI` | the string from step 3 |
| `JWT_SECRET` | a new one: run `openssl rand -hex 32` and paste the result. Don't reuse your PC's. |
| `ALLOWED_ORIGINS` | `https://shop.example.com` |
| `PUBLIC_URL` | `https://shop.example.com` |
| `TRUST_PROXY` | `1` (remove the `#` in front) |
| `STORE_NAME` | `Duka Ya Majuu` |
| `DISPLAY_CURRENCY` | `KES` |
| `EXCHANGE_RATE` | your KES per USD rate, e.g. `129.5` (only needed for PayPal) |
| `PAYMENT_MPESA` | `true` |
| `MPESA_ENV` | `production` once you have live keys; `sandbox` to test the server first |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY` | your live keys from Safaricom (replace the sandbox test values) |
| `MPESA_TRANSACTION_TYPE` | `CustomerPayBillOnline` for a Paybill, `CustomerBuyGoodsOnline` for a Till |
| `MPESA_CALLBACK_URL` | `https://shop.example.com` |
| `MPESA_CALLBACK_SECRET` | a new one: `openssl rand -hex 24` |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | live app keys, or leave empty to keep PayPal hidden |
| `PAYPAL_API_URL` | `https://api-m.paypal.com` for live |
| `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM` | when your Resend or Brevo account and domain are ready |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional order alerts |
| `SCOUT_WEBHOOK_URL` | `http://127.0.0.1:8787/requests` |
| `SCOUT_WEBHOOK_SECRET`, `SCOUT_API_KEY` | two new ones: `openssl rand -hex 24` each |

Then make the file readable by you only: `chmod 600 .env`. Never put this file in git or send it to anyone.

## 5. Keep the store and Millie running

Create two services so both start on boot and restart if they stop.

```bash
sudo nano /etc/systemd/system/duka.service
```

```ini
[Unit]
Description=Duka Ya Majuu store
After=network-online.target
Wants=network-online.target

[Service]
User=store
WorkingDirectory=/home/store/ibreecrafts
ExecStart=/usr/bin/node backend/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo nano /etc/systemd/system/millie.service
```

```ini
[Unit]
Description=Millie, the scout
After=duka.service

[Service]
User=store
WorkingDirectory=/home/store/ibreecrafts
ExecStart=/usr/bin/node scout/millie.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Don't start them yet; step 6 comes first.

## 6. Clear the demo data and make your admin

The store refuses to start in production while any demo product or demo user is in the database. A new database has none, but run this anyway to be sure:

```bash
npm run seed:clear-demo
npm run create-admin -- --name "Rango" --email you@yourmail.com
```

It asks for a password (at least 10 characters). Use a strong one you don't use anywhere else.

To test the live shop before your real catalogue is in, `npm run seed:samples` adds 15 launch products with drawn "Sample photo" pictures. `npm run seed:clear-samples` removes them, and their pictures, when you put in your own products. Products you added yourself stay.

Then start both services and check them:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now duka millie
sudo systemctl status duka millie      # both should say "active (running)"
journalctl -u duka -n 30               # the store's last lines; look for "Server running in production mode"
```

## 7. Your address and the padlock

**At Namecheap** (Domain List > Manage > Advanced DNS) add an A record: host `shop`, value your server's IP address. It can take a few minutes to an hour to reach everyone.

**On the server** install Caddy, which gets and renews the https certificate by itself:

```bash
sudo apt -y install caddy
sudo nano /etc/caddy/Caddyfile
```

Replace everything in that file with:

```
shop.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:5000
}
```

```bash
sudo systemctl reload caddy
```

Open `https://shop.example.com` on your phone. You should see the shop with a padlock.

(Another way, if you'd rather open no ports: move the domain's DNS to Cloudflare and run a named Cloudflare Tunnel to `http://localhost:5000`. Skip Caddy and the 80/443 firewall rules then.)

## 8. Set the shop up in Admin

Log in with the admin from step 6 and go through Admin > Settings:

- Store name, logo, colours, WhatsApp and email.
- Delivery areas and fees.
- Payment methods, and the M-Pesa or bank transfer instructions.
- Requests: per kg, minimum fee, markup %, USD rate.
- Allowed origins: leave empty to use `.env`, or put exactly `https://shop.example.com`. Settings saved here win over `.env`, so a wrong value here blocks logins and checkouts.

Then read the five Help pages (footer > Help) and change anything that doesn't fit how you work.

## 9. Test with real money, a little

1. Add one real product, priced at KES 10.
2. Buy it on your phone with M-Pesa. The prompt should arrive, and the order should turn Paid within a minute.
3. In Admin > Orders, mark it delivered.
4. Send a product request from the shop and check that Millie's draft reaches Admin > Requests.
5. Delete the test product.

If the order stays "processing", look at `journalctl -u duka -n 50`. The usual causes are a wrong passkey or shortcode, or `MPESA_CALLBACK_URL` not matching your https address.

## 10. Backups

The database and the uploaded pictures are the two things you can't rebuild.

```bash
sudo apt -y install mongodb-database-tools   # gives mongodump (add MongoDB's apt source first if it isn't found)
mkdir -p ~/backups
crontab -e
```

Add this line (one line), which saves a copy every night at 3 AM and keeps 14 days:

```
0 3 * * * cd /home/store && mongodump --uri="$(grep ^MONGO_URI= ibreecrafts/.env | cut -d= -f2-)" --archive=backups/db-$(date +\%F).gz --gzip && tar czf backups/uploads-$(date +\%F).tgz -C ibreecrafts uploads private && find backups -mtime +14 -delete
```

Every week or so, copy the newest files off the server (for example with `scp` to your PC), because a backup on the same server goes if the server goes. Many providers also sell automatic server snapshots for a small monthly fee.

## 11. Updating the shop later

When you merge a new pull request:

```bash
cd ~/ibreecrafts
git pull
npm ci --omit=dev
npm run build
sudo systemctl restart duka millie
```

## Before you tell anyone about the shop

- [ ] Opens on `https://` with a padlock, on phone and laptop
- [ ] No demo products or `admin@example.com` (the store won't start if they're there)
- [ ] `.env` has new secrets, not the ones from your PC
- [ ] M-Pesa on live keys, one real KES 10 payment went through
- [ ] PayPal either on live keys or hidden (empty keys)
- [ ] Help pages read and the return and refund numbers set
- [ ] WhatsApp and email in Settings work
- [ ] Two-step login turned on for your Namecheap, Atlas, server provider, Safaricom, PayPal, GitHub and email accounts
- [ ] Backups running (check `~/backups` the next morning)
