/** Windows can briefly lock the destination during a reader or antivirus scan. */
export async function retryLayoutWrite(write: () => Promise<void>, wait: (ms:number)=>Promise<void> = ms=>new Promise(resolve=>setTimeout(resolve,ms))): Promise<void> {
  const delays=[20,60,120];
  for(let attempt=0;;attempt++){
    try {await write();return;}
    catch(error){
      const code=(error as {code?:string}).code;
      if(!["EPERM","EBUSY","EACCES"].includes(code??"")||attempt>=delays.length)throw error;
      await wait(delays[attempt]);
    }
  }
}
