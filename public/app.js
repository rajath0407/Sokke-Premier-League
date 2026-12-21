import {GROUPS,validateFields} from "./fields.js";
const $=s=>document.querySelector(s), content=$("#formContent"), error=$("#error"), stepper=$("#stepper");
const escapeHTML=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=paise=>paise==null?"To be announced":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2,minimumFractionDigits:0}).format(paise/100);
const tokenKey="spl4.registration.token";
const getToken=()=>{try{return sessionStorage.getItem(tokenKey)}catch{return null}};
function setToken(t){token=t;try{t?sessionStorage.setItem(tokenKey,t):sessionStorage.removeItem(tokenKey)}catch{}}
const makeToken=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,"0")).join("");
let token=getToken(), step=0, data={}, verified={}, config={}, consent=false, payment=null, busy=false;
const labels=["Details","Cricket","Review","Payment"];
function message(text){error.textContent=text;error.hidden=!text}
async function api(op,body){const res=await fetch("/api/index?op="+encodeURIComponent(op),{method:body===undefined?"GET":"POST",headers:body===undefined?{}:{"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});let j=await res.json();if(!res.ok){const e=new Error(j.error||"Request failed.");e.status=res.status;e.fields=j.fields;throw e}return j}
function renderStepper(){stepper.innerHTML=labels.map((l,i)=>'<div class="step '+(i===step?'active':i<step?'done':'')+'" '+(i===step?'aria-current="step"':'')+'><div class="step-num">'+(i<step?'✓':i+1)+'</div><span>'+l+'</span></div>').join("")}
function fieldMarkup(f){
 const val=data[f.key]||"", required=f.required?'<span> *</span>':' <small>(optional)</small>';
 const title=escapeHTML(f.label)+required;
 const attrs='id="'+f.key+'" name="'+f.key+'" '+(f.required?'required ':'')+'aria-describedby="error-'+f.key+'"';
 if(f.type==="radio")return '<fieldset class="field full"><legend>'+title+'</legend><div class="role-options">'+f.options.map(v=>'<label class="role-option"><input type="radio" name="'+f.key+'" value="'+escapeHTML(v)+'" '+(val===v?'checked ':'')+(f.required?'required':'')+'><span>'+escapeHTML(v)+'</span></label>').join("")+'</div><small class="field-error" id="error-'+f.key+'"></small></fieldset>';
 return '<div class="field"><label for="'+f.key+'">'+title+'</label>'+(f.type==="select"?'<select '+attrs+'><option value="">Choose an option</option>'+f.options.map(v=>'<option '+(val===v?'selected ':'')+'value="'+escapeHTML(v)+'">'+escapeHTML(v)+'</option>').join("")+'</select>':'<input '+attrs+' type="'+f.type+'" maxlength="'+(f.max||100)+'" value="'+escapeHTML(val)+'" placeholder="'+escapeHTML(f.placeholder||'')+'" autocomplete="'+(f.autocomplete||'off')+'">')+'<small class="field-error" id="error-'+f.key+'"></small></div>';
}
function groupForm(){
 const g=GROUPS[step];content.innerHTML='<h3>'+g.title+'</h3><p class="form-intro">'+g.hint+'</p><form id="player-form" novalidate><div class="field-grid">'+g.fields.map(fieldMarkup).join("")+'</div><div class="actions">'+(step?'<button class="btn btn-secondary" type="button" id="back">← Back</button>':'<span class="muted">* Required fields</span>')+'<button class="btn btn-primary" type="submit">Continue <span>→</span></button></div></form>';
 const f=$("#player-form");f.addEventListener("input",()=>{const values=Object.fromEntries(new FormData(f));Object.assign(data,values);});
 f.addEventListener("submit",e=>{e.preventDefault();const values=Object.fromEntries(new FormData(f));Object.assign(data,values);const checked=validateFields(data,step);g.fields.forEach(field=>{$("#error-"+field.key).textContent=checked.errors[field.key]||"";const el=f.elements[field.key];if(el?.setAttribute)el.setAttribute("aria-invalid",String(Boolean(checked.errors[field.key])))});
 if(Object.keys(checked.errors).length){f.elements[Object.keys(checked.errors)[0]]?.focus?.();return}Object.assign(data,checked.values);step++;render()});$("#back")?.addEventListener("click",()=>{step--;render()});
}
function review(){
 content.innerHTML='<h3>Review your registration</h3><p class="form-intro">Please verify your information before continuing to payment.</p><div class="review-grid">'+GROUPS.flatMap(g=>g.fields).map(f=>'<div class="review-item"><small>'+escapeHTML(f.label)+'</small><strong>'+escapeHTML(data[f.key]||"Not provided")+'</strong></div>').join("")+'</div><label class="consent"><input id="consent" type="checkbox" '+(consent?"checked":"")+'> <span>I confirm these details are accurate and consent to their use for tournament registration and payment processing.</span></label><div class="actions"><button class="btn btn-secondary" id="back">← Edit details</button><button class="btn btn-primary" id="prepare" '+(!consent||!config.open?'disabled':'')+'>Continue to payment →</button></div>';
 $("#consent").onchange=e=>{consent=e.target.checked;$("#prepare").disabled=!consent||!config.open};$("#back").onclick=()=>{step=0;render()};$("#prepare").onclick=prepare;
}
async function prepare(){
 if(busy)return;busy=true;message("");$("#prepare").disabled=true;$("#prepare").textContent="Preparing payment…";
 if(!token)setToken(makeToken());
 try{payment=await api("create-order",{token,player:data,consent});step=payment.status==="paid"?4:3;render()}
 catch(e){message(e.message);$("#prepare").disabled=false;$("#prepare").textContent="Continue to payment →"}
 finally{busy=false}
}
function hostedPaymentView(){
 const submitted=payment?.submittedPaymentId;
 const url=payment?.paymentURL;
 const retired=config.paymentMethod==="checkout"&&!url;
 content.innerHTML='<h3>Pay on Razorpay</h3><p class="form-intro">'+(config.mode==='test'?'Your test registration is saved. Complete a simulated payment, then return here with the test payment ID. No real money will be collected.':'Your registration is saved. Pay the fee on the official Razorpay page, then return here with the receipt payment ID.')+'</p><div class="payment-box"><h4>Player registration</h4><div class="amount">'+money(payment?.amount??config.amount)+'</div><p>Reference: '+escapeHTML(payment?.reference||"—")+'</p><p>'+ (submitted?"Payment ID submitted — awaiting organizer verification.":"Use the same name, phone and email on the Razorpay page so the organizer can match your payment.")+'</p></div>'
 +(retired?'<p class="muted">This is an earlier payment-page registration. If you have already paid, submit the receipt ID below or contact the organizer. Do not pay twice.</p>'+(!submitted?'<button class="btn btn-secondary" id="restart-checkout" type="button">Start a new unpaid registration</button>':""):"")
 +(url&&!submitted?'<a class="btn btn-primary" href="'+escapeHTML(url)+'" target="_blank" rel="noopener noreferrer">'+(config.mode==="test"?"Open Razorpay test payment page":"Open Razorpay payment page")+' ↗</a>':"")
 +'<form id="hosted-payment-form" style="margin-top:20px"><div class="field"><label for="hosted-payment-id">Razorpay payment ID</label><input id="hosted-payment-id" placeholder="pay_…" required maxlength="104" value="'+escapeHTML(submitted||"")+'"><small>Enter the payment ID from your Razorpay receipt, not the URL or UPI reference. This is not payment confirmation.</small></div><div class="actions"><button class="btn btn-secondary" id="check" type="button">Check status</button><button class="btn btn-primary" type="submit">Submit payment ID →</button></div></form>';
 $("#check").onclick=checkStatus;
 $("#restart-checkout")?.addEventListener("click",()=>{if(confirm("Start a new entry only if no payment was made on the earlier page?")){setToken(null);data={};consent=false;payment=null;step=0;render()}});
 $("#hosted-payment-form").onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;message("");try{payment=await api("submit-payment-id",{token,paymentId:$("#hosted-payment-id").value.trim()});if(payment.status==="paid")step=4;render();if(step===3)message("Payment ID saved. The organizer must match the captured "+money(payment.amount)+" payment before confirming your entry.")}catch(err){message(err.message)}finally{busy=false}};
}
function paymentView(){
 if(payment?.paymentMethod==="hosted_link"){hostedPaymentView();return}
 content.innerHTML='<h3>Secure payment</h3><p class="form-intro">One last step. Complete your entry payment.</p><div class="payment-box"><h4>Player registration</h4><div class="amount">'+money(payment?.amount??config.amount)+'</div><p>Reference: '+escapeHTML(payment?.reference||"—")+'</p><p>'+ (config.mode==="demo"?"Local demonstration only. No actual funds will be collected.":config.mode==="test"?"Razorpay test mode. No real funds will be collected.":"Use Razorpay Checkout to pay.")+'</p></div><p class="muted">If payment was interrupted, check its status first. Do not pay again if you have already been debited.</p><div class="actions"><button class="btn btn-secondary" id="check">Check status</button><button class="btn btn-primary" id="pay" '+(!payment?.orderId||!config.open?'disabled':'')+'>'+(config.mode==="demo"?"Simulate payment":"Pay "+money(payment?.amount??config.amount))+' →</button></div>';
 $("#check").onclick=checkStatus;$("#pay").onclick=startPayment;
}
async function checkStatus(){
 if(busy)return;busy=true;message("");$("#check").disabled=true;if($("#pay"))$("#pay").disabled=true;
 try{payment=await api("status",{token});if(payment.status==="paid"){step=4;render()}else{render();message("Payment is not confirmed yet. If you were debited, please wait and check again.")}}
 catch(e){message(e.message);$("#check").disabled=false;if($("#pay"))$("#pay").disabled=true}finally{busy=false}
}
let razorpayScript,checkoutOpen=false;
function loadRazorpay(){if(window.Razorpay)return Promise.resolve();if(!razorpayScript)razorpayScript=new Promise((resolve,reject)=>{let s=document.createElement("script");s.src="https://checkout.razorpay.com/v1/checkout.js";s.onload=resolve;s.onerror=()=>{razorpayScript=null;reject(new Error("Payment checkout could not load. Check your connection."))};document.head.appendChild(s)});return razorpayScript}
async function startPayment(){
 if(busy||checkoutOpen||!payment?.orderId)return;busy=true;message("");$("#pay").disabled=true;$("#check").disabled=true;
 try{
   payment=await api("status",{token});
   if(payment.status==="paid"){step=4;render();return}
   if(config.mode==="demo"){payment=await api("demo-pay",{token});step=4;render();return}
   if(!payment.orderId||!payment.key)throw new Error("Registration is not accepting payments.");
   await loadRazorpay();
   const checkout=new window.Razorpay({key:payment.key,order_id:payment.orderId,amount:payment.amount,currency:payment.currency||"INR",name:"Sokke Premier League",description:"Season 4 · 2027 · Player registration",prefill:{name:data.fullName||"",contact:data.phone||"",email:data.email||""},theme:{color:"#1c3426"},handler:async result=>{
      checkoutOpen=false;busy=true;try{payment={...payment,...await api("verify-payment",{token,razorpay_order_id:result.razorpay_order_id,razorpay_payment_id:result.razorpay_payment_id,razorpay_signature:result.razorpay_signature})};if(payment.status==="paid"){step=4;render()}else{render();message("Payment submitted; confirmation pending. Use Check status.")}}catch(e){render();message("Payment verification is pending. Check status before retrying.")}finally{busy=false}
   },modal:{ondismiss:()=>{checkoutOpen=false;busy=false;render();message("Checkout closed. Check payment status before retrying.")}}});
   checkout.on("payment.failed",()=>{message("Payment did not complete. Close the checkout and check status before retrying.")});
   checkoutOpen=true;checkout.open();return;
 }catch(e){checkoutOpen=false;render();message(e.message)}finally{busy=false}
}
function receipt(){
 content.innerHTML='<div class="receipt"><div class="success-icon">✓</div><h3>'+(config.mode==="demo"?"Demo registration complete":config.mode==="test"?"Test registration complete":"You’re registered!")+'</h3><p class="form-intro">'+(config.mode==="live"?"Your payment has been verified. Keep this reference for tournament coordination.":"This is a simulation or test. No real registration payment was collected.")+'</p><div class="receipt-code">'+escapeHTML(payment.reference)+'</div><p><strong>'+money(payment.amount)+'</strong> · '+(config.mode==="demo"?"Simulated payment":"Payment verified")+'</p><p class="muted">Payment ID: '+escapeHTML(payment.paymentId||"—")+'</p><div class="actions"><button class="btn btn-secondary" id="receipt">Download receipt</button><button class="btn btn-primary" id="new">New registration</button></div></div>';
 $("#receipt").onclick=()=>{const blob=new Blob(["Sokke Premier League Season 4 2027\n"+(config.mode==="live"?"Payment confirmation":"TEST / DEMO — NOT A REAL PAYMENT")+"\nRegistration: "+payment.reference+"\nFee: "+money(payment.amount)+"\nPayment ID: "+payment.paymentId+"\n"],{type:"text/plain"}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=payment.reference+".txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
 $("#new").onclick=()=>{setToken(null);data={};consent=false;payment=null;step=0;render()}
}
function render(){message("");renderStepper();if(step<2)groupForm();else if(step===2)review();else if(step===3)paymentView();else receipt()}
async function init(){
 try{config=await api("config");$("#fee").textContent=money(config.amount);$("#availability").textContent=config.mode==="demo"?"Local demo":config.open?(config.mode==="test"?"Test registration open":"Registration open"):"Registration not open";const n=$("#modeNotice");if(config.mode==="demo"){n.hidden=false;n.textContent="Demo only — provisional form fields, "+money(config.amount)+" sample flow; no real payment or cloud storage."}else if(!config.open){n.hidden=false;n.textContent=config.paymentMethod==="hosted_link"&&config.paymentLinkConfigured?(config.paymentLinkApproved?"Razorpay payment page configured. Registration is closed until the organizer confirms the form and database settings.":"Registration is closed until the organizer confirms a Razorpay page matching the selected payment mode and fee of "+money(config.amount)+"."):"Registration is currently closed while the organizer confirms the form and payment settings."}else if(config.mode==="test"){n.hidden=false;n.textContent="Test registration only — no real payment or official player entry will be confirmed. Use test payment details only."}
 if(config.organizerEmail){const faq=document.querySelector(".faq-list");let p=document.createElement("p");p.className="muted";let a=document.createElement("a");a.href="mailto:"+config.organizerEmail;a.textContent=config.organizerEmail;p.append("Organizer contact: ",a);faq.append(p)}
 if(token){try{payment=await api("status",{token});if(payment.status==="paid")step=4;else if(payment.orderId||payment.paymentMethod==="hosted_link")step=3}catch(e){if(e.status===404)setToken(null);else message("Unable to restore previous registration. Check again before paying.")}}
 render()
 }catch(e){content.innerHTML='<h3>Registration unavailable</h3><p class="form-intro">Please reload this page or contact the tournament organizer.</p>';$("#availability").textContent="Unavailable"}
}
init();
