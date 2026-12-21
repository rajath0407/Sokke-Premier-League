import {test} from "node:test";
import assert from "node:assert/strict";
import {createHandler} from "../api/index.js";
import {createStore,memoryStore} from "../server/storage.js";
import {createRazorpayClient,hmac,parseFee,validCapture} from "../server/payment.js";
import {validateFields} from "../public/fields.js";
const sample={fullName:"Test Player",phone:"9876543210",email:"test@example.com",location:"Sokke",role:"All-rounder",batting:"Right-hand bat",bowling:"Right-arm pace",experience:"Recreational"};
const token="a".repeat(64);
const env={REGISTRATION_FEE_INR:"100",PAYMENT_MODE:"test",FORM_APPROVED:"true",REGISTRATION_OPEN:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SECRET_KEY:"never-expose-me",RAZORPAY_KEY_ID:"rzp_test_fake",RAZORPAY_KEY_SECRET:"paymentSecret",RAZORPAY_WEBHOOK_SECRET:"webhookSecret",ADMIN_TOKEN:"a-strong-token-at-least-32-characters"};
async function call(handler,op,body,headers={}){const r=await handler(new Request("http://localhost/api/index?op="+op,{method:body===undefined?"GET":"POST",headers:{...(body!==undefined?{"Content-Type":"application/json"}:{}),...headers},...(body!==undefined?{body:typeof body==="string"?body:JSON.stringify(body)}:{})}));return [r.status,await r.json()]}
test("validates required fields, phone and options",()=>{assert.deepEqual(validateFields(sample).errors,{});assert.equal(validateFields({...sample,phone:"123"}).errors.phone,"Enter a valid 10-digit Indian mobile number.");assert.ok(validateFields({...sample,role:"Unknown"}).errors.role);assert.equal(parseFee("100"),10000);assert.equal(parseFee("100.50"),10050);assert.equal(parseFee("-100"),null)});
test("production remains closed without approved form / secrets, demo disabled on Vercel",async()=>{const h=createHandler({...env,FORM_APPROVED:"false",SPL_LOCAL_DEMO:"1",VERCEL:"1"});const [s,c]=await call(h,"config");assert.equal(s,200);assert.equal(c.open,false);assert.equal(c.mode,"test");assert.equal(c.amount,10000);assert.equal(JSON.stringify(c).includes("never-expose-me"),false);assert.equal((await call(h,"register",{token,consent:true,player:sample}))[0],503);assert.equal((await call(h,"demo-pay",{token}))[0],404)});
test("local demo supports full registration and dashboard, reuses same order",async()=>{const h=createHandler({SPL_LOCAL_DEMO:"1",REGISTRATION_FEE_INR:"100"});assert.equal((await call(h,"config"))[1].mode,"demo");const [s,p]=await call(h,"register",{token,player:sample,consent:true,amount:10000});assert.equal(s,200);assert.equal(p.amount,10000);assert.equal(p.status,"pending");assert.equal((await call(h,"register",{token,player:sample,consent:true}))[1].orderId,p.orderId);const [ps,paid]=await call(h,"demo-pay",{token});assert.equal(ps,200);assert.equal(paid.status,"paid");assert.equal((await call(h,"status",{token}))[1].status,"paid");assert.equal((await call(h,"admin"))[0],401);const [a,admin]=await call(h,"admin",undefined,{Authorization:"Bearer demo-admin"});assert.equal(a,200);assert.equal(admin.rows.length,1);assert.equal(admin.rows[0].player.fullName,sample.fullName);assert.equal(admin.rows[0].token_hash,undefined)});
test("server-created amount, signature validation, capture checks, webhook and admin protection",async()=>{
 let payment={id:"pay_test",order_id:"order_test",amount:10000,currency:"INR",status:"authorized"};let createCount=0;
 const h=createHandler(env,{store:memoryStore(),razorpay:async(path,body)=>{if(path==="/orders"){createCount++;assert.equal(body.amount,10000);return {id:"order_test",amount:body.amount,currency:"INR"}}if(path==="/payments/pay_test")return payment;if(path==="/orders/order_test/payments")return {items:[payment]};throw Error("unknown request")}});
 const [s,p]=await call(h,"register",{token,player:sample,consent:true,amount:10000});assert.equal(s,200);assert.equal(p.status,"pending");assert.equal(p.amount,10000);assert.equal(p.order_id,p.orderId);assert.equal(p.currency,"INR");await call(h,"register",{token,player:sample,consent:true});assert.equal(createCount,1);
 const payload={token,razorpay_order_id:p.orderId,razorpay_payment_id:payment.id,razorpay_signature:"invalid"};
 assert.equal((await call(h,"verify",payload))[0],400);payload.razorpay_signature=hmac(env.RAZORPAY_KEY_SECRET,p.orderId+"|"+payment.id);
 assert.equal((await call(h,"verify",payload))[1].status,"pending");
 payment={...payment,status:"captured",amount:100};assert.equal((await call(h,"verify",payload))[1].status,"pending");
 payment={...payment,amount:10000};assert.equal(validCapture(payment,{order_id:p.orderId,amount_paise:10000}),true);
 const event=JSON.stringify({event:"payment.captured",payload:{payment:{entity:payment}}});
 assert.equal((await call(h,"webhook",event,{"x-razorpay-signature":"bad"}))[0],401);
 assert.equal((await call(h,"webhook",event,{"x-razorpay-signature":hmac(env.RAZORPAY_WEBHOOK_SECRET,event)}))[0],200);
 assert.equal((await call(h,"verify",payload))[1].status,"paid");assert.equal((await call(h,"status",{token:"b".repeat(64)}))[0],404);
 const [,adm]=await call(h,"admin",undefined,{Authorization:"Bearer "+env.ADMIN_TOKEN});assert.equal(adm.rows[0].payment_status,"paid");assert.equal(adm.rows[0].token_hash,undefined);
});
test("hosted payment page requires proper setup and manual reconciliation, not a self-reported ID",async()=>{
 const hosted={...env,PAYMENT_MODE:"live",PAYMENT_LINK_MODE:"live",PAYMENT_METHOD:"hosted_link",HOSTED_PAYMENT_URL:"https://rzp.io/rzp/example",PAYMENT_LINK_APPROVED:"true",RAZORPAY_KEY_ID:"",RAZORPAY_KEY_SECRET:"",RAZORPAY_WEBHOOK_SECRET:""};
 const closed=createHandler({...hosted,FORM_APPROVED:"false"},{store:memoryStore()});
 assert.equal((await call(closed,"config"))[1].open,false);
 assert.equal((await call(closed,"register",{token,player:sample,consent:true}))[0],503);
 assert.equal((await call(createHandler({...hosted,HOSTED_PAYMENT_URL:"https://untrusted.example/payment"},{store:memoryStore()}),"config"))[1].open,false);
 const h=createHandler(hosted,{store:memoryStore(),razorpay:async()=>{throw Error("Hosted page must not create a checkout order")}});
 const [s,p]=await call(h,"register",{token,player:sample,consent:true});assert.equal(s,200);assert.equal(p.paymentURL,hosted.HOSTED_PAYMENT_URL);assert.equal(p.status,"pending");assert.equal(p.amount,10000);assert.equal(p.orderId,undefined);
 assert.equal((await call(h,"submit-payment-id",{token,paymentId:"https://rzp.io/rzp/example"}))[0],400);
 const [sub,claim]=await call(h,"submit-payment-id",{token,paymentId:"pay_claim"});assert.equal(sub,200);assert.equal(claim.status,"pending");assert.equal(claim.submittedPaymentId,"pay_claim");assert.equal(claim.paymentId,null);assert.equal(claim.paymentURL,undefined);
 const [,list]=await call(h,"admin",undefined,{Authorization:"Bearer "+hosted.ADMIN_TOKEN});
 const id=list.rows[0].id;
 assert.equal((await call(h,"admin-confirm-hosted",{id,paymentId:"pay_claim",confirmed:true}))[0],401);
 const adm={Authorization:"Bearer "+hosted.ADMIN_TOKEN};
 assert.equal((await call(h,"admin-confirm-hosted",{id,paymentId:"pay_wrong",confirmed:true},adm))[0],409);
 assert.equal((await call(h,"admin-confirm-hosted",{id,paymentId:"pay_claim",confirmed:false},adm))[0],400);
 const [second]=await call(h,"register",{token:"b".repeat(64),player:sample,consent:true});assert.equal(second,200);
 assert.equal((await call(h,"submit-payment-id",{token:"b".repeat(64),paymentId:"pay_claim"}))[0],409);
 const [confirmed,paid]=await call(h,"admin-confirm-hosted",{id,paymentId:"pay_claim",confirmed:true},adm);assert.equal(confirmed,200);assert.equal(paid.status,"paid");assert.equal(paid.paymentId,"pay_claim");
});

test("new fee defaults to 100 rupees and unapproved hosted page never opens",async()=>{
 const base={...env,PAYMENT_MODE:"live",PAYMENT_LINK_MODE:"live",PAYMENT_METHOD:"hosted_link",HOSTED_PAYMENT_URL:"https://rzp.io/rzp/example",PAYMENT_LINK_APPROVED:"false"};
 const h=createHandler(base,{store:memoryStore()});
 const [,config]=await call(h,"config"); assert.equal(config.amount,10000);assert.equal(config.paymentLinkApproved,false);assert.equal(config.open,false);
 assert.equal((await call(h,"register",{token,player:sample,consent:true}))[0],503);
 assert.equal((await call(createHandler({SPL_LOCAL_DEMO:"1"}),"config"))[1].amount,10000);
 const store=memoryStore();
 const old=createHandler({...base,REGISTRATION_FEE_INR:"150",PAYMENT_LINK_APPROVED:"true"},{store});
 const [,original]=await call(old,"register",{token,player:sample,consent:true});
 assert.equal(original.amount,15000);assert.ok(original.paymentURL);
 const fresh=createHandler({...base,PAYMENT_LINK_APPROVED:"true"},{store});
 const [,prior]=await call(fresh,"status",{token});assert.equal(prior.amount,15000);assert.equal(prior.paymentURL,undefined);
});

test("Supabase server credentials use correct headers and health exposes no records",async()=>{
 let requests=[];
 const fetcher=async(url,opts)=>{requests.push({url,headers:opts.headers});return Response.json([])};
 const secretStore=createStore({...env,SUPABASE_SECRET_KEY:"sb_secret_mock"},fetcher);
 const legacyStore=createStore({...env,SUPABASE_SECRET_KEY:"",SUPABASE_SERVICE_ROLE_KEY:"mock_legacy"},fetcher);
 assert.equal(await secretStore.healthCheck(),true);
 assert.equal(requests[0].headers.apikey,"sb_secret_mock");
 assert.equal(requests[0].headers.Authorization,undefined);
 assert.ok(requests[0].url.endsWith("/registrations?select=id&limit=0"));
 await legacyStore.healthCheck();
 assert.equal(requests[1].headers.Authorization,"Bearer mock_legacy");
 const [code,health]=await call(createHandler(env,{store:secretStore}),"health");
 assert.equal(code,200);assert.deepEqual(health,{ready:true});
 const [badCode,bad]=await call(createHandler(env,{store:{healthCheck:async()=>{throw Error("private error")}}}),"health");
 assert.equal(badCode,503);assert.deepEqual(bad,{ready:false});
 assert.equal((await call(createHandler({...env,SUPABASE_SECRET_KEY:""}),"health"))[0],503);
});

test("hosted test mode is isolated and a test URL cannot be approved for live mode",async()=>{
 const hosted={...env,PAYMENT_MODE:"test",PAYMENT_LINK_MODE:"test",PAYMENT_METHOD:"hosted_link",HOSTED_PAYMENT_URL:"https://rzp.io/rzp/example",PAYMENT_LINK_APPROVED:"true"};
 const store=memoryStore();
 const h=createHandler(hosted,{store});const [,cfg]=await call(h,"config");assert.equal(cfg.open,true);assert.equal(cfg.mode,"test");
 const [s,p]=await call(h,"register",{token,player:sample,consent:true});assert.equal(s,200);assert.equal(p.mode,"test");assert.equal(p.paymentURL,hosted.HOSTED_PAYMENT_URL);
 const live=createHandler({...hosted,PAYMENT_MODE:"live"},{store});assert.equal((await call(live,"config"))[1].open,false);
 assert.equal((await call(live,"status",{token}))[0],404);
 const [,admin]=await call(h,"admin",undefined,{Authorization:"Bearer "+hosted.ADMIN_TOKEN});assert.equal(admin.mode,"test");assert.equal(admin.rows.length,1);
});

test("checkout aliases enforce fixed fee, required signature fields, and capture verification",async()=>{
 const store=memoryStore();const envNoWebhook={...env,RAZORPAY_WEBHOOK_SECRET:""};let requests=0;
 const provider=async(path,params)=>{requests++;if(path==="/orders?count=1")return {items:[]};if(path==="/orders"){assert.equal(params.amount,10000);assert.equal(params.currency,"INR");assert.equal(params.partial_payment,false);return {id:"order_standard",amount:10000,currency:"INR"}}if(path==="/payments/pay_standard")return {id:"pay_standard",order_id:"order_standard",amount:10000,currency:"INR",status:"captured"};throw Error("unexpected operation")};
 const h=createHandler(envNoWebhook,{store,razorpay:provider});
 const [,cfg]=await call(h,"config");assert.equal(cfg.open,true);assert.equal(cfg.paymentMethod,"checkout");
 assert.equal((await call(h,"create-order",{token,player:sample,consent:true,amount:1}))[0],400);
 assert.equal((await call(h,"create-order",{token,player:sample,consent:true,amount:20000}))[0],400);
 assert.equal(requests,0);
 const [s,p]=await call(h,"create-order",{token,player:sample,consent:true});assert.equal(s,200);assert.equal(p.order_id,"order_standard");assert.equal(p.amount,10000);assert.equal(p.currency,"INR");assert.equal(p.key,env.RAZORPAY_KEY_ID);assert.equal(JSON.stringify(p).includes(env.RAZORPAY_KEY_SECRET),false);
 assert.equal((await call(h,"verify-payment",{token}))[0],400);
 const payload={token,razorpay_order_id:p.order_id,razorpay_payment_id:"pay_standard",razorpay_signature:"0".repeat(64)};
 assert.equal((await call(h,"verify-payment",payload))[0],400);
 assert.equal((await store.getByOrder(p.order_id)).payment_status,"pending");
 payload.razorpay_signature=hmac(env.RAZORPAY_KEY_SECRET,p.order_id+"|pay_standard");
 const [verified,result]=await call(h,"verify-payment",payload);assert.equal(verified,200);assert.equal(result.success,true);assert.equal(result.status,"paid");
 assert.equal((await call(h,"webhook",{}))[0],503);
 assert.equal((await call(h,"checkout-health"))[1].ready,true);
 const live=createHandler({...envNoWebhook,PAYMENT_MODE:"live",RAZORPAY_KEY_ID:"rzp_live_fake"},{store,razorpay:provider});assert.equal((await call(live,"config"))[1].open,false);
});
test("Razorpay SDK adapter sanitizes failures and routes supported operations",async()=>{
 const mock={api:{rq:{defaults:{}}},orders:{create:async p=>({id:"order_mock",...p}),all:async({count})=>({count}),fetchPayments:async id=>({items:[{order_id:id}]})},payments:{fetch:async id=>({id})}};
 const client=createRazorpayClient(env,options=>{assert.equal(options.key_id,env.RAZORPAY_KEY_ID);assert.equal(options.key_secret,env.RAZORPAY_KEY_SECRET);return mock});
 assert.equal((await client("/orders",{amount:10000,currency:"INR",receipt:"test"})).id,"order_mock");
 assert.equal(mock.api.rq.defaults.timeout,15000);assert.equal((await client("/orders?count=1")).count,1);
 assert.equal((await client("/orders/order_mock/payments")).items[0].order_id,"order_mock");assert.equal((await client("/payments/pay_mock")).id,"pay_mock");
 for(const statusCode of [401,500]){const failure=createRazorpayClient(env,()=>({orders:{create:async()=>{throw {statusCode,error:{description:"private provider error"}}}}}));
 const h=createHandler(env,{store:memoryStore(),razorpay:failure});const [status,response]=await call(h,"create-order",{token,player:sample,consent:true});assert.equal(status,statusCode);assert.equal(JSON.stringify(response).includes("private provider error"),false);}
});
