import { randomUUID } from "node:crypto";
import { validateFields } from "../public/fields.js";
import { sha256,hmac,secureEqual,validCapture,parseFee,reference,createRazorpayClient } from "../server/payment.js";
import { createStore,memoryStore } from "../server/storage.js";

const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
function fail(message,status=400){return json({error:message},status)}
const tokenOK=t=>typeof t==="string"&&/^[a-f\d]{64}$/.test(t);
const validProviderId=(value,prefix)=>typeof value==="string"&&new RegExp("^"+prefix+"_[A-Za-z0-9]{1,100}$").test(value);
async function body(req) {
  if(!req.headers.get("content-type")?.startsWith("application/json"))throw Object.assign(new Error("JSON required"),{clientError:400});
  const text=await req.text(); if(text.length>25000)throw Object.assign(new Error("Request too large"),{clientError:413});
  try{return JSON.parse(text)}catch{throw Object.assign(new Error("Invalid JSON"),{clientError:400})}
}
function publicRow(row){return {reference:row.reference,status:row.payment_status,amount:row.amount_paise,paymentMethod:row.payment_method||"checkout",submittedPaymentId:row.submitted_payment_id||null,paymentId:row.payment_id||null,paidAt:row.paid_at||null}}
export function createHandler(env=process.env, overrides={}){
  const demo=env.SPL_LOCAL_DEMO==="1"&&!env.VERCEL;
  const amount=parseFee(env.REGISTRATION_FEE_INR||"100");
  const mode=demo?"demo":env.PAYMENT_MODE==="live"?"live":"test";
  const databaseReady=Boolean(env.SUPABASE_URL&&(env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY));
  const checkoutCredentials=Boolean(env.RAZORPAY_KEY_ID?.startsWith(mode==="live"?"rzp_live_":"rzp_test_")&&env.RAZORPAY_KEY_SECRET);
  const checkoutReady=Boolean(databaseReady&&checkoutCredentials&&(mode!=="live"||env.RAZORPAY_WEBHOOK_SECRET)&&parseFee(env.REGISTRATION_FEE_INR));
  const method=!demo&&env.PAYMENT_METHOD==="hosted_link"?"hosted_link":"checkout";
  const hostedURL=/^https:\/\/rzp\.io\/rzp\/[A-Za-z0-9]+$/.test(env.HOSTED_PAYMENT_URL||"")?env.HOSTED_PAYMENT_URL:null;
  const hostedReady=Boolean(databaseReady&&typeof env.ADMIN_TOKEN==="string"&&env.ADMIN_TOKEN.length>=32&&["test","live"].includes(mode)&&env.PAYMENT_LINK_MODE===mode&&hostedURL&&env.PAYMENT_LINK_APPROVED==="true"&&parseFee(env.REGISTRATION_FEE_INR));
  const configReady=method==="hosted_link"?hostedReady:checkoutReady;
  const open=demo||(env.FORM_APPROVED==="true"&&env.REGISTRATION_OPEN==="true"&&configReady);
  const store=overrides.store||(demo?memoryStore():createStore(env));
  const razorpay=overrides.razorpay||createRazorpayClient(env);
  const find=async token=>{const row=tokenOK(token)?await store.getByToken(sha256(token)):null;return row?.payment_mode===mode?row:null};
  const responseFor=row=>({...publicRow(row),mode,...(row.payment_method==="hosted_link"&&row.payment_status!=="paid"&&open&&method==="hosted_link"&&row.amount_paise===amount&&!row.submitted_payment_id?{paymentURL:hostedURL}:{}),...(row.order_id&&row.payment_status!=="paid"&&open&&method==="checkout"?{orderId:row.order_id,order_id:row.order_id,currency:"INR",key:demo?null:env.RAZORPAY_KEY_ID}:{})});
  function authorizedAdmin(req){const admin=demo?"demo-admin":env.ADMIN_TOKEN;return Boolean(admin&&(demo||admin.length>=32)&&secureEqual(req.headers.get("authorization"),"Bearer "+admin));}
  async function mark(row,payment){
    if(!validCapture(payment,row))return null;
    return await store.markPaid(row,payment)
  }
  async function refresh(row){
    if(demo||row.payment_status==="paid"||!row.order_id)return row;
    const result=await razorpay("/orders/"+row.order_id+"/payments");
    for(const p of result.items||[])if(validCapture(p,row))return await mark(row,p);
    return row;
  }
  let dbHealthCache,checkoutHealthCache;
  async function databaseHealth(){
    if(!databaseReady||demo)return false;
    if(!dbHealthCache||Date.now()-dbHealthCache.time>30000){
      dbHealthCache={time:Date.now(),result:Promise.resolve().then(()=>store.healthCheck()).then(Boolean).catch(()=>false)};
    }
    return await dbHealthCache.result;
  }
  async function checkoutHealth(){
    if(!checkoutCredentials||demo)return false;
    if(!checkoutHealthCache||Date.now()-checkoutHealthCache.time>60000){
      checkoutHealthCache={time:Date.now(),result:razorpay("/orders?count=1").then(()=>true).catch(()=>false)};
    }
    return await checkoutHealthCache.result;
  }
  return async function handle(req){
    const u=new URL(req.url),op=u.searchParams.get("op")||"config";
    try{
      if(op==="checkout-health"&&req.method==="GET"){const ready=await checkoutHealth();return json({ready},ready?200:503)}
      if(op==="health"&&req.method==="GET"){const ready=await databaseHealth();return json({ready},ready?200:503)}
      if(op==="config"&&req.method==="GET")return json({open,mode,amount,paymentMethod:method,paymentLinkConfigured:Boolean(hostedURL),paymentLinkApproved:env.PAYMENT_LINK_APPROVED==="true"&&env.PAYMENT_LINK_MODE===mode,organizerEmail:env.ORGANIZER_EMAIL||"",formApproved:demo?false:env.FORM_APPROVED==="true"});
      if((op==="register"||op==="create-order")&&req.method==="POST"){
        if(!open)return fail("Registration is not open yet.",503);
        const b=await body(req);
        if(!b||!tokenOK(b.token)||b.consent!==true)return fail("Confirm your entry before proceeding.");
        if(b.amount!==undefined&&(!Number.isSafeInteger(b.amount)||b.amount<100||b.amount!==amount))return fail("The registration amount must match the fixed fee.");
        const {values,errors}=validateFields(b.player);
        if(Object.keys(errors).length)return json({error:"Check your registration details.",fields:errors},400);
        let row=await find(b.token),claimed=false;
        if(row){if(JSON.stringify(row.player)!==JSON.stringify(values)&&Object.keys(values).some(k=>row.player[k]!==values[k]))return fail("This registration already exists with different details.",409);}
        else {
          const id=randomUUID();row=await store.create({id,reference:reference(id),token_hash:sha256(b.token),player:values,consent:true,amount_paise:amount,payment_mode:mode,payment_method:method,payment_status:method==="hosted_link"?"pending":"creating",created_at:new Date().toISOString()});
          claimed=Boolean(row);row=row||await find(b.token);
        }
        if(!row)return fail("Please try again.",503);
        if(row.payment_status==="paid")return json(responseFor(row));
        if(row.payment_method==="hosted_link")return json(responseFor(row));
        if(row.order_id)return json(responseFor(row));
        if(!claimed&&row.payment_status==="order_error"){const retried=await store.retryCreate(row.id);claimed=Boolean(retried);if(retried)row=retried}
        if(!claimed)return fail("Your payment order is being prepared. Wait a few seconds and try again.",409);
        try{
          const order=demo?{id:"order_demo"+row.id.replaceAll("-",""),amount:row.amount_paise,currency:"INR"}:await razorpay("/orders",{amount:row.amount_paise,currency:"INR",receipt:row.reference,partial_payment:false,notes:{registration:row.reference}});
          if(!validProviderId(order.id,"order")||order.amount!==row.amount_paise||order.currency!=="INR")throw new Error("Invalid order");
          row=await store.setOrder(row.id,order.id);
          if(!row)throw new Error("Order storage failed");
          return json(responseFor(row));
        }catch(error){if(row?.id)await store.failCreate(row.id).catch(()=>{});throw error}
      }
      if((op==="verify"||op==="verify-payment")&&req.method==="POST"){
        const b=await body(req);
        if(!b||!tokenOK(b.token)||!validProviderId(b.razorpay_order_id,"order")||!validProviderId(b.razorpay_payment_id,"pay")||typeof b.razorpay_signature!=="string"||!/^([a-f0-9]{64})$/.test(b.razorpay_signature))return fail("Complete payment verification fields are required.",400);
        const row=await find(b.token);if(!row)return fail("Registration not found.",404);
        if(demo||!checkoutCredentials||row.payment_method!=="checkout"||!row.order_id)return fail("Invalid payment verification.",400);
        if(b.razorpay_order_id!==row.order_id||!secureEqual(hmac(env.RAZORPAY_KEY_SECRET,row.order_id+"|"+b.razorpay_payment_id),b.razorpay_signature))return fail("Payment could not be verified.",400);
        if(row.payment_status==="paid")return row.payment_id===b.razorpay_payment_id?json({...publicRow(row),success:true}):fail("Payment does not match the confirmed registration.",400);
        const payment=await razorpay("/payments/"+b.razorpay_payment_id);
        if(payment?.id!==b.razorpay_payment_id)return fail("Payment could not be verified.",400);
        const paid=await mark(row,payment);
        return json({...publicRow(paid||row),success:Boolean(paid?.payment_status==="paid")});
      }
      if(op==="status"&&req.method==="POST"){
        const b=await body(req),row=await find(b?.token);if(!row)return fail("Registration not found.",404);
        const current=await refresh(row);return json(responseFor(current));
      }
      if(op==="submit-payment-id"&&req.method==="POST"&&!demo){
        const b=await body(req),row=await find(b?.token);
        if(!row||row.payment_method!=="hosted_link")return fail("Registration not found.",404);
        if(row.payment_status==="paid")return json(responseFor(row));
        if(!validProviderId(b.paymentId,"pay"))return fail("Enter the Razorpay payment ID beginning with pay_.");
        try {const updated=await store.submitHostedPayment(row,b.paymentId);if(!updated)return fail("Unable to update payment reference.",409);return json(responseFor(updated));}
        catch(e){if(e.status===409)return fail("This payment ID is already associated with another registration.",409);throw e}
      }
      if(op==="admin-confirm-hosted"&&req.method==="POST"&&!demo){
        if(!authorizedAdmin(req))return fail("Organizer access denied.",401);
        if(!databaseReady)return fail("Database is not configured.",503);
        const b=await body(req);
        if(!b||typeof b.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(b.id)||!validProviderId(b.paymentId,"pay")||b.confirmed!==true)return fail("Confirm the matching captured payment in Razorpay before continuing.");
        try{const row=await store.confirmHostedPayment(b.id,b.paymentId,mode);if(!row)return fail("Claim is no longer pending or the payment ID has changed.",409);return json(publicRow(row));}
        catch(e){if(e.status===409)return fail("Payment ID already used by another registration.",409);throw e}
      }
      if(op==="demo-pay"&&req.method==="POST"&&demo){
        const b=await body(req),row=await find(b?.token);if(!row?.order_id)return fail("Registration not found.",404);
        return json(publicRow(await store.markPaid(row,{id:"pay_demo"+row.id.replaceAll("-",""),order_id:row.order_id})));
      }
      if(op==="webhook"&&req.method==="POST"&&!demo){
        if(!checkoutReady||!env.RAZORPAY_WEBHOOK_SECRET)return fail("Webhook unavailable",503);
        const raw=await req.text();if(raw.length>100000||!secureEqual(hmac(env.RAZORPAY_WEBHOOK_SECRET,raw),req.headers.get("x-razorpay-signature")))return fail("Invalid signature",401);
        const event=JSON.parse(raw);if(!["payment.captured","order.paid"].includes(event.event))return json({received:true});
        const payload=event.payload?.payment?.entity;
        const orderId=payload?.order_id||event.payload?.order?.entity?.id;
        if(!validProviderId(orderId,"order"))return fail("Invalid order");
        const row=await store.getByOrder(orderId);
        if(!row||row.payment_mode!==mode)return fail("Order not found; retry later.",503);
        if(row.payment_status==="paid")return json({received:true});
        if(payload&&validProviderId(payload.id,"pay")) {
          const actual=await razorpay("/payments/"+payload.id);
          if(!await mark(row,actual))return fail("Payment not captured or does not match order.",409);
        } else {const refreshed=await refresh(row);if(refreshed.payment_status!=="paid")return fail("Payment not captured.",409);}
        return json({received:true});
      }
      if(op==="admin"&&req.method==="GET"){
        const admin=demo?"demo-admin":env.ADMIN_TOKEN;
        if(!admin||(!demo&&admin.length<32))return fail("Organizer dashboard is not configured.",503);
        if(!secureEqual(req.headers.get("authorization"),"Bearer "+admin))return fail("Organizer access denied.",401);
        if(!demo&&!databaseReady)return fail("Database is not configured.",503);
        const offset=Number(u.searchParams.get("offset")||0);if(!Number.isInteger(offset)||offset<0||offset>100000)return fail("Invalid pagination.");
        const rows=await store.list(offset,mode);return json({rows,mode,hasMore:rows.length===100});
      }
      return fail("Not found.",404);
    }catch(error){if(error.clientError)return fail(error.message,error.clientError);if(error.providerError)return fail(error.status===401?"Razorpay authentication is not configured correctly. Contact the organizer.":"Razorpay is temporarily unavailable. Try again later.",error.status===401?401:500);console.error("SPL API request failed:",error.name||"Error",error.status||"");return fail("Something went wrong. Please retry or contact the organizer.",503)}
  }
}
const handler=createHandler();
export default {fetch:handler};
