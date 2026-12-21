import {createServer} from "node:http";
import {readFile,stat} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {createHandler} from "../api/index.js";
const demo=process.argv.includes("--demo");
const handler=createHandler({...process.env,SPL_LOCAL_DEMO:demo?"1":"0"});
const publicDir=resolve("public");
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".png":"image/png",".jpg":"image/jpeg",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/api/index"){
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>120000){res.writeHead(413);res.end();return}chunks.push(chunk)}
   const body=Buffer.concat(chunks);
   const response=await handler(new Request(url,{method:req.method,headers:req.headers,...(!["GET","HEAD"].includes(req.method)?{body}: {})}));
   res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  const path=resolve(publicDir,"."+decodeURIComponent(url.pathname==="/"?"/index.html":url.pathname));if(!path.startsWith(publicDir+sep)||!(await stat(path)).isFile())throw Error();
  res.writeHead(200,{"Content-Type":types[extname(path)]||"application/octet-stream","X-Content-Type-Options":"nosniff"});res.end(await readFile(path));
 }catch{res.writeHead(404);res.end("Not found")}
});
const port=Number(process.env.PORT||3000);server.listen(port,"127.0.0.1",()=>console.log("SPL "+(demo?"local demo":"configured server")+" at http://localhost:"+port));
