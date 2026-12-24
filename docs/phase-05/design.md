# Phase 05 | Screens and wording

Plain working screens for guest orders. Brand design is Phase 13. Limits, rules and codes are in the [plan](implementation-plan.md).

## Common rules

- One column on a phone (360 px, usable at 320 px). From 1024 px the form is at most 640 px wide with a summary beside it.
- Buttons and choices are at least 44 px high. Errors use an icon and words, never colour alone.
- After an error, focus moves to a summary at the top. Each line links to its field.
- After moving between form, review and order page, focus moves to the title.
- Entered details stay in the open page only.
- In simulated mode a strip says "Simulated orders. Made-up details only."

## Order form | `/order/[slug]`

Title: **Order your report**. Below: "No account or password needed. Payments are not open: you will not be charged."

| Order | Field                                          | Hint                                                                                        |
| ----- | ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1     | Who is the report for?                         | Myself, Husband or wife, Son or daughter, Mother or father, Brother or sister, Someone else |
| 2     | Your name                                      |                                                                                             |
| 3     | Their name (not for "Myself")                  |                                                                                             |
| 4     | Your mobile number                             | Indian mobile number. +91 is added for you.                                                 |
| 5     | Date of birth                                  | Day, month, year. The person must be 18 or older.                                           |
| 6     | Do you know the birth time?                    | I know the exact time, I know it roughly, I don't know it                                   |
| 7     | Time of birth (not for "I don't know it")      |                                                                                             |
| 8     | Place of birth                                 | Town or city, state and country                                                             |
| 9     | Report language (only when there is a choice)  |                                                                                             |
| 10    | Send it to me on WhatsApp                      | Optional. WhatsApp delivery is not running yet. We only note your choice.                   |
| 11    | Also send a copy by email                      | Optional, only when offered. Shows the email field.                                         |
| 12    | Keep these birth details for my future account | Optional. Works only once you have an account and have confirmed your number.               |

Main button: **Review order**.

## Review

Title: **Check your order**. Every detail as entered, with **Edit details**. The full notice. Then one box, not ticked: the agreement text of the notice. Main button: **Place order**.

## My order | `/my-order/[ref]`

Title: **Your order**. Order number, report, language, date, status. No name, number or birth details.

| Order status                       | Shown as            |
| ---------------------------------- | ------------------- |
| `submitted`, `validated`, `queued` | Order received      |
| `processing`, `review_hold`        | Being prepared      |
| `report_ready`, `delivery_pending` | Almost done         |
| `completed`                        | Finished            |
| `failed`                           | There was a problem |
| `cancelled`                        | Cancelled           |

- "This page opens only in this browser, for 30 days. Note your order number."
- **Remove access from this device**: "You will not be able to open this order here again. The order itself continues."
- **Cancel and delete my details**, while possible: "This cancels the order and deletes your name, number and birth details. It cannot be undone."
- Both ask once more before acting.

## Messages

| Code                   | Text                                                                                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid_details`      | Please check these details.                                                                                                                                            |
| `invalid_request`      | Something went wrong with this form. Reload the page and try again.                                                                                                    |
| `bad_origin`           | Same as `invalid_request`                                                                                                                                              |
| `order_unavailable`    | **This order can't be opened here.** It opens only in the browser that placed it. It also closes after 30 days, or when access was removed or the order was cancelled. |
| same, when sending     | **This order was already sent, and access to it has ended.** It was cancelled or removed in another tab. Pressing the button again places a new order.                 |
| `product_unavailable`  | **This report is not available.**                                                                                                                                      |
| `checkout_expired`     | This order form had to be renewed. Your details are still here. Review them and place the order again.                                                                 |
| `already_ordered`      | You already placed this order, with other details. The saved order has not changed. (Link to it)                                                                       |
| `notice_changed`       | The privacy notice was updated. Please reload the page and read it again.                                                                                              |
| `too_late`             | Work on this order has started, so it can't be cancelled here.                                                                                                         |
| `too_many_orders_here` | This browser already holds the largest number of orders. Remove access to one you no longer need.                                                                      |
| `busy`                 | Many orders are being placed right now. Your details are still here. Try again in {time}.                                                                              |
| `ordering_paused`      | **Orders are paused.** Please come back later. Your details are not saved.                                                                                             |
| `unavailable`          | This is not working right now. Your details are still here. Try again in a few minutes.                                                                                |
| `unknown_outcome`      | We could not confirm your order. Press **Place order** again: you will not get two orders.                                                                             |
| offline                | You are offline. Your details are still here.                                                                                                                          |

`busy` never mentions the mobile number. A repeat order from the same browser shows: "You placed an order for this report a short while ago." with **View that order** and **Place another order**.

Field messages: enter a name; enter a 10-digit Indian mobile number; Indian mobile numbers only for now; enter a real date; the person must be 18 or older; enter the time; enter a town or city; enter an email address such as name@example.com; choose one.
