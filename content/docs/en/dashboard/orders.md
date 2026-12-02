---
title: Orders
description: B2B order list, per-retailer pricing, buyer price safety, fulfillment, and export.
section: Dashboard
module: dashboard
order: 14
---

**Orders Management** is where you track B2B and manual orders from confirmation through delivery and payment. Order lines are also the evidence base for assortment penetration: which products already reach which retailers, and where gaps remain.

Path: **Orders** (`/orders`). Detail pages: `/orders/details/{orderId}`.

On create or edit, **Customer Information** includes a client search (search by store or owner) so you can attach the correct retailer quickly.

## Summary cards

| Card | Meaning |
|------|---------|
| **Total Orders** | Order count with month trend |
| **Total Sales** | Revenue in your account currency |
| **Revenue Collected** | Paid order revenue |
| **Pending Revenue** | Unpaid order totals |
| **Delivery Success** | Share of orders marked Delivered |

## Orders list

### Page actions

| Action | Purpose |
|--------|---------|
| **Refresh** | Reload order data |
| **Archived Orders** | Review and unarchive archived rows |
| **Export Data** | Download orders to XLSX |

### Live delivery map

**Live Delivery Tracking** shows active deliveries on a map with counts for **In Transit**, **Delivered**, and **Pending**. Click a marker to open order details. Empty state: **No active deliveries**.

### Table filters

- **Status tabs:** All, Pending, Confirmed, Packed, Shipped, Delivered, Failed, Cancelled, Returned
- **Search:** order ID, buyer, tracking number
- **Payment:** All, Unpaid, Paid
- **Delivery method:** All Methods, Self Pickup, Seller/Distributor Delivery, Buyer-arranged Courier

**Columns:** Order, Date, Buyer, Status, Total, Items, Delivery, Tracking, Payment, Actions.

**Pagination:** 8 rows per page. Empty: **No orders recorded**.

### Bulk actions

- **Archive Orders** for selected rows
- **Delete Cancelled** (only orders in **Cancelled** status)

## Order details

Open a row or use **Edit** to go to the detail page.

### Status and payment

Update **order status** inline: Pending, Confirmed, Packed, Shipped, Delivered, Failed, Cancelled, Returned.

**Payment status:** Unpaid or Paid. Fulfillment and payment move separately. The path from placement through each status is in **Ordering flow, status, and payment** below.

### Price on the purchase order

Each line keeps the price from checkout. A later catalog or segment-price change does not rewrite that order.

At checkout, the line starts from the buyer’s market segment price: the variant price for their **main channel**. When they have no main channel, or that channel has no segment price, the line uses the variant’s default selling price. Sub-channel and outlet specifics do not pick a different price.

The client rate (percentage, fixed amount, or Buy X Get Y) is calculated for that retailer on the purchase order, on top of that starting price. You see it on the detail page. The buyer does not, until you release it.

**Buyer safety price**

- **Send pricing to buyer** writes the purchase-order price, shows the discount and any free quantity, and notifies the buyer. **Send pricing update** does the same after you change a line. Every line needs a price before you can send.
- If a line has no price yet, the total shows **Pending price**. A zero line total is a real fully discounted line only after pricing has been sent.
- Company setting **Show discounted price when buyers submit a PO** (Settings → Distributor Operations) is the exception. When it is on, the buyer sees the client rate as soon as they submit. When it is off, they stay on the segment or default price until you send pricing.

### How a buyer purchases at a segment price

1. The buyer registers in Marketplace. Their main channel stays blank, so cards use the default selling price, until you set the channel and approve access.
2. You set **Business type (main channel)** on the buyer. Marketplace updates that buyer’s catalog prices.
3. The buyer opens a published product. The variant shows the segment price for that main channel, or the default selling price when the channel has none.
4. The buyer adds the variant to the cart and places the order. The line stores the price from that moment.
5. A private client rate, when one exists, stays hidden until **Send pricing to buyer**, unless **Show discounted price when buyers submit a PO** is on.

Offer badges on lines may show **Discount** or **Promotion** (Buy X Get Y). Free quantity is counted **Before MOQ** or **After MOQ**, using the rule saved on the rate. **After MOQ** gives no free quantity when the ordered quantity equals the product minimum.

### Fulfillment fields

**Edit Order** modal includes delivery address, contact, **Delivery Method**, tracking number, and proof of delivery (POD) when status is **Delivered**, **Received**, or **Returned**.

**Delivery methods:**

- Self Pickup
- Seller/Distributor Delivery
- Buyer-arranged Courier

Map fullscreen is available for route context where configured.

### Buyer link

Buyer name links to **Clients → Buyers** profile, or a deleted-buyer reference page if the buyer was removed.

## Ordering flow, status, and payment

A buyer and a salesman create the same kind of order. It lands in this list, on the buyer profile, and, when a salesman placed it, on that agent's orders. You fulfill it here. Marketplace only shows the buyer the stage they are in.

Stock is checked at placement, including free pieces from a Buy X Get Y rate, so the order cannot ask for more pieces than you have. Stock is reserved later, when the order leaves **Pending**.

### Who places the order

**Buyer, in Marketplace**

1. The buyer opens your published catalog. Cards use the segment price for their main channel, or the variant’s default selling price when that channel has no segment price.
2. They check out with a delivery address, a payment term (**Bank Transfer** or **Cash on Delivery**), and a delivery method: **Self Pickup**, **Seller/Distributor Delivery**, or **Buyer-arranged Courier**. Shipping cost is agreed with you. Checkout does not charge it.
3. **Place Order** creates the order as **Pending** and **Unpaid**. Each line keeps the price from that moment. A private client rate stays hidden until you **Send pricing to buyer**, unless **Show discounted price when buyers submit a PO** is on.
4. While the order is still **Pending** and **Unpaid**, the buyer can add more of your products to it.
5. The buyer can cancel while the order is **Pending** or **Confirmed**.

**Salesman, in Marketplace, for one client**

1. The salesman signs in and selects an assigned buyer. An order cannot be placed until a client is selected.
2. The order is filed on that buyer. Store name, owner, phone, and address come from the buyer record. The price is resolved for that buyer: segment or default price, then the private rate when one applies.
3. The order is created as **Pending** and **Unpaid**. Payment terms default to **Cash on Delivery** unless another term was chosen.
4. The salesman can add products only while that order is **Pending** and **Unpaid**, and only from your catalog.
5. The salesman can cancel it while it is **Pending** or **Confirmed**, and only for the client selected in their session.

**You, from this screen**

A manual order uses the same statuses. If you save it already **Confirmed** or further along, stock is reserved at creation.

### Status, in order

| Status | What happens |
|--------|----------------|
| **Pending** | The order is in and waiting for you. Stock is not reserved. The buyer can still add products while it is also **Unpaid**, and can cancel. |
| **Confirmed** | You accept the order. The accept time is stored. Stock is reserved, including free pieces. The buyer and salesman can still cancel. Cancelling returns the reserved pieces. |
| **Packed** | The goods are prepared. Stock stays reserved. A driver can start delivery from here, or report a failure. |
| **Shipped** | The order is on the way. You or the driver sets this from **Packed**. Stock stays reserved. The buyer can mark it received only after it is **Delivered**, so **Order Received** stays unavailable here. |
| **Delivered** | The goods arrived. The delivered time is stored. The driver completes this with proof of delivery. Stock stays reserved. The buyer can now confirm receipt, rate the order, or request a return. |
| **Received** | The buyer, or the salesman for that client, confirms the goods are in hand. This is allowed only from **Delivered**, and it stores the received time. You are notified. Stock stays reserved. You can also set this status yourself. |
| **Failed** | Delivery did not complete. A driver can set this from **Packed** or **Shipped** and records a reason. Reserved stock is released. |
| **Cancelled** | The order stops. Buyers, the salesman for that client, and you can cancel only from **Pending** or **Confirmed**. A reason is stored. **Pending** never reserved stock. **Confirmed** releases the reservation. |
| **Returned** | A return was accepted, or you set this status. Accepting the buyer’s return request does not put pieces back by itself. On the buyer’s return history you choose whether those pieces return to sellable stock. Setting **Returned** directly on the order releases the reservation. When a driver is assigned, you confirm the goods are back after the driver has collected them. |

Marketplace groups the same orders for the buyer:

| Buyer list | Orders in that list |
|------------|---------------------|
| **To Pay** | **Pending** |
| **To Ship** | **Confirmed**, **Packed** |
| **To Receive** | **Shipped** |
| **Completed** | **Delivered**, **Received** |
| **Return/Refund** | **Returned** |
| **Cancelled** | **Cancelled** |

**Failed** stays on your Orders list. It is a delivery outcome, not a buyer purchase tab.

### Payment

Payment is **Unpaid** or **Paid**. It does not change when the order is packed, shipped, or delivered. **Revenue Collected** is paid order revenue. **Pending Revenue** is unpaid order totals.

| Step | What happens |
|------|----------------|
| Checkout | The buyer chooses **Bank Transfer** or **Cash on Delivery**. The order stays **Unpaid**. A salesman order uses **Cash on Delivery** unless another term was chosen. |
| Bank transfer | The buyer, or the salesman for that client, submits payment proof (photo or PDF). You are notified. The order stays **Unpaid** until you mark it **Paid**. An automation can mark it paid from that proof. |
| Cash on delivery | Collection happens with the buyer. Mark the order **Paid** when you have the money. Delivery itself does not do this. |
| Mark **Paid** | The paid amount becomes the order total, and the paid time is stored. A partial amount keeps the order **Unpaid** until it covers the total. |
| Mark **Unpaid** | The paid amount and paid time are cleared. |
| Buyer profile | Outstanding on the buyer follows the amount paid against the order total. |

A cancelled order cannot take a payment proof. An order that is already **Paid** cannot be paid again.

### Returns

A return sends goods back and records a credit. It is separate from a cancellation. Cancel is only while the order is **Pending** or **Confirmed**. A return starts after the buyer has the goods.

**Who can ask.** The buyer, or the salesman for the client selected in their session, uses **Return/Refund** once the order is **Received**. On a **Delivered** order the action is visible and stays unavailable until receipt is confirmed. The order must be **Delivered**, **Received**, or already **Returned**.

**What they send.**

1. They choose which lines to send back. Quantity is in a stock type that product sells in, such as Pieces, Boxes, or Cartons, and cannot be more pieces than that line was ordered in.
2. They choose a reason: wrong item, defective or damaged, not as described, changed mind, late delivery, or other. A note is optional.
3. At least one evidence photo is required, and at most five.
4. The request is saved as **Pending**. The order status does not change yet. You and the buyer are notified.

**Credit.** Each returned unit is priced from that line’s price per piece, multiplied by the pieces in the stock type they chose. The request stores the credit total. When you accept it, that credit is written on the order. **Return information** and the order summary show **Return credit** and the nett amount after the credit. The original order total and the **Unpaid** / **Paid** status stay as they were. The credit is the record of money back.

**Your decision.** On the order, under **Return information**:

| Decision | What happens |
|----------|----------------|
| **Accept return** | The request becomes **Accepted**. The order becomes **Returned**, with the return time and reason. Each line is written to the buyer’s return history: product, quantity, stock type, credit, and reason. Stock is not put back at this step. |
| **Reject return** | The request becomes **Rejected**. The order status stays as it is. The buyer is notified. |

An order can hold more than one request. You decide each one on its own. Accepting a request is what moves the order to **Returned**. Setting **Returned** yourself, without an accepted request, releases the reserved stock immediately. An accepted request does not.

**Getting the goods back.** Confirming the items are physically back does not change product stock.

- When a driver is assigned, the driver collects the return from the buyer first and can attach a proof photo. You are notified. You then confirm **Yes, return items received**.
- When no driver is assigned, you confirm receipt once the goods are back with you.

**Stock.** On the buyer, in **Return History**, each accepted line has **Update Stock**. Tick it and save to add those pieces back to sellable stock. Leave it unticked to keep them out. Unticking a line that was already restocked takes those pieces out again. This matches **Update Stock** on a supplier receipt: the history stays, and stock moves only when you say so.

### End to end

1. Publish the product, set the main-channel price, and add a client rate where that retailer has one.
2. The buyer or the salesman places the order. It arrives here as **Pending** and **Unpaid**. Send pricing when the buyer should see the private rate and free quantity.
3. Confirm the order. Stock is reserved.
4. Pack, ship, and deliver. The driver moves **Packed** to **Shipped**, then **Shipped** to **Delivered** with proof of delivery, or to **Failed** if the drop does not complete.
5. The buyer confirms **Received**.
6. Mark **Paid** when the transfer is verified or the cash is collected. The buyer profile outstanding updates from that.
7. After the buyer confirms **Received**, they can request a return. Accepting it sets **Returned** and records the credit. Restock is a separate choice on the buyer’s return history. The steps are in **Returns** above.

## Archive and export

**Archived Orders** modal lists archived IDs with **View**, **Unarchive**, and **Close**.

**Export** includes Order ID, Buyer, Order Date, Status, Payment Status, Items, Total Amount, Delivery Method, and Tracking Number.

There is no order import from this screen.

## Related areas

| Goal | Go to |
|------|--------|
| Buyer profiles | [Clients](/en/docs/dashboard/clients) |
| Client rates | [Offers](/en/docs/dashboard/offers) |
| Buyer price toggle | [Settings](/en/docs/dashboard/settings) |
| Buyer Marketplace | [Marketplace overview](/en/docs/marketplace/overview) |

## CRUD actions and system results

| Action | System result |
|---|---|
| Create manual order / receive marketplace PO | Associates a buyer and product variant lines; captures order-time product, variant, quantity and price details. |
| Edit order | Updates permitted lines, delivery/contact details, tracking and status; inventory-affecting changes must reconcile against the linked variant, not a matching name alone. |
| Change status / payment | Updates fulfillment or payment reporting; delivery and payment are distinct statuses. |
| Send pricing / update | Releases the private client rate and free quantities to the buyer and sends a notification. Until then the buyer stays on the segment or default price, unless the Settings toggle shows the rate on submit. |
| Archive / unarchive | Removes or restores orders from the active list without erasing historical order information. |
| Delete cancelled orders | Restricted to eligible Cancelled orders; archive is not deletion. |

**Finding an order:** Search by order ID, buyer, tracking number, and product name where available. Product and variant snapshots protect past lines after catalog changes.
