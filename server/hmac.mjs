// HMAC-SHA-256 as base64, the same on Node and on a worker.
const bytes=value=>new TextEncoder().encode(value);
export async function createHmac(secret,message){
  const key=await crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes(message)))));
}
