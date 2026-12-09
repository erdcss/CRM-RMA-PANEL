import test from "node:test";
import assert from "node:assert/strict";
import {allowedFulfillmentTransition,fulfillmentStatus,customerOrderStatus} from "../shared/b2b-order-fulfillment";
test("status is separate from payment and cancelled is terminal",()=>{
 const paid={status:"paid",payment_status:"SUCCESS",fulfillment_status:"shipped"};
 assert.equal(fulfillmentStatus(paid),"shipped");
 assert.equal(customerOrderStatus(paid).status,"shipped");
 assert.equal(customerOrderStatus(paid).payment_status,"SUCCESS");
 assert.equal(customerOrderStatus(paid).payment_order_status,"paid");
 assert.equal(allowedFulfillmentTransition("preparing","shipped"),true);
 assert.equal(allowedFulfillmentTransition("shipped","preparing"),false);
 assert.equal(allowedFulfillmentTransition("cancelled","preparing"),false);
 assert.equal(allowedFulfillmentTransition("preparing","preparing"),false);
 assert.equal(customerOrderStatus({status:"cancel_requested",fulfillment_status:"preparing"}).status,"cancel_requested");
});
