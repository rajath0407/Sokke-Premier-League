import {test} from "node:test";
import assert from "node:assert/strict";
import {createHandler} from "../api/index.js";
import {memoryStore} from "../server/storage.js";
import {hmac,parseFee,validCapture} from "../server/payment.js";
import {validateFields} from "../public/fields.js";
const sample={fullName:"Test Player",phone:"9876543210",email:"test@example.com",location:"Sokke",role:"All-rounder",batting:"Right-hand bat",bowling:"Right-arm pace",experience:"Recreational"};
const token="a".repeat(64);
const env={REGISTRATION_FEE_INR:"150",PAYMENT_MODE:"test",FORM_APPROVED:"true",REGISTRATION_OPEN:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SECRET_KEY:"never-expose-me",RAZORPAY_KEY_ID:"rzp_test_fake",RAZORPAY_KEY_SECRET:"paymentSecret",RAZORPAY_WEBHOOK_SECRET:"webhookSecret",ADMIN_TOKEN:"a-strong-token-at-least-32-characters"};
async function call(handler,op,body,headers={}){const r=await handler(new Request("http://localhost/api/index?op="+op,{method:body===undefined?"GET":"POST",headers:{...(body!==undefined?{"Content-Type":"application/json"}:{}),...headers},...(body!==undefined?{body:typeof body==="string"?body:JSON.stringify(body)}:{})}));return [r.status,await r.json()]}
test("validates required fields, phone and options",()=>{assert.deepEqual(validateFields(sample).errors,{});assert.equal(validateFields({...sample,phone:"123"}).errors.phone,"Enter a valid 10-digit Indian mobile number.");assert.ok(validateFields({...sample,role:"Unknown"}).errors.role);assert.equal(parseFee("150"),15000);assert.equal(parseFee("150.50"),15050);assert.equal(parseFee("-150"),null)});
test("production remains closed without approved form / secrets, demo disabled on Vercel",async()=>{const h=createHandler({...env,FORM_APPROVED:"false",SPL_LOCAL_DEMO:"1",VERCEL:"1"});const [s,c]=await call(h,"config");assert.equal(s,200);assert.equal(c.open,false);assert.equal(c.mode,"test");assert.equal(c.amount,15000);assert.equal(JSON.stringify(c).includes("never-expose-me"),false);assert.equal((await call(h,"register",{token,consent:true,player:sample}))[0],503);assert.equal((await call(h,"demo-pay",{token}))[0],404)});
test("local demo supports full registration and dashboard, reuses same order",async()=>{const h=createHandler({SPL_LOCAL_DEMO:"1",REGISTRATION_FEE_INR:"150"});assert.equal((await call(h,"config"))[1].mode,"demo");const [s,p]=await call(h,"register",{token,player:sample,consent:true,amount:1});assert.equal(s,200);assert.equal(p.amount,15000);assert.equal(p.status,"pending");assert.equal((await call(h,"register",{token,player:sample,consent:true}))[1].orderId,p.orderId);const [ps,paid]=await call(h,"demo-pay",{token});assert.equal(ps,200);assert.equal(paid.status,"paid");assert.equal((await call(h,"status",{token}))[1].status,"paid");assert.equal((await call(h,"admin"))[0],401);const [a,admin]=await call(h,"admin",undefined,{Authorization:"Bearer demo-admin"});assert.equal(a,200);assert.equal(admin.rows.length,1);assert.equal(admin.rows[0].player.fullName,sample.fullName);assert.equal(admin.rows[0].token_hash,undefined)});
test("server-created amount, signature validation, capture checks, webhook and admin protection",async()=>{
 let payment={id:"pay_test",order_id:"order_test",amount:15000,currency:"INR",status:"authorized"};let createCount=0;
 const h=createHandler(env,{store:memoryStore(),razorpay:async(path,body)=>{if(path==="/orders"){createCount++;assert.equal(body.amount,15000);return {id:"order_test",amount:body.amount,currency:"INR"}}if(path==="/payments/pay_test")return payment;if(path==="/orders/order_test/payments")return {items:[payment]};throw Error("unknown request")}});
 const [s,p]=await call(h,"register",{token,player:sample,consent:true,amount:1});assert.equal(s,200);assert.equal(p.status,"pending");assert.equal(p.amount,15000);await call(h,"register",{token,player:sample,consent:true});assert.equal(createCount,1);
 const payload={token,razorpay_order_id:p.orderId,razorpay_payment_id:payment.id,razorpay_signature:"invalid"};
 assert.equal((await call(h,"verify",payload))[0],400);payload.razorpay_signature=hmac(env.RAZORPAY_KEY_SECRET,p.orderId+"|"+payment.id);
 assert.equal((await call(h,"verify",payload))[1].status,"pending");
 payment={...payment,status:"captured",amount:100};assert.equal((await call(h,"verify",payload))[1].status,"pending");
 payment={...payment,amount:15000};assert.equal(validCapture(payment,{order_id:p.orderId,amount_paise:15000}),true);
 const event=JSON.stringify({event:"payment.captured",payload:{payment:{entity:payment}}});
 assert.equal((await call(h,"webhook",event,{"x-razorpay-signature":"bad"}))[0],401);
 assert.equal((await call(h,"webhook",event,{"x-razorpay-signature":hmac(env.RAZORPAY_WEBHOOK_SECRET,event)}))[0],200);
 assert.equal((await call(h,"verify",payload))[1].status,"paid");assert.equal((await call(h,"status",{token:"b".repeat(64)}))[0],404);
 const [,adm]=await call(h,"admin",undefined,{Authorization:"Bearer "+env.ADMIN_TOKEN});assert.equal(adm.rows[0].payment_status,"paid");assert.equal(adm.rows[0].token_hash,undefined);
});
