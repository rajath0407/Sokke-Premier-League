export function createStore(env, fetcher=fetch){
  const base = env.SUPABASE_URL?.replace(/\/$/,"");
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  async function request(path, options={}){
    const result=await fetcher(base+"/rest/v1/"+path,{method:options.method||"GET",headers:{apikey:key,...(key?.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json",Prefer:options.prefer||"return=representation"},...(options.body?{body:JSON.stringify(options.body)}:{}),signal:AbortSignal.timeout(12000)});
    if(!result.ok){const ex=new Error("Registration database unavailable");ex.status=result.status;throw ex}
    if(result.status===204)return [];
    return await result.json();
  }
  return {
    async healthCheck(){await request("registrations?select=id&limit=0");return true},
    async getByToken(tokenHash){return (await request("registrations?token_hash=eq."+encodeURIComponent(tokenHash)+"&limit=1"))[0]},
    async getByOrder(orderId){return (await request("registrations?order_id=eq."+encodeURIComponent(orderId)+"&limit=1"))[0]},
    async create(row){let r=await request("registrations?on_conflict=token_hash",{method:"POST",body:row,prefer:"resolution=ignore-duplicates,return=representation"});return r[0]||null},
    async setOrder(id,orderId){return (await request("registrations?id=eq."+id+"&payment_status=eq.creating",{method:"PATCH",body:{order_id:orderId,payment_status:"pending"}}))[0]},
    async failCreate(id){return request("registrations?id=eq."+id+"&payment_status=eq.creating",{method:"PATCH",body:{payment_status:"order_error"}})},
    async retryCreate(id){return (await request("registrations?id=eq."+id+"&payment_status=eq.order_error",{method:"PATCH",body:{payment_status:"creating"}}))[0]},
    async markPaid(row,payment){return (await request("registrations?id=eq."+row.id+"&payment_status=neq.paid&order_id=eq."+encodeURIComponent(payment.order_id),{method:"PATCH",body:{payment_status:"paid",payment_id:payment.id,paid_at:new Date().toISOString()}}))[0]||await this.getByOrder(payment.order_id)},
    async submitHostedPayment(row,paymentId){return (await request("registrations?id=eq."+row.id+"&payment_method=eq.hosted_link&payment_status=eq.pending",{method:"PATCH",body:{submitted_payment_id:paymentId}}))[0]},
    async confirmHostedPayment(id,paymentId,mode){const now=new Date().toISOString();return (await request("registrations?id=eq."+id+"&payment_method=eq.hosted_link&payment_mode=eq."+encodeURIComponent(mode)+"&payment_status=eq.pending&submitted_payment_id=eq."+encodeURIComponent(paymentId),{method:"PATCH",body:{payment_status:"paid",payment_id:paymentId,paid_at:now,manual_reviewed_at:now}}))[0]},
    async list(offset=0,mode){return request("registrations?select=id,reference,player,amount_paise,payment_status,payment_method,payment_id,submitted_payment_id,manual_reviewed_at,created_at,paid_at&payment_mode=eq."+encodeURIComponent(mode)+"&order=created_at.desc&limit=100&offset="+offset)}
  }
}
export function memoryStore(){
  const rows=new Map();
  return {
    async getByToken(hash){return [...rows.values()].find(x=>x.token_hash===hash)},
    async getByOrder(order){return [...rows.values()].find(x=>x.order_id===order)},
    async create(row){if(await this.getByToken(row.token_hash))return null;rows.set(row.id,row);return row},
    async setOrder(id,orderId){let row=rows.get(id);if(row?.payment_status!=="creating")return null;Object.assign(row,{order_id:orderId,payment_status:"pending"});return row},
    async failCreate(id){let row=rows.get(id);if(row?.payment_status==="creating")row.payment_status="order_error"},
    async retryCreate(id){let row=rows.get(id);if(row?.payment_status!=="order_error")return null;row.payment_status="creating";return row},
    async markPaid(row,payment){if(row.payment_status!=="paid")Object.assign(row,{payment_status:"paid",payment_id:payment.id,paid_at:new Date().toISOString()});return row},
    async submitHostedPayment(row,paymentId){if(row.payment_status!=="pending"||row.payment_method!=="hosted_link")return null;if([...rows.values()].some(x=>x.id!==row.id&&(x.submitted_payment_id===paymentId||x.payment_id===paymentId)))throw Object.assign(new Error("Duplicate payment"),{status:409});row.submitted_payment_id=paymentId;return row},
    async confirmHostedPayment(id,paymentId,mode){const row=rows.get(id);if(!row||row.payment_method!=="hosted_link"||row.payment_mode!==mode||row.payment_status!=="pending"||row.submitted_payment_id!==paymentId)return null;if([...rows.values()].some(x=>x.id!==row.id&&x.payment_id===paymentId))throw Object.assign(new Error("Duplicate payment"),{status:409});const now=new Date().toISOString();Object.assign(row,{payment_status:"paid",payment_id:paymentId,paid_at:now,manual_reviewed_at:now});return row},
    async list(offset=0,mode){return [...rows.values()].filter(row=>row.payment_mode===mode).reverse().slice(offset,offset+100).map(({token_hash,order_id,...row})=>row)}
  }
}
