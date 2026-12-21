// Provisional registration form. Replace this schema with the organizer-approved
// Google Form questions; the browser AND server use this same source.
export const GROUPS = [
  {title:"Player details", hint:"Tell us a little about yourself.", fields:[
    {key:"fullName",label:"Full name",type:"text",required:true,max:100,placeholder:"Enter your full name",autocomplete:"name"},
    {key:"phone",label:"Mobile number",type:"tel",required:true,max:15,placeholder:"10-digit mobile number",autocomplete:"tel"},
    {key:"email",label:"Email address",type:"email",required:false,max:180,placeholder:"you@example.com",autocomplete:"email"},
    {key:"location",label:"Village / town",type:"text",required:true,max:100,placeholder:"Enter your village or town"}
  ]},
  {title:"Cricket profile", hint:"Let the organizers know how you play.",fields:[
    {key:"role",label:"Player role",type:"radio",required:true,options:["Batter","Bowler","All-rounder","Wicketkeeper"]},
    {key:"batting",label:"Batting style",type:"select",required:true,options:["Right-hand bat","Left-hand bat","Not applicable"]},
    {key:"bowling",label:"Bowling style",type:"select",required:true,options:["Right-arm pace","Left-arm pace","Right-arm spin","Left-arm spin","Not applicable"]},
    {key:"experience",label:"Cricket experience",type:"select",required:false,options:["Beginner","Recreational","Club / league","Competitive"]}
  ]}
];
export function validateFields(input, groupIndex = null) {
  const fields = (groupIndex === null ? GROUPS : [GROUPS[groupIndex]]).flatMap(x=>x.fields);
  const values = {}, errors = {};
  for(const f of fields) {
    let value=typeof input?.[f.key]==="string" ? input[f.key].trim() : "";
    if(f.key==="phone") value=value.replace(/[\s()-]/g,"").replace(/^\+91(?=\d{10}$)/,"");
    if(!value){if(f.required) errors[f.key]="This field is required."; else values[f.key]="";continue;}
    if(value.length>(f.max||100)) errors[f.key]="This answer is too long.";
    else if(f.options&&!f.options.includes(value)) errors[f.key]="Choose an available option.";
    else if(f.type==="tel"&&!/^[6-9]\d{9}$/.test(value)) errors[f.key]="Enter a valid 10-digit Indian mobile number.";
    else if(f.type==="email"&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors[f.key]="Enter a valid email address.";
    else values[f.key]=value;
  }
  return {values,errors};
}
