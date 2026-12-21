const $=s=>document.querySelector(s);let token="",rows=[],offset=0,more=false,displayed=[],mode="";
const money=p=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(p/100);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fieldValues=r=>[r.reference,r.player?.fullName,r.player?.phone,r.player?.email,r.player?.location,r.player?.role,money(r.amount_paise),r.payment_status,r.payment_id||r.submitted_payment_id||"—",r.created_at?new Date(r.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}):"—"];
async function load(){
 $("#admin-error").textContent="";
 try{const res=await fetch("/api/index?op=admin&offset="+offset,{headers:{Authorization:"Bearer "+token}}),j=await res.json();if(!res.ok)throw new Error(j.error||"Unauthorized");rows=j.rows;mode=j.mode;more=j.hasMore;$("#admin-mode").textContent=mode==="test"?"TEST MODE — records and payments below are simulations, not official entries or collected funds.":mode==="demo"?"LOCAL DEMO — no real payments.":"LIVE MODE";$("#login").hidden=true;$("#dashboard").hidden=false;$("#admin-token").value="";render()}catch(e){$("#admin-error").textContent=e.message}
}
function render(){
 let term=$("#search").value.toLowerCase().trim(),filter=$("#filter").value;
 displayed=rows.filter(r=>(!filter||r.payment_status===filter)&&(!term||fieldValues(r).join(" ").toLowerCase().includes(term)));
 const paid=rows.filter(r=>r.payment_status==="paid");$("#stats").innerHTML='<div><small>Registrations on page</small><strong>'+rows.length+'</strong></div><div><small>Paid on page</small><strong>'+paid.length+'</strong></div><div><small>'+(mode==="live"?"Collected on page":"Simulated amount on page")+'</small><strong>'+money(paid.reduce((total,r)=>total+r.amount_paise,0))+'</strong></div>';
 $("#rows").innerHTML=displayed.length?displayed.map(r=>'<tr>'+fieldValues(r).map(v=>'<td>'+esc(v||"—")+'</td>').join("")+'<td>'+(r.payment_method==="hosted_link"&&r.payment_status==="pending"&&r.submitted_payment_id?'<button type="button" class="btn btn-secondary" data-review="'+esc(r.id)+'">Confirm captured</button>':"—")+'</td></tr>').join(""):'<tr><td colspan="11">No matching registrations.</td></tr>';
 document.querySelectorAll("[data-review]").forEach(button=>button.onclick=async()=>{
 const row=rows.find(r=>r.id===button.dataset.review);if(!row||!row.submitted_payment_id)return;
 if(!window.confirm("Confirm ONLY after checking Razorpay Dashboard: "+row.submitted_payment_id+" is CAPTURED for "+money(row.amount_paise)+", from the tournament payment page in "+mode.toUpperCase()+" mode, matches this player's contact/reference, and has not been refunded or used before. Mark this registration paid?"))return;
 button.disabled=true;
 try{const response=await fetch("/api/index?op=admin-confirm-hosted",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({id:row.id,paymentId:row.submitted_payment_id,confirmed:true})});const result=await response.json();if(!response.ok)throw Error(result.error||"Unable to confirm.");await load()}catch(e){$("#admin-error").textContent=e.message;button.disabled=false}
 });
 $("#page").textContent="Page "+(offset/100+1);$("#prev").disabled=offset===0;$("#next").disabled=!more;
}
$("#login-form").onsubmit=e=>{e.preventDefault();token=$("#admin-token").value;offset=0;load()};$("#refresh").onclick=load;$("#search").oninput=render;$("#filter").onchange=render;$("#prev").onclick=()=>{if(offset){offset-=100;load()}};$("#next").onclick=()=>{if(more){offset+=100;load()}};$("#logout").onclick=()=>{token="";rows=[];displayed=[];$("#dashboard").hidden=true;$("#login").hidden=false;$("#rows").innerHTML="";$("#stats").innerHTML="";$("#admin-error").textContent=""};
$("#export").onclick=()=>{const csv=v=>'"'+String(v??"").replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';const lines=[["Reference","Name","Phone","Email","Location","Role","Fee","Payment status","Payment ID","Registered"],...displayed.map(fieldValues)].map(r=>r.map(csv).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob([lines],{type:"text/csv;charset=utf-8"}));const a=Object.assign(document.createElement("a"),{href:url,download:"spl4-"+mode+"-registrations.csv"});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
