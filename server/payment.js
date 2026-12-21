import { createHash, createHmac, timingSafeEqual } from "node:crypto";
export const sha256 = value => createHash("sha256").update(value).digest("hex");
export const hmac = (secret, body) => createHmac("sha256", secret).update(body).digest("hex");
export function secureEqual(a,b){if(typeof a!=="string"||typeof b!=="string")return false;const A=Buffer.from(a),B=Buffer.from(b);return A.length===B.length&&timingSafeEqual(A,B)}
export function validCapture(payment, row){return payment?.status==="captured"&&payment.order_id===row.order_id&&payment.amount===row.amount_paise&&payment.currency==="INR"&&/^pay_[\w]+$/.test(payment.id)}
export function parseFee(value){if(typeof value!=="string"||!/^\d+(\.\d{1,2})?$/.test(value))return null;const [whole,decimal=""]=value.split(".");const amount=Number(whole)*100+Number(decimal.padEnd(2,"0"));return Number.isSafeInteger(amount)&&amount>=100&&amount<=10000000?amount:null}
export function reference(id){return "SPL4-"+id.replaceAll("-","").slice(0,12).toUpperCase()}
export function createRazorpayClient(env, fetcher=fetch){
  return async (path,body)=>{
    const result=await fetcher("https://api.razorpay.com/v1"+path,{method:body?"POST":"GET",headers:{Authorization:"Basic "+Buffer.from(env.RAZORPAY_KEY_ID+":"+env.RAZORPAY_KEY_SECRET).toString("base64"),"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
    if(!result.ok)throw new Error("Payment service unavailable");
    return await result.json();
  };
}
