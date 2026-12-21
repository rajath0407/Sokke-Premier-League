import Razorpay from "razorpay";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
export const sha256 = value => createHash("sha256").update(value).digest("hex");
export const hmac = (secret, body) => createHmac("sha256", secret).update(body).digest("hex");
export function secureEqual(a,b){if(typeof a!=="string"||typeof b!=="string")return false;const A=Buffer.from(a),B=Buffer.from(b);return A.length===B.length&&timingSafeEqual(A,B)}
export function validCapture(payment, row){return payment?.status==="captured"&&payment.order_id===row.order_id&&payment.amount===row.amount_paise&&payment.currency==="INR"&&/^pay_[\w]+$/.test(payment.id)}
export function parseFee(value){if(typeof value!=="string"||!/^\d+(\.\d{1,2})?$/.test(value))return null;const [whole,decimal=""]=value.split(".");const amount=Number(whole)*100+Number(decimal.padEnd(2,"0"));return Number.isSafeInteger(amount)&&amount>=100&&amount<=10000000?amount:null}
export function reference(id){return "SPL4-"+id.replaceAll("-","").slice(0,12).toUpperCase()}
export function createRazorpayClient(env, factory=options=>new Razorpay(options)){
  let client;
  return async (path,body)=>{
    try {
      if(!env.RAZORPAY_KEY_ID||!env.RAZORPAY_KEY_SECRET)throw Object.assign(new Error("Payment credentials missing"),{statusCode:401});
      if(!client){
        client=factory({key_id:env.RAZORPAY_KEY_ID,key_secret:env.RAZORPAY_KEY_SECRET});
        // The pinned SDK uses Axios. Bound the provider call so a failed request cannot hang indefinitely.
        if(client.api?.rq?.defaults)client.api.rq.defaults.timeout=15000;
      }
      if(path==="/orders"&&body)return await client.orders.create(body);
      if(path==="/orders?count=1"&&!body)return await client.orders.all({count:1});
      const order=path.match(/^\/orders\/(order_[A-Za-z0-9]+)\/payments$/);
      if(order&&!body)return await client.orders.fetchPayments(order[1]);
      const payment=path.match(/^\/payments\/(pay_[A-Za-z0-9]+)$/);
      if(payment&&!body)return await client.payments.fetch(payment[1]);
      throw new Error("Unsupported payment operation");
    }catch(error){
      // SDK errors can include provider response details. Do not expose or log them.
      const status=Number(error?.statusCode||error?.response?.status);
      throw Object.assign(new Error("Payment service unavailable"),{providerError:true,status:status===401||status===403?401:500});
    }
  };
}
