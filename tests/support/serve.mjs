import {createServer} from "node:http";
import {Readable} from "node:stream";
import {testWorker} from "./worker.mjs";

const fixture=testWorker();
globalThis.fetch=fixture.downstream;
const origin="http://127.0.0.1:3002";
createServer(async (incoming,outgoing)=>{
  try{
    const hasBody=incoming.method!=="GET"&&incoming.method!=="HEAD";
    const request=new Request(origin+incoming.url,{
      method:incoming.method,headers:incoming.headers,
      ...(hasBody?{body:Readable.toWeb(incoming),duplex:"half"}:{})
    });
    const response=await fixture.handle(request);
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    if(response.body)Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  }catch{
    outgoing.writeHead(500).end("Test fixture error");
  }
}).listen(3002,"127.0.0.1");
