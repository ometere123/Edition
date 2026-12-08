import {cache} from "react";
import {API} from "./api";

export const editionSnapshot=cache(async id=>{
  if(!/^[a-f0-9]{32}$/.test(id))return {status:404,edition:null};
  try{
    const res=await fetch((process.env.EDITION_SERVER_API??API)+"/v1/editions/"+id+"?snapshot=1",{next:{revalidate:60},signal:AbortSignal.timeout(5000)});
    return {status:res.status,edition:res.ok?await res.json():null};
  }catch{
    return {status:503,edition:null};
  }
});
