import { access } from "node:fs/promises";
for(const p of ["public/index.html","public/admin.html","public/app.js","public/fields.js","public/styles.css","public/assets/cricket-hero.png","api/index.js","supabase/001_registrations.sql","supabase/002_hosted_payment_page.sql"])await access(p);
console.log("Static website and serverless API ready.");
